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
}

const isLiveEntry = (e: Entry): boolean => e.starting !== null || (e.proc !== null && !e.proc.hasExited);

export class ChatManager {
  private readonly entries = new Map<string, Entry>();
  /** When this server's own chat child of a task last exited (E-7); outlives the entry. */
  private readonly ownExit = new Map<string, number>();
  private reaper: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: ChatDeps) {}

  /** True from the start of a chat start until the child has exited (E-6). */
  isLive(taskId: string): boolean {
    const e = this.entries.get(taskId);
    return e !== undefined && isLiveEntry(e);
  }

  sessionOf(taskId: string): ChatSession | undefined { return this.entries.get(taskId)?.session; }

  /** The session of the task (created empty on first use) with `listener` attached; returns the detach function. */
  attach(taskId: string, listener: FrameListener): () => void {
    const e = this.entry(taskId);
    const off = e.session.subscribe(listener);
    e.lastActivity = this.deps.now();
    return () => {
      off();
      e.lastActivity = this.deps.now();
      if (!isLiveEntry(e) && e.session.listenerCount === 0 && e.session.isEnded) this.entries.delete(taskId);
    };
  }

  private entry(taskId: string): Entry {
    let e = this.entries.get(taskId);
    if (!e) {
      e = { taskId, session: new ChatSession(taskId, this.deps.now), proc: null, starting: null, discardOnExit: false, lastActivity: this.deps.now() };
      this.entries.set(taskId, e);
    }
    return e;
  }

  /** One client frame. Returns an error code to send back, or null. Never throws. */
  async handle(taskId: string, frame: ChatClientFrame): Promise<ChatRefusal | null> {
    const e = this.entry(taskId);
    e.lastActivity = this.deps.now();
    try {
      await handleClientFrame({
        session: e.session,
        ensureProcess: () => this.ensureProcess(e),
        write: (line) => this.write(e, line),
        imageOk: (p) => this.imageInPastes(taskId, p),
        hasProcess: () => e.proc !== null && !e.proc.hasExited,
      }, frame);
      return null;
    } catch (err) {
      if (err instanceof ChatRefusal) return err;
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

  private imageInPastes(taskId: string, p: string): boolean {
    const task = this.deps.getTask(taskId);
    if (!task) return false;
    const { dir } = this.deps.pastesDir(task);
    const norm = (x: string) => x.replace(/\\/g, "/").toLowerCase();
    return norm(p).startsWith(`${norm(dir)}/`) && !p.includes("..");
  }

  /** Single-flight start: a second caller waits for the first (AC-2). */
  private async ensureProcess(e: Entry): Promise<void> {
    if (e.proc && !e.proc.hasExited) return;
    if (!e.starting) {
      // Registered before `start` runs a single line, so isLive is already true (race window 1, E-6).
      e.starting = Promise.resolve().then(() => this.start(e)).finally(() => { e.starting = null; });
    }
    await e.starting;
  }

  private async start(e: Entry): Promise<void> {
    const wasEnded = e.session.isEnded;
    try {
      e.session.setStatus("starting");
      const plan = await checkStart(this.deps, e.taskId, this.ownExit.get(e.taskId) ?? null);
      this.launch(e, plan);
      if (wasEnded) e.session.revive();
      await this.deps.markLaunched(e.taskId);
      if (plan.unverifiedCli) e.session.addNotice(`Claude Code ${plan.unverifiedCli} has not been verified for chat; some things may not work.`, "warn");
      this.ensureReaper();
    } catch (err) {
      if (!e.proc) e.session.setStatus(wasEnded ? "ended" : "idle");
      throw err;
    }
  }

  /** The synchronous tail of a start: re-check the pty state right before the spawn (E-6), then spawn. */
  private launch(e: Entry, plan: StartPlan): void {
    const { pty } = this.deps;
    if (pty.has(e.taskId) || pty.stoppingSince(e.taskId) !== null) throw new ChatRefusal("terminal_session_running");
    const { dir, central } = this.deps.pastesDir(plan.task);
    if (central) mkdirSync(dir, { recursive: true });
    const meta = e.session.meta();
    const argv = [...plan.cli.prefix, ...buildChatArgv({ task: plan.task, sessionExists: plan.sessionExists, mode: (meta.mode ?? "default") as ChatMode, model: meta.model, extraAddDirs: central ? [dir] : [] })];
    let proc: ChatProcess;
    try {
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
  }

  private onLine(e: Entry, line: string): void {
    e.lastActivity = this.deps.now();
    const signal = e.session.feed(parseCliLine(line));
    if (signal) {
      e.session.end(signal.fatal, signal.detail);
      e.proc?.kill();
    }
  }

  private onExit(e: Entry, info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void {
    this.ownExit.set(e.taskId, this.deps.now());
    const tail = info.stderrTail.trim().slice(-400);
    e.session.end("process_ended", `The Claude process ended (${info.signal ?? `exit code ${info.code}`}).${tail ? ` ${tail}` : ""}`);
    if (e.discardOnExit || e.session.listenerCount === 0) this.entries.delete(e.taskId);
  }

  private onFault(e: Entry, err: Error): void {
    e.session.end("process_ended", `The connection to the Claude process broke (${String(err.message).slice(0, 120)}).`);
    e.proc?.kill();
  }

  /** End the chat of a task: tell its clients why, kill the process tree (E-12). Safe when there is none. */
  endTask(taskId: string, reason: ChatEndReason): void {
    const e = this.entries.get(taskId);
    if (!e) return;
    e.session.end(reason, reason === "task_closed" ? "The task was closed." : reason === "idle_timeout" ? "The chat was idle for too long and has been stopped." : undefined);
    e.discardOnExit = true;
    if (e.proc && !e.proc.hasExited) e.proc.kill();
    else this.entries.delete(taskId);
  }

  killAll(): void {
    for (const id of Array.from(this.entries.keys())) this.endTask(id, "server_shutdown");
    if (this.reaper) clearInterval(this.reaper);
    this.reaper = null;
  }

  /** E-11: idle = no client, no turn, no pending request, for the idle limit. */
  sweepIdle(): void {
    const now = this.deps.now();
    for (const e of Array.from(this.entries.values())) {
      const live = e.proc !== null && !e.proc.hasExited;
      if (live && e.session.listenerCount === 0 && !e.session.isRunning && !e.session.hasPending() && now - e.lastActivity >= this.deps.idleMs) this.endTask(e.taskId, "idle_timeout");
    }
  }

  private ensureReaper(): void {
    if (this.reaper) return;
    this.reaper = setInterval(() => this.sweepIdle(), Math.min(60_000, Math.max(1_000, Math.floor(this.deps.idleMs / 4))));
    (this.reaper as { unref?: () => void }).unref?.();
  }
}
