/*
 * chat-reducer-remote.ts — messages that came from another device (the Claude app), FR-01.86 (E-4, R-7, R-8).
 *
 * `command_lifecycle` announces the uuid of such a message; the user line that follows carries the same uuid. It
 * becomes a user item marked `remote` and never goes to the confirmation ledger, so it cannot confirm a queued local
 * message. The turn it starts is remote until its result, whose end does not touch the ledger either, and requests
 * raised in it are marked so nobody approves a tool call without seeing where the instruction came from.
 * The announced set holds ANNOUNCED ids, oldest dropped first; an id leaves it on `completed`.
 */
import { opensAsDelivery } from "./chat-history-queued.js";
import type { CliEvent } from "./chat-protocol.js";

const ANNOUNCED = 64;

/** Whether such a line is the user's own message: an origin it names decides; without one, how its text opens. */
export const fromTheUser = (ev: Extract<CliEvent, { kind: "user_replay" }>): boolean => (ev.origin !== undefined ? ev.origin === "human" : !opensAsDelivery(ev.text ?? ""));

export class RemoteTurn {
  private readonly announced = new Set<string>();
  /** A remote message started the running turn; set by the user line, cleared by the result. */
  active = false;

  announce(uuid: string, state: string): void {
    if (state === "completed") { this.announced.delete(uuid); return; }
    this.announced.delete(uuid); // re-inserted last
    this.announced.add(uuid);
    if (this.announced.size > ANNOUNCED) this.announced.delete(this.announced.values().next().value as string);
  }

  /**
   * True when the user line is a message from another device: its uuid was announced, and that alone decides (the text is
   * never consulted: a phone message that says "yes" must not be taken for a local "yes"). Our own stdin messages carry a uuid
   * and ARE announced too: chat-reducer.ts keeps them away from here through the own-uuid check that runs first.
   */
  takes(ev: Extract<CliEvent, { kind: "user_replay" }>): boolean {
    if (ev.uuid === undefined || ev.text === null || !this.announced.has(ev.uuid)) return false;
    this.active = true;
    return true;
  }

  /** The turn's result: true when the turn was a remote one (the ledger's turn end is then skipped). */
  endTurn(): boolean {
    const was = this.active;
    this.active = false;
    return was;
  }

  clear(): void {
    this.announced.clear();
    this.active = false;
  }
}
