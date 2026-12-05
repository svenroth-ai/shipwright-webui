/*
 * liveness-route.ts — GET /api/external/tasks/:id/start-in-terminal and the
 * board/inbox side of an assistant session's liveness (assistant-sessions
 * WU 4A2, brief 4b). The answers are defined in session-run.ts.
 *
 * Callers are the same as the start's (start-auth.ts): Leadwright's daemon
 * with its token, or the operator's own page behind both browser guards.
 * Presence gating: with no leadwright.json the route answers 404
 * leadwright_not_set_up; a broken one 503 (broken is not absent). Only an
 * assistant's task is answered (claimed by an assistant in leadwright.json,
 * or carrying a start record); any other task is 409 not_an_assistant_task.
 *
 * Reading the liveness as the DAEMON records an interrupted session on the row
 * when it is not recorded yet; a browser GET (which a design page could fire
 * without a preflight) is read-only (WU 7). Nothing else is written, and
 * nothing is ever started.
 *
 * Also here:
 *   - `sweepInterrupted`: run once at server boot by the wiring (a restart is
 *     when every pty dies), so a session whose server restarted shows
 *     "interrupted" on the board without anyone asking. Rows with a start
 *     record, and rows WU 4A1 started before the record existed (claimed by
 *     an assistant in leadwright.json, launched, not done).
 *   - `assistantSessionNotices`: the inbox entries for an interrupted session
 *     ("start it again?") and for an idle one the reaper will close.
 */
import { Hono, type MiddlewareHandler } from "hono";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { AggregatedEntry } from "../inbox/_types.js";
import type { ReadStateFn } from "./assistant-task.js";
import { STARTS_IN_FLIGHT, assessLiveness, recordInterrupted, sessionAssistant, type LivenessReport, type RunStore } from "./session-run.js";
import { startCallerOf } from "./start-auth.js";
import { START_ROUTE } from "./start-route.js";

export interface LivenessStore extends RunStore {
  get(taskId: string): ExternalTask | undefined;
  list(): ExternalTask[];
  refreshRowFromDisk(taskId: string): Promise<ExternalTask | undefined>;
}

export type LivenessPty = Pick<PtyManager, "get" | "peekTerminalText" | "idleHint"> & Partial<Pick<PtyManager, "getLastDataAt" | "lastInputAt">>;

/**
 * The last terminal input or output of the task's live terminal (ms), or null when there is none
 * (wake-session WU 4: Leadwright's idle close reads it). Output is `lastDataAt` (set at spawn, so a
 * terminal that never spoke reads as silent since its start); input is the operator's last keystroke.
 * An answer the WebUI itself types is not counted as input, but the output it causes is.
 */
export function lastActivityMs(pty: Pick<LivenessPty, "get" | "getLastDataAt" | "lastInputAt">, taskId: string): number | null {
  if (pty.get(taskId) === undefined) return null;
  const at = Math.max(pty.getLastDataAt?.(taskId) ?? 0, pty.lastInputAt?.(taskId) ?? 0);
  return at > 0 ? at : null;
}

export interface LivenessDeps {
  store: LivenessStore;
  ptyManager: LivenessPty;
  leadsRoot: string;
  readState: ReadStateFn;
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  /** The transcript's mtime in ms (null: none); read for a resumed session only (did_not_start, WU 4A3). */
  transcriptMtimeMs?: (sessionUuid: string) => Promise<number | null>;
  now?: () => Date;
}

/**
 * Assess one row; record an interrupted session that is not recorded yet (best effort). A row
 * with no record (owner unknown) is recorded only by the boot pass (`recordUnknown`).
 */
export async function livenessOf(deps: LivenessDeps, task: ExternalTask, recordUnknown = false, mayRecord = true): Promise<LivenessReport> {
  const now = (deps.now ?? (() => new Date()))();
  const transcriptExists = (await deps.jsonlExistsOnDisk?.(task.sessionUuid)) ?? false;
  const transcriptMtimeMs = task.assistantSession?.mode === "resume" && deps.transcriptMtimeMs ? await deps.transcriptMtimeMs(task.sessionUuid) : undefined;
  // Read the terminal after the await: a start may have created it meanwhile.
  const live = deps.ptyManager.get(task.taskId);
  let screen: string | null = null;
  try {
    screen = live !== undefined ? deps.ptyManager.peekTerminalText(task.taskId) : null;
  } catch {
    screen = null; // a mirror read never breaks the answer
  }
  const report = assessLiveness({ row: task, ptyProgram: live?.shell, isClaudeProgram, screen, transcriptExists, transcriptMtimeMs, now: now.getTime(), startingHere: STARTS_IN_FLIGHT.has(task.taskId) });
  if (report.liveness !== "interrupted" || report.recorded || !mayRecord || (report.reason === "owner_unknown" && !recordUnknown)) return report;
  try {
    const runsHere = () => { const p = deps.ptyManager.get(task.taskId); return STARTS_IN_FLIGHT.has(task.taskId) || (p !== undefined && isClaudeProgram(p.shell)); };
    const marked = await recordInterrupted(deps.store, task.taskId, task.assistantSession?.runId, report.reason, now, () => !runsHere());
    return { ...report, recorded: marked };
  } catch (err) {
    console.warn(`[assistant-start] task ${task.taskId}: interrupted session not recorded: ${(err as Error).message}`);
    return report;
  }
}

