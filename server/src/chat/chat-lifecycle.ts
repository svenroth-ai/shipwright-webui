/*
 * chat-lifecycle.ts — what happens when a chat's Claude process starts and ends (FR-01.86, iterate-2026-12-22-chat-stays-reachable):
 * one server log line each (R-6), and the record a restart reads (chat-live-record.ts, R-1). A line holds the task id, the cause
 * or the end reason and, for a process that ended by itself, its exit code or signal. Never the Remote Control address, never
 * message text, never stderr.
 *
 * A record entry belongs to one child process. It goes when the server ends the chat, never for a server shutdown. A process
 * that ends BY ITSELF is judged only after a short grace (a console signal or a tree kill takes the children down just before
 * the server, and those chats were running when the server went away). Then, with Remote Control wanted, the entry stays as a
 * RESTING one (no pid, one end more); otherwise it goes. Which chats rest is known only from this server life, never read
 * from the file. Every entry that really leaves logs one line with its reason.
 */
import { processStartTime } from "../core/process-start-time.js";
import { ChatContinues } from "./chat-continue.js";
import type { ChatLiveRecord } from "./chat-live-record.js";
import type { Entry } from "./chat-manager-entry.js";
import { recordReason } from "./chat-record-reasons.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatEndReason, ChatMode } from "./chat-types.js";

/** Why a process was started. */
export type StartCause = "message" | "remote" | "restart";

export interface ExitInfo { code: number | null; signal: NodeJS.Signals | null }

/** What the process was started with. */
export interface Spawned { mode: ChatMode; model: string | null }

/** Longer than the hard limit of the server's own shutdown (index.ts, 3 s). */
export const SELF_EXIT_GRACE_MS = 5_000;
export const HEARTBEAT_MS = 60_000;

export interface LifecycleOptions { graceMs?: number; heartbeatMs?: number; processStart?: (pid: number) => Promise<string | null> }

/** `users`: the user messages of the session as last counted. `turn`: a running turn as last recorded. */
interface Live { proc: object; wish: boolean; mode: string; model: string | null; users: number; turn?: boolean }

/** The server's own continue message is no message of the user; one the user typed with the same words is. */
const userMessages = (e: Entry): number => e.session.items.filter((i) => i.kind === "user" && !e.session.msgs.generated.has(i.id)).length;

export class ChatLifecycle {
  /** Children whose end has not been logged yet. */
  private readonly open = new WeakSet<object>();
  private record: ChatLiveRecord | null = null;
  private opts: Required<LifecycleOptions> = { graceMs: SELF_EXIT_GRACE_MS, heartbeatMs: HEARTBEAT_MS, processStart: processStartTime };
  /** The running processes, as last recorded. */
  private readonly live = new Map<string, Live>();
  private readonly leaving = new Map<string, ReturnType<typeof setTimeout>>();
  /** Chats ended since their last start: the reconnect at start must not bring one back. */
  private readonly gone = new Set<string>();
  /** Chats that had a process in this server life; never cleared. */
  private readonly ran = new Set<string>();
  /** Chats of this server life whose process ended by itself and which keep their entry. */
  private readonly resting = new Set<string>();
  /** Mode and model from before the restart, until the chat has a process again. */
  private readonly restored = new Map<string, { mode?: ChatMode; model?: string | null }>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  /** The turns a restart cut off that are still to be continued (chat-continue.ts). */
  readonly continues = new ChatContinues(() => (this.closed ? null : this.record), /* closing: the record stays as it is */ (limitMs) => this.flush(limitMs));

  constructor(private readonly wishOf: (taskId: string) => boolean, private readonly choices: () => Record<string, boolean>) {}

  /** The wiring hands over the record; without one (tests) only the log lines are written. */
  use(record: ChatLiveRecord, opts: LifecycleOptions = {}): void {
    this.record = record;
    record.trackRunning(() => this.live.keys());
    this.opts = { ...this.opts, ...opts };
  }

  restore(taskId: string, values: { mode: ChatMode; model: string | null }): void {
    this.restored.set(taskId, values);
  }

