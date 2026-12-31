/*
 * chat-restart-reconnect.ts — after a server start, the chats that were running with Remote Control on connect again without a
 * message, and a chat whose turn was running continues with one (chat-continue.ts) (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-2 to R-4). The one start of a `claude` process that no user act
 * triggers, so it is bounded:
 *   - only what the record holds (chat-live-record.ts): never a chat that was ended before, never with the wish off unless a turn
 *     was running;
 *   - a running turn: a bounded number of continues without the user (chat-continue-limit.ts), one attempt, first under the process limit; a live earlier
 *     process is waited for (re-checked, at most a few minutes);
 *   - a chat whose process had ended by itself (a resting entry) comes after the running ones, newest first, only as far as
 *     places are left under the process limit, and never after MAX_SELF_EXITS such ends in a row;
 *   - never a chat that had a process since this server started;
 *   - never an entry whose own chat had no process for longer than the idle limit, whatever the others did; after three rounds within ten minutes one round is skipped, and its
 *     entries stay for the next start;
 *   - never a session that a live process holds (its registration, unless the registration's own time shows it to be of an
 *     earlier process; or the earlier child by pid and start time). A recorded pid from before the last system boot is gone;
 *   - nothing starts unless its round is on disk, or the loop guard would not see it;
 *   - only through `startForRemote` (same gates, an earlier conversation, no other chat stopped, never beside a terminal);
 *   - two starting at once, one attempt each.
 * The CLI wrote its session file up to the restart, so a chat waits until that file has been quiet for the time the "open in
 * another terminal" gate asks for, at most a few minutes; the gate itself is unchanged. The log holds counts, task ids and codes of a fixed list.
 */
import os from "node:os";

import { defaultIsPidAlive } from "../core/session-info/remote-control.js";
import { SESSION_BUSY_MS } from "./chat-live-elsewhere.js";
import { mayContinue } from "./chat-continue-limit.js";
import { logNotContinued } from "./chat-continue-log.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatLiveRecord, LiveChat } from "./chat-live-record.js";
import type { ChatManager } from "./chat-manager.js";
import { recordReason } from "./chat-record-reasons.js";
import { SETTLE_FALLBACK_MS } from "./chat-remote-start.js";
import { FILETIME, pidReused, realHolderProbes, type HolderProbes } from "./chat-session-holder.js";
import { isChatMode } from "./chat-types.js";

export const RECONNECT_CONCURRENCY = 2;
export const LOOP_ROUNDS = 3;
export const LOOP_WINDOW_MS = 10 * 60_000;
/** After this many own ends in a row a chat waits for a message or "Connect now". */
export const MAX_SELF_EXITS = 3;
/** How long a chat waits for its session file to stop changing. */
export const QUIET_CAP_MS = 3 * 60_000;
/** The write of the round at start outlasts a lock a killed server left: stale after 10 s, the retries of the lock end after 31 s. */
export const ROUND_WRITE_MS = 35_000;
const FILETIME_EPOCH = 116_444_736_000_000_000n;
const SETTLE_POLL_MS = 100;
/** The longest one look at a busy session file waits. */
const QUIET_STEP_MS = 3_000;
/** Past the quiet window by a little: the gate compares strictly. */
const QUIET_MARGIN_MS = 250;
export interface ReconnectProbes extends HolderProbes {
  isPidAlive(pid: number): boolean;
  /** Seconds since the system booted. */
  uptimeSec(): number;
  /** Test seam of the wait for a quiet session file. */
  sleep?(ms: number): Promise<void>;
  /** Test seam: how long the round at start may take to reach the disk. */
  roundWriteMs?: number;
}

const realProbes: ReconnectProbes = { ...realHolderProbes, isPidAlive: defaultIsPidAlive, uptimeSec: () => os.uptime() };

type Manager = Pick<ChatManager, "remote" | "lifecycle" | "isLive" | "sessionOf" | "startForRemote">;
type Deps = Pick<ChatDeps, "getTask" | "findSession" | "now" | "idleMs" | "maxProcesses">;

