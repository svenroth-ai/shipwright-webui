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

import { buildChatArgv } from "./chat-argv.js";
import { checkStart, type StartPlan } from "./chat-checks.js";
import { endText } from "./chat-end-text.js";
import { imageInPastes } from "./chat-image-check.js";
import { OwnExitLedger } from "./chat-own-exit.js";
import type { ChatDeps } from "./chat-deps.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatProcess } from "./chat-process.js";
import { ChatSession, type FrameListener } from "./chat-session.js";
import { ChatRefusal, type ChatEndReason, type ChatMode, type ChatClientFrame } from "./chat-types.js";
import { handleClientFrame } from "./chat-frames.js";

interface Entry {
  taskId: string;
  session: ChatSession;
  proc: ChatProcess | null;
  starting: Promise<void> | null;
  /** Remove the entry when the child has exited (the task was closed or deleted). */
  discardOnExit: boolean;
  lastActivity: number;
  /** Set by `endTask` while a start is still awaiting: the start must not spawn (a closed task gets no child). */
  cancelled: boolean;
  /** Kills sent to the child of this entry (E-7: at most KILL_ATTEMPTS, then a notice). */
  kills: number;
  killNoticed: boolean;
  /** Called when the entry is dropped from the registry: the socket bound to it closes and reconnects. */
  onDiscard: Set<() => void>;
}

const KILL_ATTEMPTS = 3;

const isLiveEntry = (e: Entry): boolean => e.starting !== null || (e.proc !== null && !e.proc.hasExited);

