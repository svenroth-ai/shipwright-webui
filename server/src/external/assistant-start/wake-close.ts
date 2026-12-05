/*
 * wake-close.ts — closing a wake task and ending its terminal (wake-session
 * WU 4, FR-01.78; brief 4: "`task done` closes the task and ends its terminal
 * process; a close route that only the daemon token may call marks a wake task
 * done and ends its terminal").
 *
 * Two doors lead here:
 *
 *   - `POST /api/external/tasks/:id/wake-close` (this file): Leadwright's
 *     daemon, for a session that ran too long or sat idle. ONLY the daemon
 *     token may call it: no token, a wrong token, or the browser (which the
 *     route does not serve at all) is refused, and nothing changes. It names
 *     its own path instead of widening the existing `/close`, which the
 *     operator's board uses without any token.
 *   - the existing `POST /api/external/tasks/:id/close` (tasks/lifecycle.ts),
 *     which `lwcli task done` calls from inside the session (Leadwright
 *     `daemon/leadwright-cli-task.ts`, no token: a session has none). For a
 *     wake task that close now also ends the terminal, through `endTerminal`
 *     below, a moment after the answer so the session sees it succeed.
 *
 * The task is marked done BEFORE its process is ended, so the pty exit
 * listener (wiring.ts) sees a done task and records no "interrupted" session.
 * Both doors are idempotent: a second close of a done task still ends a
 * terminal that is somehow still there.
 */

import { Hono } from "hono";

import { DAEMON_TOKEN_HEADER, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";

export const WAKE_CLOSE_ROUTE = "/api/external/tasks/:id/wake-close";

/** How long the in-session `task done` waits before its terminal is ended: the CLI prints its result first. */
export const SESSION_CLOSE_GRACE_MS = 1_500;

export interface WakeClosePty {
  get(taskId: string): unknown;
  kill?(taskId: string): void | Promise<void>;
}

export interface WakeCloseStore {
  get(taskId: string): ExternalTask | undefined;
  patch(taskId: string, patch: Partial<ExternalTask>): ExternalTask | undefined;
  persist(): Promise<void>;
  refreshRowFromDisk?(taskId: string): Promise<ExternalTask | undefined>;
}

/** Ends the task's terminal; true when one existed and was ended. Never throws. */
export async function endTerminal(pty: WakeClosePty, taskId: string): Promise<boolean> {
  if (pty.get(taskId) === undefined || pty.kill === undefined) return false;
  try {
    await pty.kill(taskId);
    return true;
  } catch (err) {
    console.warn(`[wake-close] task ${taskId}: the terminal could not be ended: ${(err as Error).message}`);
    return false;
  }
}

/** The in-session `task done`: end the terminal after a short grace (the timer never keeps the server alive). */
export function endTerminalSoon(pty: WakeClosePty, taskId: string, delayMs: number = SESSION_CLOSE_GRACE_MS): void {
  if (pty.get(taskId) === undefined) return;
  setTimeout(() => void endTerminal(pty, taskId), delayMs).unref();
}

export interface WakeCloseRouteDeps {
  store: WakeCloseStore;
  ptyManager: WakeClosePty;
  verifyToken: (presented: string) => DaemonTokenCheck;
}

export function createWakeCloseRouter(deps: WakeCloseRouteDeps): Hono {
  const app = new Hono();
  app.post(WAKE_CLOSE_ROUTE, async (c) => {
    const presented = c.req.header(DAEMON_TOKEN_HEADER);
    if (presented === undefined) return c.json({ error: "daemon_token_required" }, 403);
    const check = deps.verifyToken(presented);
    if (!check.ok) {
      // The message may name the token file and the account: server log only.
      console.warn(`[wake-close] daemon token refused (${check.reason}): ${check.message}`);
      return c.json({ error: "daemon_token_refused", reason: check.reason }, 403);
    }
    const taskId = c.req.param("id");
    const task = (await deps.store.refreshRowFromDisk?.(taskId)) ?? deps.store.get(taskId);
    if (task === undefined) return c.json({ error: "task_not_found" }, 404);
    if (task.leadTaskKind !== "wake") return c.json({ error: "not_a_wake_task" }, 409);
    const wasDone = task.state === "done";
    if (!wasDone) {
      const before = { state: task.state, boardColumn: task.boardColumn };
      deps.store.patch(taskId, { state: "done", boardColumn: "done" });
      try {
        await deps.store.persist();
      } catch (err) {
        // Not saved (any failure): a retry must close it again, not find it "done" in memory only. Undo only while the
        // row still holds what this close wrote; a start's claim that landed meanwhile is not overwritten.
        if (deps.store.get(taskId)?.state === "done") deps.store.patch(taskId, before);
        if ((err as NodeJS.ErrnoException)?.code === "ELOCKED") return c.json({ error: "task_list_locked", message: "the task list is locked, retry" }, 409);
        throw err;
      }
    }
    const terminalEnded = await endTerminal(deps.ptyManager, taskId);
    return c.json({ closed: true, taskId, wasDone, terminalEnded });
  });
  return app;
}
