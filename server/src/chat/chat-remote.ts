/*
 * chat-remote.ts — Remote Control of a chat: the ONE place that switches it and knows its state (FR-01.86, R-2 to R-6).
 *
 * Remote Control makes the chat's Claude session reachable from the Claude app. The wish ("on" or "off", or none: follow the
 * setting) and the state live HERE, in a store keyed by task id, not in the chat manager's entries (an entry is discarded when
 * it has neither a process nor a listener, which is exactly the case of "connect with the next message") and not in the chat
 * meta (the info panel is shown where no chat socket is open). The manager hands over what the CLI printed (`handle`), the
 * spawn (`attach`) and the exit (`onExit`); the HTTP route reads `view` and sets the wish with `set`. The reducer never sees any of it.
 *
 * Never logged and never put into a notice or a diagnostic: the session address (R-6).
 */
import { randomUUID } from "node:crypto";

import { clip } from "./chat-limits.js";
import { encodeRemoteControl, type CliEvent } from "./chat-protocol.js";
import type { ChatEndReason } from "./chat-types.js";

export type RemoteState = "off" | "waiting" | "connecting" | "connected" | "failed";

/** What the info panel's row reads. `detail` is the CLI's own reason after a failure. */
export interface RemoteView { state: RemoteState; url: string | null; detail?: string; canSwitch: boolean;
  /** `failed`, yet the session may still be reachable: a refused switch-off, or a request that timed out and may still connect. */
  mayBeLive: boolean }

/** How long a request may stay without `connected` (R-5). */
export const REMOTE_WAIT_MS = 30_000;
const ID_PREFIX = "rc-";
const DETAIL_CHARS = 200;
/** Reasons that take the task away from the chat: its state and an on-wish go with it, an explicit off-wish stays (R-3, D-4). */
const TAKEN_AWAY: readonly ChatEndReason[] = ["task_closed", "view_switched", "task_taken"];

/** The session address, or null: `https:` and the host exactly `claude.ai` (a port is refused), no user name or password (R-6). */
export function safeRemoteUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return url.protocol === "https:" && url.host === "claude.ai" && url.username === "" && url.password === "" ? url.href : null;
}

interface Rec {
  /** true / false: the user chose; null: follow the setting. */
  wish: boolean | null;
  state: RemoteState;
  url: string | null;
  detail?: string;
  /** The latest request we wrote: only its answer counts (a superseded one is ignored). */
  requestId: string | null;
  /** The bridge epoch of the accepted answer; a later line of another epoch is foreign. */
  epoch: number | null;
  /** The current on-request has been answered (a `connected` line only counts after that). */
  answered: boolean;
  /** A `connected` line that arrived before the answer: its epoch (or null), applied or dropped when the answer comes. */
  held: { epoch: number | null } | null;
  /** The direction of the current request. */
  dir: "on" | "off";
  /** The effective wish of THIS process, frozen at the spawn and changed only by an explicit switch (E-7). */
  eff: boolean;
  /** The current on-request ran out of time; a late answer and a late `connected` of the same request are still accepted. */
  timedOut: boolean;
  /** The current switch-off was written and has not been answered. */
  offPending: boolean;
  /** A switch-off was refused, did not get an answer in time, or could not be written. */
  offRefused: boolean;
  /** When the current wait for `connected` began. */
  since: number;
  /** Writes one stdin line to the task's process; null while there is none. */
  write: ((line: string) => void) | null;
}

export class ChatRemote {
  private readonly recs = new Map<string, Rec>();
  private setting = false;

  constructor(private readonly now: () => number) {}