/** An entry that keeps its place after an own end; one of a running chat whose pid was never known has no end counted. */
const isResting = (c: LiveChat): boolean => c.pid === null && c.exits > 0;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });
const log = (message: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ level: "info", message, ...fields }));

async function quietMs(deps: Deps, taskId: string): Promise<number> {
  const uuid = deps.getTask(taskId)?.sessionUuid;
  const found = uuid ? await deps.findSession(uuid).catch(() => null) : null;
  const left = found ? SESSION_BUSY_MS - (deps.now() - found.mtimeMs) : 0;
  return left > 0 ? Math.min(left, SESSION_BUSY_MS) + QUIET_MARGIN_MS : 0;
}

/** Waits until the session file has been quiet long enough, or the cap: a process that outlived the server may still be writing. */
async function untilQuiet(manager: Manager, deps: Deps, probes: ReconnectProbes, taskId: string): Promise<void> {
  for (let waited = 0; waited < QUIET_CAP_MS && !manager.lifecycle.isClosed;) {
    const left = await quietMs(deps, taskId);
    if (left === 0) return;
    const step = Math.min(left, QUIET_STEP_MS);
    await (probes.sleep ?? sleep)(step);
    waited += step;
  }
}

/** The pids recorded before the last system boot, and when that was. */
interface Boot { pids: Set<number>; at: number }

/** Why a live process forbids this start, or null. A pid that lives but whose start time is not known (not recorded, or not readable now) counts as the same one. */
async function holder(deps: Deps, probes: ReconnectProbes, taskId: string, was: LiveChat, boot: Boot): Promise<string | null> {
  const uuid = deps.getTask(taskId)?.sessionUuid;
  // A registration left by a hard kill, its pid since given to another program: stale only when its OWN time shows that. A reused
  // pid proves nothing about the session: the new process can be a Claude that holds it rightly. So an unknown format, and a
  // system whose file field cannot be compared, count as held.
  const isStale = async (pid: number, registered: string | null): Promise<boolean> => {
    const sinceBoot = registered !== null && FILETIME.test(registered) && BigInt(registered) >= BigInt(boot.at) * 10_000n + FILETIME_EPOCH;
    if (boot.pids.has(pid) && registered !== null && FILETIME.test(registered) && !sinceBoot) return true; // unknown: ask the process
    return pidReused(probes, pid, registered);
  };
  if (uuid && (await probes.sessionHolder(uuid, isStale)) !== null) return "session_held_by_process";
  if (was.pid === null || boot.pids.has(was.pid) || !probes.isPidAlive(was.pid)) return null;
  if (was.procStart === null) return "orphan_process_alive";
  const start = await probes.processStart(was.pid);
  return start === null || start === was.procStart ? "orphan_process_alive" : null;
}

/** A process of a chat whose turn was running may still be ending: asked again until it is gone, at most QUIET_CAP_MS. */
async function untilFree(manager: Manager, deps: Deps, probes: ReconnectProbes, taskId: string, was: LiveChat, boot: Boot): Promise<void> {
  for (let waited = 0; waited < QUIET_CAP_MS && !manager.lifecycle.isClosed && !manager.isLive(taskId); waited += QUIET_STEP_MS) {
    if ((await holder(deps, probes, taskId, was, boot).catch(() => "error")) === null) return;
    await (probes.sleep ?? sleep)(QUIET_STEP_MS);
  }
}

/** The slot stays taken until the process has answered (or the settle fallback passed): a start is more than the spawn. */
async function settled(manager: Manager, taskId: string): Promise<void> {
  for (let waited = 0; waited <= SETTLE_FALLBACK_MS; waited += SETTLE_POLL_MS) {
    if (!manager.isLive(taskId) || manager.sessionOf(taskId)?.meta().status !== "starting") return;
    await sleep(SETTLE_POLL_MS);
  }
}

