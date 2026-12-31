/*
 * chat-user-messages.ts — the messages of the user in one chat (FR-01.86): writing one, what the CLI confirmed
 * (chat-confirm.ts) and taking a waiting one back (chat-take-back.ts). Split out of chat-session.ts.
 */
import { randomUUID } from "node:crypto";

import { AcceptedIds } from "./chat-accepted-ids.js";
import { ConfirmLedger, isLocalCommandEcho } from "./chat-confirm.js";
import { logNotContinued } from "./chat-continue-log.js";
import { isContinueText } from "./chat-continue-text.js";
import type { CliEvent } from "./chat-protocol.js";
import type { ChatSession } from "./chat-session.js";
import { TakeBack } from "./chat-take-back.js";
import type { ChatItem } from "./chat-types.js";
import { SW_MESSAGE_ID } from "./chat-sw-id.js";

export class UserMessages {
  readonly accepted = new AcceptedIds();
  readonly ledger: ConfirmLedger;
  readonly takeBack: TakeBack;
  /** The CLI has named one of our uuids: from then on a replay with another uuid confirms nothing (T-1). */
  honoursUuids = false;
  /** The items that are no message of the user, whatever they read like: the server's continue, and what another session or a task sent. */
  readonly generated = new Set<string>();
  /** A continue written but not yet confirmed by the CLI: its row reaches the feed only then. */
  private readonly unpublished = new Map<string, ChatItem>();
  /** The messages of the user written while such a continue waited: its row goes above them, as in the session log. */
  private readonly behind = new Set<string>();

  constructor(private readonly s: ChatSession) {
    this.ledger = new ConfirmLedger((id) => this.confirmed(id));
    this.takeBack = new TakeBack({ getItem: (id) => s.getItem(id), patch: (id, patch) => s.patch(id, patch), forget: (id) => this.ledger.forget(id), metaChanged: () => s.emitStatus(), ...(s.driver.capabilities.takeBack ? { cancelLine: (requestId: string, messageId: string) => s.driver.cancelMessage(requestId, messageId) } : {}) });
  }

  get awaiting(): boolean { return this.ledger.awaiting; }

  private confirmed(id: string): void {
    const held = this.unpublished.get(id);
    if (held) {
      this.unpublished.delete(id);
      this.s.add(held);
      this.placeAbove(held);
      return;
    }
    const i = this.s.getItem(id);
    if (i?.kind === "user" && i.queued) this.s.patch(id, { queued: false });
  }

  private placeAbove(held: ChatItem): void {
    const items = this.s.items;
    const at = items.findIndex((i) => this.behind.has(i.id));
    this.behind.clear();
    if (at < 0) return;
    items.splice(items.indexOf(held), 1);
    items.splice(at, 0, held);
    this.s.emit(this.s.snapshot() as Parameters<ChatSession["emit"]>[0]); // the pages have it at the end: the whole list again
  }

  /** Forget a continue that never reached Claude; true when there was one. */
  discardUnpublished(): boolean {
    const any = this.unpublished.size > 0;
    for (const id of this.unpublished.keys()) this.ledger.forget(id);
    this.unpublished.clear();
    this.behind.clear();
    return any;
  }

  private honoured(): void {
    this.honoursUuids = true;
    this.ledger.honour();
  }

  /** Add the user item and return the stdin line. */
  add(text: string, imagePaths: string[], clientId?: string, generated = false): string {
    const s = this.s;
    if (clientId) this.accepted.add(clientId);
    const clean = text.trim();
    const names = imagePaths.map((p) => p.replace(/^.*[\\/]/, ""));
    const id = `u-${randomUUID()}`;
    const uuid = randomUUID();
    const queued = s.isRunning;
    this.takeBack.sent(id, uuid, { text: clean, images: [...imagePaths], ...(clientId ? { clientId } : {}) }); // before the item: a queued item is never without its record
    const item: ChatItem = { kind: "user", id, text: clean, ts: s.now(), ...(names.length > 0 ? { images: names } : {}), ...(clientId ? { clientId } : {}), ...(queued ? { queued: true } : {}), ...(isContinueText(clean) ? { continued: true } : {}) }; // the same rule as the rebuild from the session log
    if (generated) {
      this.generated.add(id);
      this.unpublished.set(id, item);
    } else {
      s.add(item);
      if (this.unpublished.size > 0) this.behind.add(id);
    }
    const attach = imagePaths.map((p) => `[Attached image: ${p}]`).join("\n");
    const written = attach === "" ? clean : `${clean}${clean === "" ? "" : "\n\n"}${attach}`;
    this.ledger.sentMessage(id, written, queued, uuid);
    return s.driver.send(written, { messageId: uuid, sessionId: s.boundSessionId, running: queued });
  }

  /** A `command_lifecycle` line. True when the uuid is ours (it is then no message of another device, T-1). */
  lifecycle(uuid: string, state: string): boolean {
    if (!this.takeBack.owns(uuid)) return false;
    this.honoured();
    if (state === "started") {
      this.takeBack.started(uuid);
      this.ledger.started(uuid, true);
    } else if (state === "cancelled") this.takeBack.cancelledAnnounced(uuid);
    return true;
  }

  /** A user line the CLI printed. True when it carries one of our uuids. */
  ownReplay(ev: Extract<CliEvent, { kind: "user_replay" }>): boolean {
    if (ev.uuid === undefined || !this.takeBack.owns(ev.uuid)) return false;
    this.honoured();
    if (ev.isReplay !== false && !isLocalCommandEcho(ev.text)) {
      this.takeBack.started(ev.uuid);
      this.ledger.started(ev.uuid, false);
    }
    return true;
  }

  /** The process is gone: nothing waits any more. What a CLI that names our uuids never started on never ran and is kept as "Not sent". */
  ended(): void {
    // A message of a 2.0 chat waits for the loop's next turn, not for this process (chat-sw.ts).
    const own = (i: { id: string }) => !i.id.startsWith(SW_MESSAGE_ID);
    const neverRan = this.honoursUuids ? this.s.items.filter((i) => i.kind === "user" && i.queued === true && !i.remote && own(i)).map((i) => i.id) : [];
    this.takeBack.processEnded(neverRan); // before the flags go: it decides on what still waited
    if (this.discardUnpublished()) logNotContinued(this.s.taskId, "not_confirmed");
    this.ledger.clear();
    for (const i of this.s.items) if (i.kind === "user" && i.queued && own(i)) this.s.patch(i.id, { queued: false });
  }

  revived(): void {
    this.honoursUuids = false;
    this.takeBack.revived();
  }
}