  /** Mode or model chosen while the chat has no process: it replaces what the record would bring back. */
  chose(taskId: string, part: { mode?: string; model?: string | null }): void {
    const was = this.restored.get(taskId);
    // A socket can detach before the first message. Keep only the validated
    // selection, never a child, transcript, or runnable record for an empty draft.
    this.restored.set(taskId, { ...was, ...part } as {mode?:ChatMode;model?:string|null});
    this.record?.patch(taskId, part);
  }

  /** The model chosen while the chat had no process; null: "Default"; undefined: never chosen. */
  chosenModel(taskId: string): string | null | undefined {
    return this.restored.get(taskId)?.model;
  }

  /** A new chat session of a task with restored values starts with them, not with the Settings default. */
  applyRestored(taskId: string, session: ChatSession): void {
    const was = this.restored.get(taskId);
    if (!was) return;
    if (was.mode) session.storeStartValue("mode", was.mode);
    if (was.model === undefined) return;
    try { session.storeStartValue("model", was.model); } catch { /* not a model name: the default model */ }
  }

  /** A child was spawned for the entry. */
  started(e: Entry, cause: StartCause, spawned: Spawned): void {
    const proc = e.proc;
    this.log("chat process started", { taskId: e.taskId, cause });
    if (!proc) return;
    this.open.add(proc);
    clearTimeout(this.leaving.get(e.taskId));
    this.leaving.delete(e.taskId);
    this.gone.delete(e.taskId);
    this.restored.delete(e.taskId);
    this.resting.delete(e.taskId);
    this.ran.add(e.taskId);
    const wish = this.wishOf(e.taskId);
    this.live.set(e.taskId, { proc, wish, ...spawned, users: userMessages(e) });
    const pid = proc.pid ?? null;
    const exits = cause === "restart" ? (this.record?.exitsOf(e.taskId) ?? 0) : 0; // a message or "Connect now" is the user's act
    const continuedAt = this.record?.snapshot().chats[e.taskId]?.continuedAt; // lasts until the user writes
    this.record?.put(e.taskId, { wish, ...spawned, pid, procStart: null, exits, ...(continuedAt ? { continuedAt } : {}) });
    if (!this.record) return;
    if (pid !== null) void this.opts.processStart(pid).then((procStart) => { if (this.live.get(e.taskId)?.proc === proc) this.record?.patch(e.taskId, { procStart }); }, () => undefined);
    if (!this.heartbeat && !this.closed) {
      this.heartbeat = setInterval(() => { if (this.live.size > 0) this.record?.touch(); }, this.opts.heartbeatMs);
      this.heartbeat.unref?.();
    }
  }

  /** A new message of the user (typed here or on the phone) ends the run of own ends, and the count of continues. */
  private noteUserMessages(e: Entry, was: Live): void {
    const users = userMessages(e);
    if (users > was.users) this.record?.patch(e.taskId, { exits: 0, continuedAt: undefined });
    was.users = users;
  }

  /** A turn runs and the user did not stop it: written when that flips. */
  private noteTurn(e: Entry, was: Live): void {
    const turn = e.session.meta().status === "running" && !e.session.controls.stopped;
    if (turn !== (was.turn ?? false)) {
      was.turn = turn;
      this.record?.patch(e.taskId, { turn: turn || undefined });
    }
  }

  /** The child said something or was written to: record a turn, a new message of the user and a confirmed change of its mode or model. */
  sync(e: Entry): void {
    const was = this.live.get(e.taskId);
    if (this.closed || !was || was.proc !== e.proc) return;
    this.noteUserMessages(e, was);
    this.noteTurn(e, was);
    const { mode, model } = e.session.meta();
    if ((mode ?? was.mode) === was.mode && (model ?? was.model) === was.model) return;
    was.mode = mode ?? was.mode;
    was.model = model ?? was.model;
    this.record?.patch(e.taskId, { mode: was.mode, model: was.model });
  }