export class ChatManager {
  private readonly entries = new Map<string, Entry>();
  /** This server's own chat child of a task: the JSONL as it stood at its exit (E-7); outlives the entry. */
  private readonly ownExit: OwnExitLedger;
  private reaper: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: ChatDeps) {
    this.ownExit = new OwnExitLedger(deps);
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

  /** The one way an entry leaves the registry; the sockets bound to it are told, so none stays on a dead session. */
  private discard(e: Entry): void {
    if (this.entries.get(e.taskId) === e) this.entries.delete(e.taskId);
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
      e = { taskId, session: new ChatSession(taskId, this.deps.now), proc: null, starting: null, discardOnExit: false, lastActivity: this.deps.now(), cancelled: false, kills: 0, killNoticed: false, onDiscard: new Set() };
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
        write: (line) => this.write(e, line),
        imageOk: (p) => this.imageOk(taskId, p),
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

  private write(e: Entry, line: string): void {
    if (!e.proc) throw new ChatRefusal("process_ended");
    try {
      e.proc.write(line);
    } catch (err) {
      e.session.end("process_ended", "The Claude process is gone.");
      throw err;
    }
  }

  private imageOk(taskId: string, p: string): boolean {
    const task = this.deps.getTask(taskId);
    return task !== undefined && imageInPastes(this.deps.pastesDir(task).dir, p);
  }

  /** Single-flight start: a second caller waits for the first (AC-2). */
  private async ensureProcess(e: Entry): Promise<void> {
    if (e.proc && !e.proc.hasExited) return;
    if (!e.starting) {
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
      if ((await this.deps.taskView().catch(() => undefined)) !== "chat") throw new ChatRefusal("chat_disabled", "chat is switched off in the settings");
      this.launch(e, plan);
    } catch (err) {
      if (!e.proc || e.proc.hasExited) {
        if (wasEnded) e.session.end(priorReason ?? "process_ended");
        else e.session.setStatus("idle");
      }
      throw err;
    }
    // A child exists from here on. Anything that goes wrong now must not leave a live child behind a session that
    // says "starting": a failed launch mark is a warning, every other failure kills the child and ends the session.
    try {
      try {
        await this.deps.markLaunched(e.taskId);
      } catch (err) {
        e.session.addNotice(`The task could not be marked as launched (${String((err as Error).message ?? err).slice(0, 120)}); the chat continues.`, "warn");
      }
      if (plan.unverifiedCli) e.session.addNotice(`Claude Code ${plan.unverifiedCli} has not been verified for chat; some things may not work.`, "warn");
      this.ensureReaper();
    } catch (err) {
      this.kill(e);
      e.session.end("spawn_failed", "The chat could not finish starting.");
      throw new ChatRefusal("spawn_failed", String((err as Error).message ?? err).slice(0, 200));
    }
  }

  /** The synchronous tail of a start: re-check the cancel flag, the task and the pty state right before the spawn (E-6), then spawn. */
  private launch(e: Entry, plan: StartPlan): void {
    const { pty } = this.deps;
    if (e.cancelled) throw new ChatRefusal("start_cancelled", "the chat was ended while it was starting");
    const current = this.deps.getTask(e.taskId);
    if (!current) throw new ChatRefusal("task_not_found");
    if (current.state === "done") throw new ChatRefusal("task_done", "a closed task has no chat; reopen it first");
    if (pty.has(e.taskId) || pty.stoppingSince(e.taskId) !== null) throw new ChatRefusal("terminal_session_running");
    let proc: ChatProcess;
    try {
      const { dir, central } = this.deps.pastesDir(plan.task);
      if (central) mkdirSync(dir, { recursive: true });
      const meta = e.session.meta();
      const argv = [...plan.cli.prefix, ...buildChatArgv({ task: plan.task, sessionExists: plan.sessionExists, mode: (meta.mode ?? "default") as ChatMode, model: meta.model, extraAddDirs: central ? [dir] : [] })];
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
    e.kills = 0; // the cap is per child
    e.killNoticed = false;
  }

  private onLine(e: Entry, line: string): void {
    e.lastActivity = this.deps.now();
    const signal = e.session.feed(parseCliLine(line));
    if (signal) {
      e.session.end(signal.fatal, signal.detail);
      this.kill(e);
    }
  }

  private onExit(e: Entry, info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void {
    this.ownExit.record(e.taskId);
    const tail = info.stderrTail.trim().slice(-400);
    e.session.end("process_ended", `The Claude process ended (${info.signal ?? `exit code ${info.code}`}).${tail ? ` ${tail}` : ""}`);
    if (e.discardOnExit || e.session.listenerCount === 0) this.discard(e);
  }

  private onFault(e: Entry, err: Error): void {
    e.session.end("process_ended", `The connection to the Claude process broke (${String(err.message).slice(0, 120)}).`);
    this.kill(e);
  }

  /** End the chat of a task: tell its clients why, kill the process tree (E-12). Safe when there is none. */
  endTask(taskId: string, reason: ChatEndReason): void {
    const e = this.entries.get(taskId);
    if (!e) return;
    e.session.end(reason, endText(reason));
    e.discardOnExit = true;
    this.closeSockets(e); // clients reconnect for a fresh snapshot instead of staying on a dying session
    if (e.proc && !e.proc.hasExited) this.kill(e);
    else if (e.starting) e.cancelled = true; // the entry stays until the start has settled; no child is spawned
    else this.discard(e);
  }

  /** THE kill path (end, fault, sweep, repeated stop): at most KILL_ATTEMPTS kills per child in all; after that the client is told once (E-7). */
  private kill(e: Entry): void {
    if (!e.proc) return;
    if (e.kills >= KILL_ATTEMPTS) {
      if (!e.killNoticed && !e.proc.hasExited) {
        e.killNoticed = true;
        e.session.addNotice("The Claude process did not stop. It may need to be ended by hand.", "error");
      }
      return;
    }
    e.kills++;
    e.proc.kill();
  }

  /** A child that survived a kill is killed again by the sweep, within the same cap. */
  private retryKill(e: Entry): void {
    this.kill(e);
  }

  killAll(): void {
    this.endAll("server_shutdown");
    if (this.reaper) clearInterval(this.reaper);
    this.reaper = null;
  }

  /**
   * E-11: a chat with no attached client and no activity (no CLI output, no client frame) for the idle limit is
   * ended, even with a request pending or a turn flagged running (nobody can answer, and a hung child must not
   * live for ever). With a client attached nothing is reaped.
   */
  sweepIdle(): void {
    const now = this.deps.now();
    for (const e of Array.from(this.entries.values())) {
      const live = e.proc !== null && !e.proc.hasExited;
      if (live && (e.discardOnExit || e.session.isEnded)) { this.retryKill(e); continue; } // an earlier kill had no effect: try again, once per sweep, also while a client stays attached
      if (live && e.session.listenerCount === 0 && now - e.lastActivity >= this.deps.idleMs) this.endTask(e.taskId, "idle_timeout");
    }
  }

  /** Setting switched away from chat: every live chat ends (E-12). */
  endAll(reason: ChatEndReason): void {
    for (const id of Array.from(this.entries.keys())) this.endTask(id, reason);
  }

  private ensureReaper(): void {
    if (this.reaper) return;
    this.reaper = setInterval(() => this.sweepIdle(), Math.min(60_000, Math.max(1_000, Math.floor(this.deps.idleMs / 4))));
    (this.reaper as { unref?: () => void }).unref?.();
  }
}
