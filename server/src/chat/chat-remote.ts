/*
 * chat-remote.ts — Remote Control of a chat: the ONE place that switches it and knows its state (FR-01.86, R-2 to R-6).
 *
 * Remote Control makes the chat's Claude session reachable from the Claude app. The wish ("on" or "off", or none: follow the
 * setting) and the state live HERE, in a store keyed by task id, not in the chat manager's entries (an entry is discarded when
 * it has neither a process nor a listener, which is exactly the case of "connect with the next message") and not in the chat
 * meta (the info panel is shown where no chat socket is open). The manager hands over what the CLI printed (`handle`), the
 * spawn (`attach`) and the exit (`onExit`); the HTTP route reads `view` and sets the wish with `set`. The reducer never sees any of it.
 *
 * The session address the CLI answers with is never kept (the row has no link): it is read by nothing and stored nowhere (R-4).
 */
import { randomUUID } from "node:crypto";

import { clip } from "./chat-limits.js";
import { redactAddresses } from "./chat-redact.js";
import { encodeRemoteControl, type CliEvent } from "./chat-protocol.js";
import { RemoteStateLog, type LogWriter } from "./chat-remote-log.js";
import type { ChatEndReason } from "./chat-types.js";
import type { RemoteRec as Rec, RemoteState, RemoteView } from "./chat-remote-types.js";

export type { RemoteState, RemoteView } from "./chat-remote-types.js";

/** How long a request may stay without `connected` (R-5). */
export const REMOTE_WAIT_MS = 30_000;
const ID_PREFIX = "rc-";
const DETAIL_CHARS = 200;
/** Reasons that take the task away from the chat: its state and an on-wish go with it, an explicit off-wish stays (R-3, D-4). */
const TAKEN_AWAY: readonly ChatEndReason[] = ["task_closed", "view_switched", "task_taken"];

export class ChatRemote {
  private readonly recs = new Map<string, Rec>();
  private setting = false;
  /** A save of the setting happened: the boot read must never put an older value back (R-1). */
  private saved = false;
  /** Called after anything that may change what a chat wants (the record of running chats follows it). */
  onWishChange: () => void = () => undefined;

  /** Every change of a state reaches the server log: each method that may change a record ends with `changed`. */
  private readonly log: RemoteStateLog;

  constructor(private readonly now: () => number, write?: LogWriter) {
    this.log = new RemoteStateLog(now, write);
  }

  private changed(): void {
    this.log.sync(new Map(Array.from(this.recs, ([id, r]) => [id, this.shown(r)])), this.unrecorded());
  }

  /** The state a task is reported in: with a record, and without one. */
  private shown(r: Rec): RemoteState {
    if (r.write === null && r.state !== "failed") return this.wanted(r) ? "waiting" : "off"; // no process: the wish alone decides
    return r.state;
  }

  private unrecorded(): RemoteState { return this.setting ? "waiting" : "off"; }

  /** The setting as the boot read saw it. Ignored once a save happened: `settingSaved` is the only other writer (R-1). */
  noteSetting(on: boolean): void {
    if (!this.saved) this.setting = on;
    this.changed();
    this.onWishChange();
  }

  /**
   * The setting was saved (R-1 to R-3): every chat's own choice is cleared and every chat with a process is brought to the new value.
   * Selects by the ACTUAL state, not by the wish. A request still open is superseded by the newer one (its answer is ignored by id).
   * A save of the unchanged value still runs: a read may already have put the new value in, and the loop only sends where the state disagrees.
   */
  settingSaved(on: boolean, excluded: ReadonlySet<string> = new Set()): void {
    this.saved = true;
    this.setting = on;
    for (const [id, r] of Array.from(this.recs)) {
      if (excluded.has(id)) continue;
      r.wish = null;
      if (r.write === null) { this.recs.delete(id); continue; } // no process, no own wish: the setting alone decides
      r.eff = on;
      this.expire(r);
      const standsOn = r.state === "connecting" || r.state === "connected";
      if (on ? !standsOn : (standsOn || r.state === "failed")) this.send(r, on);
    }
    this.changed();
    this.onWishChange();
  }

  /** The effective wish of a task: its own choice if it made one, else the setting. */
  wishOf(taskId: string): boolean {
    return this.wanted(this.recs.get(taskId));
  }

  /** The chats that made a choice of their own. */
  choices(): Record<string, boolean> {
    return Object.fromEntries(Array.from(this.recs).flatMap(([id, r]) => (r.wish === null ? [] : [[id, r.wish]])));
  }

