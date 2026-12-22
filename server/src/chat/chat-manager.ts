/*
 * chat-manager.ts — one chat per task: the session, its child process, who is
 * attached (FR-01.86, AC-2, AC-6, AC-8, AC-10, E-5, E-6, E-10, E-11, E-12).
 *
 * The one-writer rule (DO-NOT #5) is held here for the chat side: `isLive` is true
 * from the first synchronous line of a start until the child's `exit` event, so
 * the terminal's gates (pty-gate-compose.ts) see a starting chat and a dying one.
 * A start registers its `starting` entry before its first await and re-checks the
 * pty state synchronously right before the spawn (the two race windows of E-6).
 */
import { mkdirSync } from "node:fs";

import { buildChatArgv, planOf } from "./chat-argv.js";
import { checkStart, type StartPlan } from "./chat-checks.js";
import { endText } from "./chat-end-text.js";
import { CommandMemory } from "./chat-command-memory.js";
import { taskImageOk } from "./chat-image-check.js";
import { EndedHints } from "./chat-ended-hint.js";
import { isLiveEntry, newEntry, writeLine, type Entry } from "./chat-manager-entry.js";
import { finishStart } from "./chat-manager-start.js";
import { ChatRemote } from "./chat-remote.js";
import { OwnExitLedger } from "./chat-own-exit.js";
import type { ChatDeps } from "./chat-deps.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatProcess } from "./chat-process.js";
import { IdleReaper, killEntry } from "./chat-reaper.js";
import { makeRoom } from "./chat-room.js";
import { takenReasonOf } from "./chat-facts.js";
import { ChatSession, type FrameListener } from "./chat-session.js";
import { settingAllowsChat, taskViewOf } from "./task-view.js";
import { isHandingOver } from "./handover-set.js";
import { ChatRefusal, type ChatEndReason, type ChatMode, type ChatClientFrame } from "./chat-types.js";
import { redactAddresses } from "./chat-redact.js";
import { handleClientFrame } from "./chat-frames.js";
import { runServerStart, type ServerStartResult } from "./chat-server-start.js";

export class ChatManager {
  private readonly entries = new Map<string, Entry>();
  /** This server's own chat child of a task: the JSONL as it stood at its exit (E-7); outlives the entry. */
  private readonly ownExit: OwnExitLedger;
  private readonly reaper: IdleReaper;
  /** The last command list per folder (unit 3b, E-6). */
  private readonly memory = new CommandMemory();
  /** Why a chat was ended from outside (made room, idle), until its next spawn: the next entry shows it (AC-2). Not kept across a restart. */
  private readonly hints = new EndedHints();
  /** Remote Control of every chat: wish and state live in this store, beside the entries (chat-remote.ts). */
  readonly remote: ChatRemote;

  constructor(private readonly deps: ChatDeps) {
    this.remote = new ChatRemote(() => deps.now());
    this.ownExit = new OwnExitLedger(deps);
    this.reaper = new IdleReaper(() => this.entries.values(), () => deps.now(), deps.idleMs, killEntry, (id, reason) => this.endTask(id, reason), (id) => takenReasonOf(deps, id));
  }

  /** True from the start of a chat start until the child has exited (E-6). */
  isLive(taskId: string): boolean {
    const e = this.entries.get(taskId);
    return e !== undefined && isLiveEntry(e);
  }

  sessionOf(taskId: string): ChatSession | undefined { return this.entries.get(taskId)?.session; }

  /** The session of the task (created empty on first use) with `listener` attached; returns the detach function. */
  attach(taskId: string, listener: FrameListener, onDiscard?: () => void): (() => void) & { session: ChatSession } {
    const e = this.entry(taskId);
    const off = e.session.subscribe(listener);
    if (onDiscard) e.onDiscard.add(onDiscard);
    e.lastActivity = this.deps.now();
    const detach = (): void => {
      off();
      if (onDiscard) e.onDiscard.delete(onDiscard);
      e.lastActivity = this.deps.now();
      this.dropIfIdle(e);
    };
    return Object.assign(detach, { session: e.session });
  }

  /** Like `attach`, once the earlier conversation is in the session: the first snapshot a page gets already holds it. */
  async attachWhenReady(taskId: string, listener: FrameListener, onDiscard?: () => void): Promise<(() => void) & { session: ChatSession }> {
    for (;;) {
      const e = this.entry(taskId);
      await e.history.fresh();
      if (this.entries.get(taskId) === e) return this.attach(taskId, listener, onDiscard); // synchronous after the check: no gap
    }
  }

  /** The one way an entry leaves the registry; the sockets bound to it are told, so none stays on a dead session. */
  private discard(e: Entry): void {
    if (this.entries.get(e.taskId) === e) this.entries.delete(e.taskId);
    e.history.stop();
    this.closeSockets(e);
  }

  private closeSockets(e: Entry): void {
    const handlers = Array.from(e.onDiscard);
    e.onDiscard.clear();
    for (const fn of handlers) {
      try { fn(); } catch { /* a closing socket never blocks the teardown */ }
    }
  }

