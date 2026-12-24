/*
 * chat-user-messages.ts — the messages of the user in one chat (FR-01.86): writing one, what the CLI confirmed
 * (chat-confirm.ts) and taking a waiting one back (chat-take-back.ts). Split out of chat-session.ts.
 */
import { randomUUID } from "node:crypto";

import { AcceptedIds } from "./chat-accepted-ids.js";
import { ConfirmLedger, isLocalCommandEcho } from "./chat-confirm.js";
import { encodeUserMessage, type CliEvent } from "./chat-protocol.js";
import type { ChatSession } from "./chat-session.js";
import { TakeBack } from "./chat-take-back.js";

export class UserMessages {
  readonly accepted = new AcceptedIds();
  readonly ledger: ConfirmLedger;
  readonly takeBack: TakeBack;
  /** The CLI has named one of our uuids: from then on a replay with another uuid confirms nothing (T-1). */
  honoursUuids = false;

  constructor(private readonly s: ChatSession) {
    this.ledger = new ConfirmLedger((id) => { const i = s.getItem(id); if (i?.kind === "user" && i.queued) s.patch(id, { queued: false }); });
    this.takeBack = new TakeBack({ getItem: (id) => s.getItem(id), patch: (id, patch) => s.patch(id, patch), forget: (id) => this.ledger.forget(id), metaChanged: () => s.emitStatus() });
  }

  get awaiting(): boolean { return this.ledger.awaiting; }

  private honoured(): void {
    this.honoursUuids = true;
    this.ledger.honour();
  }

  /** Add the user item and return the stdin line. */
  add(text: string, imagePaths: string[], clientId?: string, continued = false): string {
    const s = this.s;
    if (clientId) this.accepted.add(clientId);
    const clean = text.trim();
    const names = imagePaths.map((p) => p.replace(/^.*[\\/]/, ""));
    const id = `u-${randomUUID()}`;
    const uuid = randomUUID();
    const queued = s.isRunning;
    this.takeBack.sent(id, uuid, { text: clean, images: [...imagePaths], ...(clientId ? { clientId } : {}) }); // before the item: a queued item is never without its record
    s.add({ kind: "user", id, text: clean, ts: s.now(), ...(names.length > 0 ? { images: names } : {}), ...(clientId ? { clientId } : {}), ...(queued ? { queued: true } : {}), ...(continued ? { continued: true } : {}) });
    const attach = imagePaths.map((p) => `[Attached image: ${p}]`).join("\n");
    const written = attach === "" ? clean : `${clean}${clean === "" ? "" : "\n\n"}${attach}`;
    this.ledger.sentMessage(id, written, queued, uuid);
    return encodeUserMessage(written, uuid, s.boundSessionId);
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
    const neverRan = this.honoursUuids ? this.s.items.filter((i) => i.kind === "user" && i.queued === true && !i.remote).map((i) => i.id) : [];
    this.takeBack.processEnded(neverRan); // before the flags go: it decides on what still waited
    // The server's continue message that was never confirmed (a failed write, an early end): no line says Claude was told.
    for (const i of this.s.items) if (i.kind === "user" && i.continued && this.ledger.awaits(i.id)) this.s.patch(i.id, { takenBack: "hidden" });
    this.ledger.clear();
    for (const i of this.s.items) if (i.kind === "user" && i.queued) this.s.patch(i.id, { queued: false });
  }

  revived(): void {
    this.honoursUuids = false;
    this.takeBack.revived();
  }
}