function isAssistantTask(task: ExternalTask, assistants: Record<string, unknown>): boolean {
  if (task.assistantSession !== undefined) return true;
  return task.claimedBy !== undefined && Object.hasOwn(assistants, task.claimedBy);
}

export function createLivenessRouter(deps: LivenessDeps & { auth: MiddlewareHandler }): Hono {
  const app = new Hono();
  app.get(START_ROUTE, deps.auth, async (c) => {
    const caller = startCallerOf(c);
    if (caller === null) return c.json({ error: "caller_unverified" }, 401); // mounted without start-auth: never guess from a header
    const taskId = c.req.param("id");
    if (deps.store.get(taskId) === undefined) return c.json({ error: "task_not_found" }, 404);
    const state = deps.readState(deps.leadsRoot);
    if (!state.ok) {
      if (state.reason === "absent") return c.json({ error: "leadwright_not_set_up" }, 404);
      return c.json({ error: "leadwright_state_unusable", reason: state.reason }, 503);
    }
    const task = (await deps.store.refreshRowFromDisk(taskId)) ?? deps.store.get(taskId);
    if (task === undefined) return c.json({ error: "task_not_found" }, 404);
    if (!isAssistantTask(task, state.state.assistants ?? {})) return c.json({ error: "not_an_assistant_task" }, 409);
    // Only the daemon (verified token) may make this GET write `interruptedAt`: a browser GET, which a design page can
    // fire without a preflight, reports and records nothing (WU 7, from the 14D review).
    const report = await livenessOf(deps, task, false, caller === "daemon");
    const record = deps.store.get(taskId)?.assistantSession ?? task.assistantSession;
    const idleUntil = deps.ptyManager.idleHint(taskId);
    const activity = lastActivityMs(deps.ptyManager, taskId);
    return c.json({
      taskId,
      ...report,
      startedAt: record?.startedAt ?? task.launchedAt ?? null,
      mode: record?.mode ?? null,
      interruptedAt: record?.interruptedAt ?? null,
      idleCloseAt: idleUntil === null ? null : new Date(idleUntil).toISOString(),
      // Wake-session WU 4: the last terminal input or output of the session running here (null: no terminal here).
      lastActivityAt: activity === null ? null : new Date(activity).toISOString(),
    });
  });
  return app;
}

/** Record every started session whose process is gone. Returns how many were recorded. */
export async function sweepInterrupted(deps: LivenessDeps): Promise<number> {
  let marked = 0;
  const state = deps.readState(deps.leadsRoot);
  const assistants = state.ok ? (state.state.assistants ?? {}) : {};
  for (const task of deps.store.list()) {
    const record = task.assistantSession;
    if (task.state === "done" || record?.interruptedAt !== undefined) continue;
    const legacy = record === undefined && task.launchedAt !== undefined && task.state === "awaiting_external_start" && task.claimedBy !== undefined && Object.hasOwn(assistants, task.claimedBy);
    if (record === undefined && !legacy) continue;
    const report = await livenessOf(deps, task, true);
    if (report.liveness === "interrupted" && report.recorded) marked++;
  }
  return marked;
}

/** Inbox entries (presence-gated by the caller): interrupted sessions and idle ones about to be closed. */
export function assistantSessionNotices(store: Pick<LivenessStore, "list">, ptyManager: Pick<LivenessPty, "idleHint">): AggregatedEntry[] {
  const out: AggregatedEntry[] = [];
  for (const task of store.list()) {
    const record = task.assistantSession;
    // A wake task is the daemon's own: no "start it again" from the inbox (the daemon owns the daily brake and the close).
    if (record === undefined || task.state === "done" || task.leadTaskKind === "wake") continue;
    const starter = sessionAssistant(record);
    const known = starter !== null;
    const base = { kind: "assistant_session" as const, taskId: task.taskId, sessionUuid: task.sessionUuid, taskTitle: task.title, assistant: starter };
    if (record.interruptedAt !== undefined) {
      // Released claim: Leadwright decides what happens to the task; nothing to start again from here (the board still shows it).
      if (task.claimedBy === undefined) continue;
      // Resumable only by the assistant that started it; otherwise the task has to be finished or closed.
      out.push({ ...base, noticeKind: "interrupted", resumable: known && starter === task.claimedBy, at: record.interruptedAt });
      continue;
    }
    const closeAt = ptyManager.idleHint(task.taskId);
    if (closeAt !== null) out.push({ ...base, noticeKind: "idle", resumable: true, at: new Date(closeAt).toISOString() });
  }
  return out;
}