  /** Forget an entry nobody needs: no process, no listener, and either ended or never used. Never one that a replacement took over. */
  private dropIfIdle(e: Entry): void {
    if (this.entries.get(e.taskId) !== e) return;
    if (isLiveEntry(e) || e.session.listenerCount > 0) return;
    if (e.session.isEnded || (e.proc === null && e.session.isEmpty)) this.discard(e);
  }

  private entry(taskId: string): Entry {
    let e = this.entries.get(taskId);
    if (!e) {
      e = newEntry(this.deps, this.memory, taskId, () => this.hints.itemOf(taskId));
      this.entries.set(taskId, e);
    }
    return e;
  }

  /** One client frame. Returns an error code to send back, or null. Never throws. */
  async handle(taskId: string, frame: ChatClientFrame, bound: ChatSession): Promise<ChatRefusal | null> {
    // A socket bound to a session the registry no longer holds creates nothing: it must reconnect.
    const reg = this.entries.get(taskId);
    if (reg?.session !== bound || reg.discardOnExit) return new ChatRefusal("session_ended", "this chat was closed; reconnect");
    const e = this.entry(taskId);
    e.lastActivity = this.deps.now();
    try {
      await handleClientFrame({
        session: e.session,
        ensureProcess: () => this.ensureProcess(e),
        write: (line) => writeLine(e, line),
        imageOk: (p) => taskImageOk(this.deps, taskId, p),
        end: () => this.endTask(taskId, "stopped"),
        hasProcess: () => e.proc !== null && !e.proc.hasExited,
      }, frame);
      return null;
    } catch (err) {
      if (err instanceof ChatRefusal) {
        this.dropIfIdle(e);
        return err;
      }
      throw err;
    }
  }

  /** The first message of a task started from the launch route (E-6): see chat-server-start.ts. */
  startFromServer(taskId: string, text: string | undefined): Promise<ServerStartResult> {
    const e = this.entry(taskId);
    return runServerStart({
      sessionUuid: () => this.deps.getTask(taskId)?.sessionUuid,
      plan: async () => { await e.history.pending; return checkStart(this.deps, taskId, await this.ownExit.fingerprint(taskId)); },
      session: e.session,
      ending: () => e.discardOnExit || this.entries.get(taskId) !== e,
      hasProcess: () => e.proc !== null && !e.proc.hasExited,
      busy: () => (e.proc !== null && !e.proc.hasExited) || e.starting !== null,
      ensureProcess: () => this.ensureProcess(e),
      freshSpawn: () => e.freshSpawn,
      write: (line) => writeLine(e, line),
      end: () => this.endTask(taskId, "stopped"),
      tidy: () => this.dropIfIdle(e),
    }, text);
  }

  /** Single-flight start: a second caller waits for the first (AC-2). */
  private async ensureProcess(e: Entry): Promise<void> {
    if (e.proc && !e.proc.hasExited) return;
    if (!e.starting) {
      // At the limit one resting chat ends or this start is refused; no await between that and the registration below (E-1).
      makeRoom(this.entries.values(), e.taskId, this.deps.maxProcesses, (id) => this.endTask(id, "made_room"));
      // Registered before `start` runs a single line, so isLive is already true (race window 1, E-6).
      e.cancelled = false;
      e.starting = Promise.resolve().then(() => this.start(e)).finally(() => {
        e.starting = null;
        // The entry stayed registered while the start was awaiting; if the task was ended meanwhile it goes now.
        if (e.discardOnExit && !(e.proc && !e.proc.hasExited) && this.entries.get(e.taskId) === e) this.discard(e);
      });
    }
    await e.starting;
  }

  private async start(e: Entry): Promise<void> {
    await e.history.pending; // the session file is only read, and the read is over before a child exists (AC-6)
    const wasEnded = e.session.isEnded;
    const priorReason = e.session.meta().endedReason;
    let plan: StartPlan;
    try {
      // From here to the first init the chat is `starting`, so stop / end cover a resume too: exactly ONE status frame
      // (an ended session leaves `ended` straight into `starting`; any other goes `idle` -> `starting`).
      if (wasEnded) e.session.revive("starting");
      else e.session.setStatus("starting");
      plan = await checkStart(this.deps, e.taskId, await this.ownExit.fingerprint(e.taskId));
      // The setting is read once more directly before the spawn: it may have been switched off while the checks awaited (AC-13).
      const setting = await this.deps.taskView().catch(() => undefined);
      if (!settingAllowsChat(setting)) throw new ChatRefusal("chat_disabled", "chat is switched off in the settings");
      if (taskViewOf(setting, this.deps.getTask(e.taskId)) !== "chat") throw new ChatRefusal("task_view_terminal", "this task is switched to the terminal");
      this.launch(e, plan);
    } catch (err) {
      if (!e.proc || e.proc.hasExited) {
        if (wasEnded) e.session.end(priorReason ?? "process_ended");
        else e.session.setStatus("idle");
      }
      throw err;
    }
    // A child exists from here on (chat-manager-start.ts).
    await finishStart(e, plan, { markLaunched: (id) => this.deps.markLaunched(id), ensureReaper: () => this.reaper.ensure(), kill: (x) => this.kill(x) });
  }

