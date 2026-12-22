/*
 * chat-lifecycle.ts — what happens when a chat's Claude process starts and ends (FR-01.86, iterate-2026-12-22-chat-stays-reachable):
 * one server log line each (R-6), and the record of running chats (chat-live-record.ts, R-1). A line holds the task id, the cause
 * or the end reason and, for a process that ended by itself, its exit code or signal. Never the Remote Control address, never
 * message text, never stderr.
 *
 * The record loses an entry when the server ends the chat or sees its process end, never for a server shutdown. A process that
 * ends BY ITSELF is removed only after a short grace: a console signal or a tree kill takes the children down just before the
 * server, and those chats were running when the server went away.
 */
import type { ChatLiveRecord, LiveWish } from "./chat-live-record.js";
import type { Entry } from "./chat-manager-entry.js";
import type { ChatEndReason } from "./chat-types.js";

/** Why a process was started. */
export type StartCause = "message" | "remote" | "restart";

export interface ExitInfo { code: number | null; signal: NodeJS.Signals | null }

/** Longer than the hard limit of the server's own shutdown (index.ts, 3 s). */
export const SELF_EXIT_GRACE_MS = 5_000;

export class ChatLifecycle {
  /** Children whose end has not been logged yet. */
  private readonly open = new WeakSet<object>();
  private record: ChatLiveRecord | null = null;
  private graceMs = SELF_EXIT_GRACE_MS;
  /** The chats with a running process, as last recorded. */
  private readonly live = new Map<string, LiveWish>();
  private readonly leaving = new Map<string, ReturnType<typeof setTimeout>>();
  /** Chats ended since their last start: the reconnect at start must not bring one back. */
  private readonly gone = new Set<string>();
  private closed = false;

  constructor(private readonly wishOf: (taskId: string) => LiveWish) {}

  /** The wiring hands over the record; without one (tests) only the log lines are written. */
  use(record: ChatLiveRecord, graceMs = SELF_EXIT_GRACE_MS): void {
    this.record = record;
    this.graceMs = graceMs;
  }

  /** A child was spawned for the entry. */
  started(e: Entry, cause: StartCause): void {
    if (e.proc) this.open.add(e.proc);
    this.log("chat process started", { taskId: e.taskId, cause });
    clearTimeout(this.leaving.get(e.taskId));
    this.leaving.delete(e.taskId);
    this.gone.delete(e.taskId);
    const w = this.wishOf(e.taskId);
    this.live.set(e.taskId, w);
    this.record?.add(e.taskId, w);
  }

  /** The entry's child is ended by the server, or has exited; only the first call for a child counts. `exit` only for one that ended by itself. */
  ended(e: Entry, reason: ChatEndReason, exit?: ExitInfo): void {
    if (!e.proc || !this.open.delete(e.proc)) return;
    this.log("chat process ended", { taskId: e.taskId, reason, ...(exit ? { exitCode: exit.code, signal: exit.signal } : {}) });
    if (reason === "server_shutdown" || this.closed) return;
    if (!exit) return this.forget(e.taskId);
    const timer = setTimeout(() => this.forget(e.taskId), this.graceMs);
    timer.unref?.();
    this.leaving.set(e.taskId, timer);
  }

  /** The chat is over (stopped, idle, made room, handed to the terminal, gone by itself): it does not come back after a restart. */
  forget(taskId: string): void {
    if (this.closed) return;
    clearTimeout(this.leaving.get(taskId));
    this.leaving.delete(taskId);
    this.live.delete(taskId);
    this.gone.add(taskId);
    this.record?.remove(taskId);
  }

  isForgotten(taskId: string): boolean {
    return this.gone.has(taskId);
  }

  /** A wish of Remote Control may have changed (a switch, or the setting). */
  wishesChanged(): void {
    if (this.closed) return;
    for (const [taskId, was] of this.live) {
      const now = this.wishOf(taskId);
      if (now.wish === was.wish && now.own === was.own) continue;
      this.live.set(taskId, now);
      this.record?.setWish(taskId, now);
    }
  }

  /** The server is going away: from here on the record stays as it is. */
  close(): void {
    this.closed = true;
    for (const t of this.leaving.values()) clearTimeout(t);
    this.leaving.clear();
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private log(message: string, fields: Record<string, unknown>): void {
    console.log(JSON.stringify({ level: "info", message, ...fields }));
  }
}
