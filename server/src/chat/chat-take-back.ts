/*
 * chat-take-back.ts — taking back a message that waits behind a running turn (FR-01.86, T-1..T-11).
 *
 * It holds, per message the app sent: the uuid written with it, the text and image paths as they were sent (what
 * is handed back: never the item's text, never a re-parse of the written line), and the open `cancel_async_message`
 * requests (ids `tb-`). A record exists exactly as long as the message can still be handed back: the CLI naming the
 * uuid as started (or replaying it) drops it, so a late `cancelled: true` cannot remove a message that ran. An
 * inferred confirmation (by position or a turn end) drops nothing while the message waits or a request is open; a
 * turn that ends drops the records nobody can use any more. There is no timer: an open request stays until the CLI
 * answers or the process ends; a message that still waits then, on a CLI that names our uuids, is kept. A hand-back is delivered to one socket at a time: it is reserved until that page
 * acknowledges or its socket closes. What is kept as "Not sent" also goes to the task's store (chat-ended-hint.ts),
 * so it outlives the chat entry.
 */
import { randomUUID } from "node:crypto";

import { AcceptedIds } from "./chat-accepted-ids.js";
import type { CliEvent } from "./chat-protocol.js";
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
  /** The line that asks the client to drop the waiting message (driver, `takeBack`). */
  cancelLine?(requestId: string, messageId: string): string;
}

interface Sent { clientId?: string; text: string; images: string[] }
/** A message taken as never run because the process ended: what it showed, and the page that got its text since. */
interface Inferred { record: Sent; text: string; images: string[]; holder?: TakeBackReply }
/** `announced`: the CLI has said `cancelled` for it, whatever its answer turns out to be. */
interface Open { id: string; action: Action; reply: TakeBackReply; imageOk: ImageOk; announced?: boolean }
/** The "Not sent" messages of one task, by item id. */
export type KeptMessages = Map<string, { item: ChatItem; record: Sent }>;

/** Own uuids are remembered far longer than records: a late line that names one must never count as a phone message. */
const OWN_UUIDS = 2000;

export class TakeBack {
  private readonly records = new Map<string, Sent>();
  private readonly own = new Map<string, string>();
  private readonly open = new Map<string, Open>();
  private readonly taken = new AcceptedIds();
  private readonly reserved = new Map<string, TakeBackReply>();
  private readonly inferred = new Map<string, Inferred>();
  /** Sockets that have closed: nothing is reserved for them any more. */
  private readonly gone = new WeakSet<TakeBackReply>();
  private store: KeptMessages | null = null;
  /** This CLI answered `unsupported_request`; reset when a new process takes over (T-7). */
  unsupported = false;

  constructor(private readonly host: TakeBackHost) {}

  /** The task's store: what it already holds can be handed back by this chat too. */
  adopt(store: KeptMessages): void {
    this.store = store;
    for (const [id, { record }] of store) {
      this.records.set(id, record);
      if (record.clientId) this.taken.add(record.clientId);
    }
  }

  sent(id: string, uuid: string, record: Sent): void {
    this.records.set(id, record);
    this.own.set(uuid, id);
    if (this.own.size > OWN_UUIDS) this.forgetOldest();
  }

  /** A message that can still be handed back keeps its uuid, however old it is. */
  private forgetOldest(): void {
    for (const [uuid, id] of this.own) if (!this.records.has(id)) { this.own.delete(uuid); return; }
  }

  /** True while the message's text and images are still held. */
  holds(id: string): boolean { return this.records.has(id); }

  /** A turn is over: a message that neither waits nor is kept, reserved or asked about is no longer held. */
  turnEnded(): void {
    for (const id of Array.from(this.records.keys())) {
      const item = this.host.getItem(id);
      const waits = item?.kind === "user" && item.queued === true;
      if (!waits && !this.isTaken(id) && !this.reserved.has(id) && !this.openFor(id)) this.records.delete(id);
    }
  }

  /** The socket closed: its reservations end, the messages stay kept. */
  release(reply: TakeBackReply): void {
    this.gone.add(reply);
    for (const [id, holder] of this.reserved) if (holder === reply) this.reserved.delete(id);
  }

  owns(uuid: string): boolean { return this.own.has(uuid); }

  /** A send with this client id was taken back (T-11). */
  tookBack(clientId: string): boolean { return this.taken.has(clientId); }

  /** The CLI has the message: it can no longer be handed back (T-5). This also holds when the proof is read after the process end. */
  started(uuid: string): void {
    const id = this.own.get(uuid);
    if (id === undefined) return;
    if (this.inferred.has(id)) this.undo(id);
    else if (!this.isTaken(id)) this.records.delete(id);
  }