  private wanted(r: Rec | undefined): boolean {
    return r?.wish ?? this.setting;
  }

  private expire(r: Rec): void {
    if (r.state === "connecting" && this.now() - r.since >= REMOTE_WAIT_MS) {
      r.state = "failed";
      r.timedOut = true;
      r.detail = "Claude Code did not answer.";
    } else if (r.state === "off" && r.offPending && this.now() - r.since >= REMOTE_WAIT_MS) {
      r.state = "failed"; // the switch-off was never confirmed: the bridge may still be up (D-2)
      r.offPending = false; // no longer awaited: the switch is free again; a late answer of the same request still settles it
      r.offRefused = true;
      r.detail = "Claude Code did not confirm switching off.";
    } else return;
    this.changed();
  }

  /** The state of a task. Creates nothing. */
  view(taskId: string): RemoteView {
    const r = this.recs.get(taskId);
    if (r === undefined) return { state: this.unrecorded(), canSwitch: true, mayBeLive: false, on: this.setting, pending: false, own: false };
    this.expire(r);
    const state = this.shown(r);
    const mayBeLive = r.state === "failed" && r.write !== null && (r.timedOut || r.offRefused);
    const on = state === "waiting" || state === "connecting" || state === "connected" || (state === "failed" && mayBeLive);
    return { state, ...(r.detail !== undefined && r.state === "failed" ? { detail: r.detail } : {}), canSwitch: true, mayBeLive, on, pending: r.write !== null && ((r.state === "connecting" && !r.answered) || r.offPending), own: r.wish !== null };
  }

  /** The user's switch. With a process it writes the request; without one it only stores the wish. */
  set(taskId: string, enabled: boolean): RemoteView {
    let r = this.recs.get(taskId);
    if (r === undefined) this.recs.set(taskId, (r = { wish: null, state: "off", requestId: null, dir: "on", answered: false, held: null, eff: false, timedOut: false, offRefused: false, offPending: false, epoch: null, since: this.now(), write: null }));
    r.wish = enabled;
    r.eff = enabled;
    if (!enabled) {
      r.detail = undefined;
      if (r.write !== null) this.send(r, false);
      else r.state = "off";
    } else if (r.write === null) {
      r.state = "waiting";
      r.detail = undefined;
    } else if (r.state !== "connecting" && r.state !== "connected") this.send(r, true);
    this.changed();
    this.onWishChange();
    return this.view(taskId);
  }

  /** A process was spawned for the task: an effective wish switches Remote Control on at once (R-3). */
  attach(taskId: string, write: (line: string) => void): void {
    let r = this.recs.get(taskId);
    if (r === undefined) this.recs.set(taskId, (r = { wish: null, state: "off", requestId: null, dir: "on", answered: false, held: null, eff: false, timedOut: false, offRefused: false, offPending: false, epoch: null, since: this.now(), write }));
    r.write = write;
    r.state = "off";
    r.detail = undefined;
    r.timedOut = false;
    r.offRefused = false;
    r.eff = this.wanted(r);
    if (r.eff) this.send(r, true);
    this.changed();
  }

  private send(r: Rec, enabled: boolean): void {
    const id = `${ID_PREFIX}${randomUUID()}`;
    r.requestId = id;
    r.dir = enabled ? "on" : "off";
    r.answered = false;
    r.held = null;
    r.timedOut = false;
    r.offRefused = false;
    r.epoch = null;
    r.since = this.now();
    r.detail = undefined;
    r.state = enabled ? "connecting" : "off";
    r.offPending = !enabled;
    try {
      r.write?.(encodeRemoteControl(id, enabled));
    } catch {
      r.requestId = null;
      r.offPending = false;
      r.state = "failed";
      r.offRefused = !enabled; // a switch-off that could not be written leaves the bridge as it was (D-2)
      r.detail = "Claude Code could not be reached.";
    }
  }

  /** A line of the task's process: true when it is Remote Control's and was consumed here. */
  handle(taskId: string, ev: CliEvent): boolean {
    const r = this.recs.get(taskId);
    if (ev.kind === "remote_state") {
      if (r !== undefined) this.onBridge(r, ev.state, ev.epoch);
      this.changed();
      return true;
    }
    if (ev.kind !== "control_response" || !ev.requestId.startsWith(ID_PREFIX)) return false;
    if (r !== undefined && r.requestId === ev.requestId) this.onAnswer(r, ev);
    this.changed();
    return true;
  }