  /** The entry's child is ended by the server, or has exited; only the first call for a child counts. `exit` only for one that ended by itself. */
  ended(e: Entry, reason: ChatEndReason, exit?: ExitInfo): void {
    const proc = e.proc;
    if (!proc || !this.open.delete(proc)) return;
    this.log("chat process ended", { taskId: e.taskId, reason, ...(exit ? { exitCode: exit.code, signal: exit.signal } : {}) });
    if (reason === "server_shutdown" || this.closed) return;
    const was = this.live.get(e.taskId);
    if (was?.proc === proc) this.noteUserMessages(e, was); // a message the process never answered counts too
    if (!exit) {
      if ((was?.proc ?? proc) === proc) this.forget(e.taskId, reason);
      return;
    }
    const timer = setTimeout(() => { if (this.live.get(e.taskId)?.proc === proc) this.endedByItself(e.taskId); }, this.opts.graceMs);
    timer.unref?.();
    this.leaving.set(e.taskId, timer);
  }

  private endedByItself(taskId: string): void {
    if (!this.wishOf(taskId)) return this.forget(taskId, "process_ended");
    this.leaving.delete(taskId);
    this.live.delete(taskId);
    this.resting.add(taskId);
    this.record?.rest(taskId);
  }

  /** The chat is over (stopped, idle, made room, handed to the terminal, gone without the wish): it does not come back after a restart. */
  forget(taskId: string, reason: ChatEndReason): void {
    if (this.closed) return;
    clearTimeout(this.leaving.get(taskId));
    this.leaving.delete(taskId);
    this.live.delete(taskId);
    this.resting.delete(taskId);
    this.restored.delete(taskId);
    this.gone.add(taskId);
    this.leave(taskId, reason);
  }

  /**
   * All chats are ended (not for a shutdown): also those the manager has no entry for. That is the resting ones, and every
   * chat that is only on the record — left over the process limit, or still waiting for the reconnect at start.
   */
  forgetResting(reason: ChatEndReason): void {
    if (reason === "server_shutdown") return;
    const onRecord = Object.keys(this.record?.snapshot().chats ?? {});
    for (const taskId of new Set([...this.resting, ...onRecord])) this.forget(taskId, reason);
  }

  /** A chat the reconnect does not start: its entry goes, unless it had a process since this server started. */
  dropCandidate(taskId: string, reason: string): void {
    if (this.ran.has(taskId)) return;
    this.restored.delete(taskId); // a later message starts with the Settings default
    if (!this.closed) this.leave(taskId, reason);
  }

  /** True when the reconnect at start has no business with the chat: ended, or it had a process in this server life. */
  skipsReconnect(taskId: string): boolean {
    return this.gone.has(taskId) || this.ran.has(taskId);
  }

  /** The processes on record now. */
  get runningCount(): number {
    return this.live.size;
  }

  private leave(taskId: string, reason: string): void {
    this.continues.forget(taskId);
    if (this.record?.remove(taskId)) this.log("chat left the reconnect record", { taskId, reason: recordReason(reason) });
  }

  /** A wish or a choice of Remote Control may have changed (a switch, the setting, a chat taken away). */
  wishesChanged(): void {
    if (this.closed) return;
    this.record?.setChoices(this.choices());
    for (const taskId of this.resting) this.record?.patch(taskId, { wish: this.wishOf(taskId) }); // never removed here: the reconnect at start decides
    for (const [taskId, was] of this.live) {
      const wish = this.wishOf(taskId);
      if (wish === was.wish) continue;
      was.wish = wish;
      this.record?.patch(taskId, { wish });
    }
  }

  /** Waits for the queued writes, at most `limitMs`; true when the record is on disk. */
  async flush(limitMs: number): Promise<boolean> {
    if (!this.record) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const written = await Promise.race([this.record.flush(), new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), limitMs); })]);
    clearTimeout(timer);
    return written;
  }

  /** The server is going away: from here on the record stays as it is. */
  close(): void {
    this.closed = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const t of this.leaving.values()) clearTimeout(t);
    this.leaving.clear();
    this.record?.stop();
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private log(message: string, fields: Record<string, unknown>): void {
    console.log(JSON.stringify({ level: "info", message, ...fields }));
  }
}
