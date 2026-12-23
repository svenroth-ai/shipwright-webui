/*
 * chat-take-back.ts — taking back a message that waits behind a running turn (FR-01.86, T-1..T-11).
 *
 * It holds, per message the app sent: the uuid written with it, the text and image paths as they were sent (what
 * is handed back: never the item's text, never a re-parse of the written line), and the open `cancel_async_message`
 * requests (ids `tb-`). A record exists exactly as long as the message can still be handed back: the CLI naming the
 * uuid as started (or replaying it) drops it, so a late `cancelled: true` cannot remove a message that ran. An
 * inferred confirmation (by position or a turn end) drops nothing. There is no timer: an open request stays until
 * the CLI answers or the process ends.
 */
import { randomUUID } from "node:crypto";

import { AcceptedIds } from "./chat-accepted-ids.js";
import { encodeCancelAsyncMessage, type CliEvent } from "./chat-protocol.js";
import type { ChatHandback, ChatItem, ChatServerFrame, ChatTakeBackResult } from "./chat-types.js";

export type TakeBackReply = (frame: Extract<ChatServerFrame, { type: "take_back" }>) => void;
type Action = "edit" | "remove";
type ImageOk = (path: string) => boolean;

export interface TakeBackHost {
  getItem(id: string): ChatItem | undefined;
  patch(id: string, patch: Partial<ChatItem>): void;
  /** The confirmation ledger forgets the message. */
  forget(id: string): void;
  /** The session's meta changed (the capability). */
  metaChanged(): void;
}

interface Sent { clientId?: string; text: string; images: string[] }
interface Open { id: string; action: Action; reply: TakeBackReply; imageOk: ImageOk }

/** Own uuids are remembered far longer than records: a late line that names one must never count as a phone message. */
const OWN_UUIDS = 2000;

export class TakeBack {
  private readonly records = new Map<string, Sent>();
  private readonly own = new Map<string, string>();
  private readonly open = new Map<string, Open>();
  private readonly taken = new AcceptedIds();
  /** This CLI answered `unsupported_request`; reset when a new process takes over (T-7). */
  unsupported = false;

  constructor(private readonly host: TakeBackHost) {}

  sent(id: string, uuid: string, record: Sent): void {
    this.records.set(id, record);
    this.own.set(uuid, id);
    if (this.own.size > OWN_UUIDS) this.own.delete(this.own.keys().next().value as string); // oldest first
  }

  owns(uuid: string): boolean { return this.own.has(uuid); }

  /** A send with this client id was taken back (T-11). */
  tookBack(clientId: string): boolean { return this.taken.has(clientId); }

  /** The CLI has the message: it can no longer be handed back (T-5). */
  started(uuid: string): void {
    const id = this.own.get(uuid);
    if (id !== undefined && !this.isTaken(id)) this.records.delete(id);
  }

  /** `command_lifecycle cancelled`: with an open request its answer decides; without one it was taken back and is kept (T-5). */
  cancelledAnnounced(uuid: string): void {
    const id = this.own.get(uuid);
    if (id === undefined || !this.records.has(id) || this.isTaken(id) || this.openFor(id)) return;
    this.take(id, "kept");
  }

  /** The page asks. Returns the line to write, or null when it is answered here (every ask gets exactly one reply, T-10). */
  ask(id: string, action: Action, reply: TakeBackReply, imageOk: ImageOk): { requestId: string; line: string } | null {
    const answer = (result: ChatTakeBackResult): null => { reply({ type: "take_back", id, result }); return null; };
    const item = this.host.getItem(id);
    if (item?.kind !== "user" || item.remote || item.takenBack === "hidden") return answer("unavailable");
    if (item.takenBack === "kept") { // no process needed: Restore hands it back (the page then says it has it), Remove hides it
      const record = this.records.get(id);
      if (action === "remove") { this.hide(id); return answer("taken"); }
      if (!record) return answer("unavailable");
      reply({ type: "take_back", id, result: "taken", handback: handbackOf(record, imageOk) });
      return null;
    }
    if (this.openFor(id)) return answer("busy");
    if (!item.queued) return answer("already_started");
    if (this.unsupported) return answer("unavailable");
    const uuid = this.uuidOf(id);
    if (uuid === undefined || !this.records.has(id)) return answer("already_started");
    const requestId = `tb-${randomUUID()}`;
    this.open.set(requestId, { id, action, reply, imageOk });
    this.host.patch(id, { takingBack: true });
    return { requestId, line: encodeCancelAsyncMessage(requestId, uuid) };
  }

  /** The request never reached the CLI. */
  abort(requestId: string): void {
    const asked = this.open.get(requestId);
    if (!asked) return;
    this.open.delete(requestId);
    this.settle(asked, "unavailable");
  }

  /** The page put the hand-back into its field (T-3). */
  done(id: string): void {
    const item = this.host.getItem(id);
    if (item?.kind === "user" && item.takenBack === "kept") this.hide(id);
  }

  /** True when the line answers one of our requests (also one that is no longer open). */
  answer(ev: Extract<CliEvent, { kind: "control_response" }>): boolean {
    if (!ev.requestId.startsWith("tb-")) return false;
    const asked = this.open.get(ev.requestId);
    if (!asked) return true;
    this.open.delete(ev.requestId);
    if (!ev.ok) {
      if (ev.errorCode === "unsupported_request" && !this.unsupported) { this.unsupported = true; this.host.metaChanged(); }
      this.settle(asked, "unavailable");
      return true;
    }
    const record = this.records.get(asked.id);
    if (ev.response?.cancelled !== true || !record) { this.settle(asked, "already_started"); return true; }
    this.take(asked.id, asked.action === "remove" ? "hidden" : "kept"); // "kept" first: the text is never only in a frame
    asked.reply({ type: "take_back", id: asked.id, result: "taken", ...(asked.action === "edit" ? { handback: handbackOf(record, asked.imageOk) } : {}) });
    return true;
  }

  /** The process ended: open requests are dropped; only what is kept as "Not sent" stays. */
  processEnded(): void {
    for (const asked of this.open.values()) this.settle(asked, "unavailable");
    this.open.clear();
    for (const id of Array.from(this.records.keys())) if (!this.isTaken(id)) this.records.delete(id);
  }

  revived(): void {
    this.processEnded();
    this.unsupported = false;
  }

  private settle(asked: Open, result: ChatTakeBackResult): void {
    this.host.patch(asked.id, { takingBack: false });
    asked.reply({ type: "take_back", id: asked.id, result });
  }

  private take(id: string, how: "hidden" | "kept"): void {
    const clientId = this.records.get(id)?.clientId;
    if (clientId) this.taken.add(clientId);
    this.host.forget(id);
    if (how === "hidden") this.hide(id);
    else this.host.patch(id, { queued: false, takingBack: false, takenBack: "kept" });
  }

  private hide(id: string): void {
    this.records.delete(id);
    this.host.patch(id, { queued: false, takingBack: false, takenBack: "hidden", text: "", images: [] }); // one patch: the text goes with the state (T-2)
  }

  private isTaken(id: string): boolean {
    const item = this.host.getItem(id);
    return item?.kind === "user" && item.takenBack !== undefined;
  }

  private openFor(id: string): boolean { return Array.from(this.open.values()).some((o) => o.id === id); }

  private uuidOf(id: string): string | undefined {
    for (const [uuid, item] of this.own) if (item === id) return uuid;
    return undefined;
  }
}

function handbackOf(record: Sent, imageOk: ImageOk): ChatHandback {
  const images = record.images.filter(imageOk);
  return { text: record.text, images, missingImages: record.images.length - images.length };
}