  private onAnswer(r: Rec, ev: Extract<CliEvent, { kind: "control_response" }>): void {
    const offAnswer = r.dir === "off"; // the current request is the switch-off, answered in time or late
    r.offPending = false;
    if (ev.ok && offAnswer) { // the switch-off was confirmed, in time or late
      r.state = "off";
      r.offRefused = false;
      r.detail = undefined;
      return;
    }
    if (!ev.ok) {
      r.state = "failed";
      r.offRefused = r.dir === "off";
      r.timedOut = false;
      r.detail = clip(redactAddresses(ev.error ?? "Claude Code did not accept the change."), DETAIL_CHARS); // the CLI's text may quote the session address (R-5)
      return;
    }
    const late = r.state === "failed" && r.timedOut && r.dir === "on"; // a slow connection: the same request, still current
    if (r.state !== "connecting" && r.state !== "connected" && !late) return; // the answer to a switch-off
    if (late) { r.state = "connecting"; r.detail = undefined; r.since = this.now(); }
    const epoch = ev.response?.bridge_epoch;
    r.epoch = typeof epoch === "number" && Number.isFinite(epoch) ? epoch : null;
    r.answered = true;
    const held = r.held;
    r.held = null;
    if (held !== null && (r.epoch === null || held.epoch === null || r.epoch === held.epoch)) this.markConnected(r, held.epoch); // a line of an older attempt (another epoch) is dropped
  }

  private markConnected(r: Rec, epoch: number | null): void {
    r.state = "connected";
    r.timedOut = false;
    r.epoch ??= epoch;
    r.detail = undefined;
  }

  /** `system/bridge_state`: applied only for a live process, a wanted Remote Control and a state that waits for it (R-4). */
  private onBridge(r: Rec, state: string, epoch: number | null): void {
    const late = r.state === "failed" && r.timedOut && r.dir === "on";
    if (r.write === null) return;
    if (!r.eff || (r.state !== "connecting" && r.state !== "connected" && !late)) {
      // A connected line while the store says off or failed is the only direct sign that the phone can reach the session: show it as still on.
      if (state === "connected" && !r.offPending && (r.state === "off" || r.state === "failed")) { // while a switch-off is unanswered its answer decides
        r.state = "failed";
        r.offRefused = true;
        r.offPending = false;
        r.detail = "Claude Code reports a live connection.";
      }
      return;
    }
    if (r.epoch !== null && epoch !== null && r.epoch !== epoch) return; // a line of another connection
    if (state === "connected") {
      if (!r.answered) r.held = { epoch }; // not yet known to belong to THIS request: wait for its answer
      else this.markConnected(r, epoch);
    } else if (r.state === "connected") {
      r.state = "connecting";
      r.since = this.now(); // the wait starts again
    }
  }

  /** The task's process is gone: Remote Control went with it, the wish stays. */
  onExit(taskId: string): void {
    const r = this.recs.get(taskId);
    if (r === undefined) return;
    if (r.wish === null) { this.recs.delete(taskId); this.changed(); return; } // nothing was chosen: the setting alone decides again
    r.write = null;
    r.requestId = null;
    r.held = null;
    r.offPending = false;
    r.timedOut = false;
    r.offRefused = false;
    r.epoch = null;
    r.detail = undefined;
    r.state = r.wish ? "waiting" : "off";
    this.changed();
  }

  /** The chat of the task ended for `reason`: when that takes the task away from the chat, wish and state go too (R-3). */
  endTask(taskId: string, reason: ChatEndReason): void {
    if (!TAKEN_AWAY.includes(reason)) return;
    const r = this.recs.get(taskId);
    if (r?.wish !== false) this.recs.delete(taskId);
    else this.keepOff(r);
    this.changed();
    this.onWishChange();
  }

  /** An explicit switch-off of THIS task outlives the chat: the setting must not switch it on again at the next spawn (D-4). */
  private keepOff(r: Rec): void {
    Object.assign(r, { state: "off", detail: undefined, requestId: null, offPending: false, offRefused: false, timedOut: false, held: null });
  }

  /** The chat setting was switched away from chat: wishes and states go, except an explicit switch-off, which stays (R-3, D-4). */
  dropAll(): void {
    for (const [id, r] of Array.from(this.recs)) {
      if (r.wish !== false) this.recs.delete(id);
      else { this.keepOff(r); r.write = null; }
    }
    this.changed();
    this.onWishChange();
  }

  /** The reaper's sweep: a request that stays unanswered fails (R-5); no timer per task. */
  sweep(): void {
    for (const r of this.recs.values()) this.expire(r);
  }
}