async function reconnect(manager: Manager, deps: Deps, probes: ReconnectProbes, taskId: string, was: LiveChat, boot: Boot): Promise<void> {
  const refuse = (code: string): void => {
    if (manager.isLive(taskId)) return; // a message or "Connect now" started it meanwhile: its entry is that process's
    log("chat not reconnected after restart", { taskId, reason: recordReason(code) });
    manager.lifecycle.continues.refused(taskId, code);
    if (!(code === "too_many_chats" && isResting(was))) manager.lifecycle.dropCandidate(taskId, code); // a resting chat waits for a place
  };
  if (manager.isLive(taskId)) return;
  const held = await holder(deps, probes, taskId, was, boot).catch(() => "error");
  if (manager.isLive(taskId) || manager.lifecycle.skipsReconnect(taskId)) return;
  if (held !== null) return refuse(held);
  let reason = "error";
  const ok = await manager.startForRemote(taskId, { cause: "restart", refused: (code) => { reason = code; } }).catch(() => false);
  if (ok) return settled(manager, taskId);
  refuse(reason);
}

/**
 * Reads the record NOW, before the server takes requests: each chat's own choice goes back into the Remote Control store (so a
 * switch-off made while one waits still wins) and each recorded chat gets its mode and model back, `default` when the record
 * holds no valid mode. Nothing is written until the returned function runs (a server that then fails to get its port leaves the
 * file alone). The returned
 * function does the rest; call it once the server listens. `ready` settles when the setting has been read.
 */