  /** The synchronous tail of a start: re-check the cancel flag, the task and the pty state right before the spawn (E-6), then spawn. */
  private launch(e: Entry, plan: StartPlan): void {
    const { pty } = this.deps;
    if (e.cancelled) throw new ChatRefusal("start_cancelled", "the chat was ended while it was starting");
    if (isHandingOver(e.taskId)) throw new ChatRefusal("view_switching", "this task is being switched between chat and terminal"); // a handover began after checkStart
    const current = this.deps.getTask(e.taskId);
    if (!current) throw new ChatRefusal("task_not_found");
    if (current.state === "done") throw new ChatRefusal("task_done", "a closed task has no chat; reopen it first");
    if (pty.has(e.taskId) || pty.stoppingSince(e.taskId) !== null) throw new ChatRefusal("terminal_session_running");
    let proc: ChatProcess;
    try {
      const { dir, central } = this.deps.pastesDir(plan.task);
      if (central) mkdirSync(dir, { recursive: true });
      const meta = e.session.meta();
      const argv = [...plan.cli.prefix, ...buildChatArgv({ task: plan.task, sessionExists: plan.sessionExists, mode: (meta.mode ?? plan.defaultMode ?? "default") as ChatMode, model: meta.model, extraAddDirs: central ? [dir] : [] })];
      proc = new ChatProcess(this.deps.spawn, plan.cli.file, argv, { cwd: plan.cwd, env: this.deps.env() }, {
        onLine: (line) => this.onLine(e, line),
        onOversize: (bytes) => e.session.noteUnknown("line over the size limit", `${bytes} bytes`),
        onExit: (info) => this.onExit(e, info),
        onFault: (err) => this.onFault(e, err),
      });
    } catch (err) {
      throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
    }
    e.proc = proc;
    this.hints.forget(e.taskId);
    try { proc.write(e.session.requestCommands()); } catch { e.session.cancelCommands(); /* a dead child shows on the first message; the list is only a convenience (E-1) */ }
    this.remote.attach(e.taskId, (l) => proc.write(l)); // an effective wish switches Remote Control on right after the spawn (R-3)
    e.freshSpawn = planOf(plan.task, plan.sessionExists) === "fresh"; // a fork resumes the parent's history: no start text goes in
    e.kills = 0; // the cap is per child
    e.killNoticed = false;
  }

  private onLine(e: Entry, line: string): void {
    e.lastActivity = this.deps.now();
    const ev = parseCliLine(line);
    if (this.remote.handle(e.taskId, ev)) return; // Remote Control's lines never reach the reducer (R-3)
    const signal = e.session.feed(ev);
    if (signal) {
      e.session.end(signal.fatal, signal.detail);
      this.kill(e);
    }
  }

  private onExit(e: Entry, info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void {
    this.ownExit.record(e.taskId);
    this.remote.onExit(e.taskId);
    const tail = redactAddresses(info.stderrTail).trim().slice(-400); // redact first, then cut: an address that straddles the cut must not leak its tail
    e.session.end("process_ended", `The Claude process ended (${info.signal ?? `exit code ${info.code}`}).${tail ? ` ${tail}` : ""}`);
    if (e.discardOnExit || e.session.listenerCount === 0) this.discard(e);
  }

  private onFault(e: Entry, err: Error): void {
    e.session.end("process_ended", `The connection to the Claude process broke (${String(err.message).slice(0, 120)}).`);
    this.kill(e);
  }

  /** End the chat of a task: tell its clients why, kill the process tree (E-12). Safe when there is none. */
  endTask(taskId: string, reason: ChatEndReason): void {
    this.hints.note(taskId, reason);
    this.remote.endTask(taskId, reason);
    const e = this.entries.get(taskId);
    if (!e) return;
    e.session.end(reason, endText(reason));
    e.discardOnExit = true;
    this.closeSockets(e); // clients reconnect for a fresh snapshot instead of staying on a dying session
    if (e.proc && !e.proc.hasExited) this.kill(e);
    else if (e.starting) e.cancelled = true; // the entry stays until the start has settled; no child is spawned
    else this.discard(e);
  }

  private kill(e: Entry): void { killEntry(e); }

  killAll(): void {
    this.endAll("server_shutdown");
    this.reaper.stop();
  }

  /** E-11 (see chat-reaper.ts); public so tests and the timer drive one sweep. */
  sweepIdle(): Promise<void> { this.remote.sweep(); return this.reaper.sweep(); } // a Remote Control request that stays unanswered fails here too (R-5)

  /** Setting switched away from chat: every live chat ends (E-12). */
  endAll(reason: ChatEndReason): void {
    this.remote.dropAll();
    for (const id of Array.from(this.entries.keys())) this.endTask(id, reason);
  }
}