  /** The setting "Remote Control for every chat", as the last read of the settings file saw it (the route never reads a file). */
  noteSetting(on: boolean): void {
    this.setting = on;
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
      r.offRefused = true;
      r.detail = "Claude Code did not confirm switching off.";
    }
  }

  /** The state of a task. Creates nothing. */
  view(taskId: string): RemoteView {
    const r = this.recs.get(taskId);
    if (r === undefined) return { state: this.setting ? "waiting" : "off", url: null, canSwitch: true, mayBeLive: false };
    this.expire(r);
    const idle = r.write === null && r.state !== "failed"; // no process: the wish alone decides
    return { state: idle ? (this.wanted(r) ? "waiting" : "off") : r.state, url: r.state === "connected" || r.state === "connecting" ? r.url : null, ...(r.detail !== undefined && r.state === "failed" ? { detail: r.detail } : {}), canSwitch: true, mayBeLive: r.state === "failed" && r.write !== null && (r.timedOut || r.offRefused) };
  }

  /** The user's switch. With a process it writes the request; without one it only stores the wish. */
  set(taskId: string, enabled: boolean): RemoteView {
    let r = this.recs.get(taskId);
    if (r === undefined) this.recs.set(taskId, (r = { wish: null, state: "off", url: null, requestId: null, dir: "on", answered: false, held: null, eff: false, timedOut: false, offRefused: false, offPending: false, epoch: null, since: this.now(), write: null }));
    r.wish = enabled;
    r.eff = enabled;
    if (!enabled) {
      r.url = null;
      r.detail = undefined;
      if (r.write !== null) this.send(r, false);
      else r.state = "off";
    } else if (r.write === null) {
      r.state = "waiting";
      r.url = null;
      r.detail = undefined;
    } else if (r.state !== "connecting" && r.state !== "connected") this.send(r, true);
    return this.view(taskId);
  }

  /** A process was spawned for the task: an effective wish switches Remote Control on at once (R-3). */
  attach(taskId: string, write: (line: string) => void, setting?: boolean): void {
    if (setting !== undefined) this.setting = setting;
    let r = this.recs.get(taskId);
    if (r === undefined) this.recs.set(taskId, (r = { wish: null, state: "off", url: null, requestId: null, dir: "on", answered: false, held: null, eff: false, timedOut: false, offRefused: false, offPending: false, epoch: null, since: this.now(), write }));
    r.write = write;
    r.state = "off";
    r.url = null;
    r.detail = undefined;
    r.timedOut = false;
    r.offRefused = false;
    r.eff = this.wanted(r);
    if (r.eff) this.send(r, true);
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
    r.url = null;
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
      return true;
    }
    if (ev.kind !== "control_response" || !ev.requestId.startsWith(ID_PREFIX)) return false;
    if (r !== undefined && r.requestId === ev.requestId) this.onAnswer(r, ev);
    return true;
  }

  private onAnswer(r: Rec, ev: Extract<CliEvent, { kind: "control_response" }>): void {
    const offAnswer = r.dir === "off" && r.offPending;
    if (offAnswer) r.offPending = false;
    if (ev.ok && offAnswer) { // the switch-off was confirmed, in time or late
      r.state = "off";
      r.offRefused = false;
      r.url = null;
      r.detail = undefined;
      return;
    }
    if (!ev.ok) {
      r.state = "failed";
      r.url = null;
      r.offRefused = r.dir === "off";
      r.timedOut = false;
      r.detail = clip((ev.error ?? "Claude Code did not accept the change.").replace(/https?:\/\/\S+/gi, "[address]"), DETAIL_CHARS); // the CLI's text may quote the session address (R-6, D-3); a rejected switch-off too (R-4)
      return;
    }
    const late = r.state === "failed" && r.timedOut && r.dir === "on"; // a slow connection: the same request, still current
    if (r.state !== "connecting" && r.state !== "connected" && !late) return; // the answer to a switch-off
    if (late) { r.state = "connecting"; r.detail = undefined; r.since = this.now(); }
    const epoch = ev.response?.bridge_epoch;
    r.epoch = typeof epoch === "number" && Number.isFinite(epoch) ? epoch : null;
    r.url = safeRemoteUrl(ev.response?.session_url);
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
    if (r.write === null || !r.eff || (r.state !== "connecting" && r.state !== "connected" && !late)) return;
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
    if (r.wish === null) { this.recs.delete(taskId); return; } // nothing was chosen: the setting alone decides again
    r.write = null;
    r.requestId = null;
    r.held = null;
    r.offPending = false;
    r.timedOut = false;
    r.offRefused = false;
    r.epoch = null;
    r.url = null;
    r.detail = undefined;
    r.state = r.wish ? "waiting" : "off";
  }

  /** The chat of the task ended for `reason`: when that takes the task away from the chat, wish and state go too (R-3). */
  endTask(taskId: string, reason: ChatEndReason): void {
    if (!TAKEN_AWAY.includes(reason)) return;
    const r = this.recs.get(taskId);
    if (r?.wish !== false) { this.recs.delete(taskId); return; }
    // An explicit switch-off of THIS task outlives the chat: the setting must not switch it on again at the next spawn (D-4).
    r.state = "off";
    r.url = null;
    r.detail = undefined;
    r.requestId = null;
    r.offPending = false;
    r.offRefused = false;
    r.timedOut = false;
    r.held = null;
  }

  /** The chat setting was switched away from chat: every wish and state go (R-3). */
  dropAll(): void {
    this.recs.clear();
  }

  /** The reaper's sweep: a request that stays unanswered fails (R-5); no timer per task. */
  sweep(): void {
    for (const r of this.recs.values()) this.expire(r);
  }
}