export function planReconnect(manager: Manager, record: ChatLiveRecord, deps: Deps, ready: () => Promise<unknown>, probes: ReconnectProbes = realProbes): () => Promise<void> {
  record.hold();
  const was = record.snapshot();
  const chats = Object.entries(was.chats);
  const startedAt = deps.now();
  const aged = (c: LiveChat): boolean => startedAt - c.aliveAt > deps.idleMs;
  const fresh = chats.filter(([, c]) => !aged(c));
  const tooOld = chats.length > 0 && fresh.length === 0;
  for (const [taskId, on] of Object.entries(was.choices)) if (deps.getTask(taskId)) manager.remote.set(taskId, on); // a task that is gone takes its choice with it
  for (const [taskId, c] of chats) manager.lifecycle.restore(taskId, { mode: isChatMode(c.mode) ? c.mode : "default", model: c.model });
  manager.lifecycle.use(record);
  const drop = (taskId: string, reason: string): void => {
    if (manager.isLive(taskId) || manager.lifecycle.skipsReconnect(taskId)) return;
    log("chat not reconnected after restart", { taskId, reason: recordReason(reason) });
    manager.lifecycle.dropCandidate(taskId, reason);
  };
  let pending = true;
  const run = async (): Promise<void> => {
    if (!pending) return;
    pending = false;
    record.release();
    manager.lifecycle.wishesChanged(); // the choices as restored: the file loses those of tasks that are gone
    const skip = record.unreadable ? "record_unreadable" : tooOld ? "record_too_old" : null;
    const wishes = (id: string, c: LiveChat): boolean => was.choices[id] ?? c.wish;
    const marked = (c: LiveChat): boolean => c.turn === true && mayContinue(c.continuedAt, startedAt);
    const on = fresh.filter(([id, c]) => wishes(id, c) || marked(c));
    const repeated = on.filter(([, c]) => c.exits >= MAX_SELF_EXITS);
    const wanted = on.filter(([, c]) => c.exits < MAX_SELF_EXITS);
    const recent = was.rounds.filter((t) => deps.now() - t < LOOP_WINDOW_MS);
    const looping = skip === null && wanted.length > 0 && recent.length >= LOOP_ROUNDS;
    const skipped = skip ?? (looping ? "reconnect_loop_guard" : null);
    log("chat reconnect at start", { entries: chats.length, ...(skipped ? { skipped } : {}) });
    if (skipped === null || looping) {
      for (const [taskId, c] of chats) if (aged(c)) drop(taskId, "record_too_old");
      for (const [taskId] of repeated) drop(taskId, "ended_repeatedly");
    }
    if (looping) {
      for (const [taskId] of chats) manager.lifecycle.continues.drop(taskId); // one attempt: a skipped round was it
      return record.setRounds([]); // skipped once, the entries stay: the next start tries them again
    }
    if (skipped !== null) return void chats.forEach(([id]) => manager.lifecycle.dropCandidate(id, skipped));
    for (const [taskId, c] of fresh) {
      if (c.turn && !marked(c)) {
        logNotContinued(taskId, "continue_limit");
        manager.lifecycle.continues.drop(taskId);
      }
      if (!wishes(taskId, c) && !marked(c)) drop(taskId, c.turn ? "continue_limit" : "remote_off");
    }
    const since = deps.now() - probes.uptimeSec() * 1000;
    const boot: Boot = { at: Math.round(since), pids: new Set(chats.flatMap(([, c]) => (c.pid === null || c.aliveAt >= since ? [] : [c.pid]))) };
    for (const [taskId, c] of wanted) if (marked(c) && !manager.lifecycle.skipsReconnect(taskId)) manager.lifecycle.continues.offer(taskId, () => holder(deps, probes, taskId, c, boot)); // before any await: "Connect now" sends it too
    if (wanted.length === 0) return;
    record.setRounds([...recent, deps.now()]);
    // On disk before the first start: a start that takes the server down must be counted by the next one.
    if (!(await manager.lifecycle.flush(probes.roundWriteMs ?? ROUND_WRITE_MS))) {
      for (const [taskId] of wanted) if (manager.lifecycle.continues.has(taskId)) manager.lifecycle.continues.drop(taskId); // not a chat the user started meanwhile
      return log("chat reconnect at start", { entries: chats.length, skipped: "round_not_recorded" });
    }
    await ready().catch(() => undefined);
    let free = RECONNECT_CONCURRENCY;
    const queue: (() => void)[] = [];
    const attempt = async ([taskId, c]: [string, LiveChat]): Promise<void> => {
      if (manager.lifecycle.skipsReconnect(taskId)) return;
      await untilQuiet(manager, deps, probes, taskId);
      if (marked(c)) {
        await untilFree(manager, deps, probes, taskId, c, boot);
        await untilQuiet(manager, deps, probes, taskId); // the earlier process may have written while it ended
      }
      if (free > 0) free--;
      else await new Promise<void>((resolve) => queue.push(resolve));
      try {
        if (!manager.lifecycle.isClosed && !manager.lifecycle.skipsReconnect(taskId)) await reconnect(manager, deps, probes, taskId, c, boot);
      } finally {
        const next = queue.shift();
        if (next) next();
        else free++;
      }
    };
    const running = wanted.filter(([, c]) => !isResting(c));
    // Too few places for all: the chats with a running turn take theirs first.
    const crowded = running.length > deps.maxProcesses - manager.lifecycle.runningCount;
    for (const group of crowded ? [running.filter(([, c]) => marked(c)), running.filter(([, c]) => !marked(c))] : [running]) await Promise.all(group.map(attempt));
    if (manager.lifecycle.isClosed) return;
    // The running chats come first; resting ones get the places that are left, the newest first. The rest stays on the record.
    const resting = wanted.filter(([id, c]) => isResting(c) && !manager.lifecycle.skipsReconnect(id)).sort((a, b) => b[1].aliveAt - a[1].aliveAt);
    const room = Math.max(0, deps.maxProcesses - manager.lifecycle.runningCount);
    for (const [taskId] of resting.slice(room)) log("chat not reconnected after restart", { taskId, reason: "too_many_chats" });
    await Promise.all(resting.slice(0, room).map(attempt));
  };
  // Called from the listen callback without anyone waiting: a failure ends here, as a code (a message can hold a path).
  return () => run().catch((err: unknown) => console.warn(`[chat] the reconnect after the start failed (${(err as NodeJS.ErrnoException).code ?? "error"})`));
}
