/*
 * chat-lifecycle.ts — what happens when a chat's Claude process starts and ends (FR-01.86, iterate-2026-12-22-chat-stays-reachable):
 * one server log line each (R-6). A line holds the task id, the cause or the end reason and, for a process that ended by itself,
 * its exit code or signal. Never the Remote Control address, never message text, never stderr.
 */
import type { Entry } from "./chat-manager-entry.js";
import type { ChatEndReason } from "./chat-types.js";

/** Why a process was started. */
export type StartCause = "message" | "remote" | "restart";

export interface ExitInfo { code: number | null; signal: NodeJS.Signals | null }

export class ChatLifecycle {
  /** Children whose end has not been logged yet. */
  private readonly open = new WeakSet<object>();

  /** A child was spawned for the entry. */
  started(e: Entry, cause: StartCause): void {
    if (e.proc) this.open.add(e.proc);
    this.log("chat process started", { taskId: e.taskId, cause });
  }

  /** The entry's child is ended by the server, or has exited; only the first call for a child counts. `exit` only for one that ended by itself. */
  ended(e: Entry, reason: ChatEndReason, exit?: ExitInfo): void {
    if (!e.proc || !this.open.delete(e.proc)) return;
    this.log("chat process ended", { taskId: e.taskId, reason, ...(exit ? { exitCode: exit.code, signal: exit.signal } : {}) });
  }

  private log(message: string, fields: Record<string, unknown>): void {
    console.log(JSON.stringify({ level: "info", message, ...fields }));
  }
}