  /** `command_lifecycle cancelled`: with an open request it is remembered on it; without one the message was taken back and is kept (T-5). */
  cancelledAnnounced(uuid: string): void {
    const id = this.own.get(uuid);
    if (id === undefined || !this.records.has(id) || this.isTaken(id)) return;
    const asked = this.openFor(id);
    if (asked) asked.announced = true;
    else this.take(id, "kept");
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
      if (this.reserved.has(id)) return answer("busy");
      this.handBack(id, reply, record, imageOk);
      return null;
    }
    if (this.openFor(id)) return answer("busy");
    if (!item.queued) return answer("already_started");
    if (this.unsupported || !this.host.cancelLine) return answer("unavailable");
    const uuid = this.uuidOf(id);
    if (uuid === undefined || !this.records.has(id)) return answer("already_started");
    const requestId = `tb-${randomUUID()}`;
    this.open.set(requestId, { id, action, reply, imageOk });
    this.host.patch(id, { takingBack: true });
    return { requestId, line: this.host.cancelLine(requestId, uuid) };
  }

  /** The request never reached the CLI. */
  abort(requestId: string): void {
    const asked = this.open.get(requestId);
    if (!asked) return;
    this.open.delete(requestId);
    this.close(asked, "unavailable");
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
      this.close(asked, "unavailable");
      return true;
    }
    if (ev.response?.cancelled !== true || !this.records.has(asked.id)) this.close(asked, "already_started");
    else this.takeAway(asked);
    return true;
  }

  /**
   * The process ended: open requests are dropped; only what is kept as "Not sent" stays. `neverRan` are the waiting
   * messages the CLI has not started on as far as was read (such a message does not run on a resume either): they are
   * kept, and an open request for one is carried out as if the CLI had cancelled it. This is an inference, unlike an
   * announced cancel: a `started` or replay read later undoes it.
   */
  processEnded(neverRan: readonly string[] = []): void {
    const asked = Array.from(this.open.values());
    this.open.clear();
    for (const id of neverRan) if (!asked.some((a) => a.id === id && a.announced)) this.remember(id);
    for (const a of asked) {
      if (neverRan.includes(a.id) && this.records.has(a.id)) this.takeAway(a);
      else this.close(a, "unavailable");
    }
    for (const id of neverRan) if (this.records.has(id) && !this.isTaken(id)) this.take(id, "kept");
    for (const id of Array.from(this.records.keys())) if (!this.isTaken(id)) this.records.delete(id);
  }

  revived(): void {
    this.processEnded();
    this.unsupported = false;
  }

  private remember(id: string): void {
    const item = this.host.getItem(id);
    const record = this.records.get(id);
    if (item?.kind === "user" && record && !this.isTaken(id)) this.inferred.set(id, { record, text: item.text, images: [...(item.images ?? [])] });
  }

  /** It did run: an ordinary sent message again, held and refused nowhere. A page that got its text is told. */
  private undo(id: string): void {
    const { record, text, images, holder } = this.inferred.get(id)!;
    this.inferred.delete(id);
    this.records.delete(id);
    this.reserved.delete(id);
    this.store?.delete(id);
    if (record.clientId) this.taken.delete(record.clientId);
    this.host.patch(id, { queued: false, takingBack: false, takenBack: "none", text, images });
    delete (this.host.getItem(id) as { takenBack?: string } | undefined)?.takenBack; // "none" is for the wire only: a snapshot carries no mark
    holder?.({ type: "take_back", id, result: "already_started" });
  }

  /** The request ends without `cancelled: true`: an announced cancel still counts, unless the CLI has started on the message. */
  private close(asked: Open, result: ChatTakeBackResult): void {
    if (asked.announced && this.records.has(asked.id)) return this.takeAway(asked);
    this.host.patch(asked.id, { takingBack: false });
    asked.reply({ type: "take_back", id: asked.id, result });
  }

  /** The CLI no longer has the message. "kept" comes first: the text is never only in a frame. */
  private takeAway(asked: Open): void {
    const record = this.records.get(asked.id)!;
    this.take(asked.id, asked.action === "remove" ? "hidden" : "kept");
    if (asked.action === "edit") this.handBack(asked.id, asked.reply, record, asked.imageOk);
    else asked.reply({ type: "take_back", id: asked.id, result: "taken" });
  }

  private handBack(id: string, reply: TakeBackReply, record: Sent, imageOk: ImageOk): void {
    if (!this.gone.has(reply)) this.reserved.set(id, reply);
    const inferred = this.inferred.get(id);
    if (inferred) inferred.holder = reply;
    reply({ type: "take_back", id, result: "taken", handback: handbackOf(record, imageOk) });
  }

  private take(id: string, how: "hidden" | "kept"): void {
    const clientId = this.records.get(id)?.clientId;
    if (clientId) this.taken.add(clientId);
    this.host.forget(id);
    if (how === "hidden") return this.hide(id);
    this.host.patch(id, { queued: false, takingBack: false, takenBack: "kept" });
    const item = this.host.getItem(id);
    const record = this.records.get(id);
    if (item && record) this.store?.set(id, { item: structuredClone(item), record });
  }

  private hide(id: string): void {
    this.records.delete(id);
    this.reserved.delete(id);
    this.store?.delete(id);
    this.host.patch(id, { queued: false, takingBack: false, takenBack: "hidden", text: "", images: [] }); // one patch: the text goes with the state (T-2)
  }

  private isTaken(id: string): boolean {
    const item = this.host.getItem(id);
    return item?.kind === "user" && item.takenBack !== undefined;
  }

  private openFor(id: string): Open | undefined { return Array.from(this.open.values()).find((o) => o.id === id); }

  private uuidOf(id: string): string | undefined {
    for (const [uuid, item] of this.own) if (item === id) return uuid;
    return undefined;
  }
}

function handbackOf(record: Sent, imageOk: ImageOk): ChatHandback {
  const images = record.images.filter(imageOk);
  return { text: record.text, images, missingImages: record.images.length - images.length };
}
