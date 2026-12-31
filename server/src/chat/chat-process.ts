/*
 * chat-process.ts — one claude child process and its pipes (FR-01.86, E-13,
 * E-14, AC-10).
 *
 * Spawned with `shell: false` and an argv array. Everything about the pipes that
 * can crash a server is handled here: `error` listeners on the child and all
 * three streams, stdin writes queued behind `drain`, a write after exit or a
 * broken pipe reported as a typed `process_ended`, stdout decoded with a
 * StringDecoder and split on LF (a trailing CR stripped, a multi-byte character
 * split across chunks survives), a stdout line cap (an oversize line becomes a
 * diagnostic and the reader resyncs at the next newline), a stderr ring.
 *
 * Kill is a tree kill (`taskkill /T /F` on win32, the process group elsewhere),
 * the helper the other long-lived children of this server use.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";

import { treeKill } from "../core/preview-child-lifecycle.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatRefusal } from "./chat-types.js";

/** The slice of a child process the engine uses; tests inject a fake with the same shape. */
export interface ChatChild {
  readonly pid?: number;
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  on(event: "exit", cb: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  on(event: "error", cb: (err: Error) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

export type ChatSpawnFn = (file: string, argv: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }) => ChatChild;

export const realSpawn: ChatSpawnFn = (file, argv, opts) =>
  spawn(file, argv, {
    cwd: opts.cwd,
    env: opts.env,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    // POSIX: the child leads its own process group so the tree kill reaches its children (win32 uses taskkill /T).
    detached: process.platform !== "win32",
  }) as ChildProcess as unknown as ChatChild;

export interface ChatProcessHandlers {
  onLine(line: string): void;
  onOversize(bytes: number): void;
  onExit(info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void;
  /** The child could not be started, or a pipe broke. */
  onFault(err: Error): void;
}

/** How long a guard has to end its tree before it is killed with its group; longer than the guard's own 10 s. */
export const GUARD_GRACE_MS = 15_000;
/** The guard's exit code when processes were left that it could not end (turn-guard.py). */
export const GUARD_NOT_EMPTY = 113;

export class ChatProcess {
  private readonly child: ChatChild;
  private readonly queue: string[] = [];
  private blocked = false;
  /** Lines written during a client's handshake, in order (chat-handshake.ts); null when nothing is held. */
  private held: string[] | null = null;
  private markExited: () => void = () => undefined;
  /** Resolves once the child is gone. */
  readonly exited = new Promise<void>((resolve) => { this.markExited = resolve; });
  private ended = false;
  private stderrTail = "";
  private stderrCut = false;
  private pending = "";
  private skipping = false;

  private readonly guard: boolean;
  private hardKill: NodeJS.Timeout | undefined;
  private forced = false;
  /** A guarded child ended in a way that does not say its tree is gone. */
  unconfirmed = false;

  /** `guarded`: the child is the guard of a step (turn-guard.py), which has to live to end its tree. */
  constructor(spawnFn: ChatSpawnFn, file: string, argv: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; guarded?: boolean }, private readonly h: ChatProcessHandlers) {
    this.guard = opts.guarded === true;
    this.child = spawnFn(file, argv, opts);
    const decoder = new StringDecoder("utf8");
    this.child.stdout.on("data", (chunk: Buffer | string) => this.onStdout(typeof chunk === "string" ? chunk : decoder.write(chunk)));
    this.child.stderr.on("data", (chunk: Buffer | string) => {
      const all = this.stderrTail + String(chunk);
      if (all.length > CHAT_LIMITS.stderrBytes) this.stderrCut = true;
      this.stderrTail = all.slice(-CHAT_LIMITS.stderrBytes);
    });
    // E-14: an error event with no listener is an uncaught exception, so every stream and the child get one.
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) stream.on("error", (err: Error) => this.fault(err));
    this.child.on("error", (err) => {
      this.fault(err);
      // A spawn that failed asynchronously (ENOENT, EACCES) has no pid and never emits `exit`: finish here so the
      // session is released. A child that did start keeps the exit-based lock (it may still be running).
      if (this.child.pid === undefined) this.finish(null, null);
    });
    this.child.on("exit", (code, signal) => this.finish(code, signal));
  }

  private finish(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.hardKill);
    // A signal ends a guard only when it was killed (on macOS its own tree kill does, so only the forced one counts).
    const killed = signal !== null && this.child.pid !== undefined && process.platform !== "win32" && (process.platform === "linux" || this.forced);
    this.unconfirmed = this.guard && (code === GUARD_NOT_EMPTY || killed);
    this.queue.length = 0;
    this.held = null;
    this.markExited();
    this.h.onExit({ code, signal, stderrTail: this.cleanTail() });
  }

  /** The kept window of stderr; when it was cut, its first word may be the end of an address, so everything up to the first whitespace goes. */
  private cleanTail(): string {
    if (!this.stderrCut) return this.stderrTail;
    const at = this.stderrTail.search(/\s/);
    return at < 0 ? "" : this.stderrTail.slice(at + 1);
  }

  get pid(): number | undefined { return this.child.pid; }
  get hasExited(): boolean { return this.ended; }

  /** Split on LF, strip a trailing CR, cap one line at the stdout limit (E-13, E-14). */
  private onStdout(text: string): void {
    this.pending += text;
    let i: number;
    while ((i = this.pending.indexOf("\n")) >= 0) {
      let line = this.pending.slice(0, i);
      this.pending = this.pending.slice(i + 1);
      if (this.skipping) {
        this.skipping = false; // the tail of an oversize line: resynced
        continue;
      }
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (Buffer.byteLength(line, "utf8") > CHAT_LIMITS.stdoutLineBytes) this.h.onOversize(Buffer.byteLength(line, "utf8"));
      else if (line.trim() !== "") this.h.onLine(line);
    }
    if (this.pending.length > CHAT_LIMITS.stdoutLineBytes) {
      if (!this.skipping) this.h.onOversize(this.pending.length);
      this.skipping = true;
      this.pending = "";
    }
  }

  private fault(err: Error): void {
    if (this.ended) return;
    this.h.onFault(err);
  }

  /** Queue one stdin line; writes wait behind `drain`. A write after the child is gone is a typed refusal. */
  write(line: string): void {
    this.assertWritable();
    if (this.held) { this.held.push(line); return; }
    this.queue.push(line);
    this.pump();
  }

  /** The handshake's own lines: written at once, past what is held. */
  writeThrough(line: string): void {
    this.assertWritable();
    this.queue.push(line);
    this.pump();
  }

  private assertWritable(): void {
    if (this.ended || this.child.stdin.destroyed || this.child.stdin.writableEnded) throw new ChatRefusal("process_ended");
  }

  get isHeld(): boolean { return this.held !== null; }
  hold(): void { this.held ??= []; }
  /** Write what was held. */
  release(): void {
    const held = this.held ?? [];
    this.held = null;
    this.queue.push(...held);
    this.pump();
  }
  /** Drop what was held: it must never reach the child. */
  discardHeld(): void { this.held = null; }

  private pump(): void {
    while (!this.blocked && this.queue.length > 0) {
      const next = this.queue.shift() as string;
      let ok = true;
      try {
        ok = this.child.stdin.write(next, (err) => err && this.fault(err));
      } catch (err) {
        this.fault(err as Error);
        return;
      }
      if (!ok) {
        this.blocked = true;
        this.child.stdin.once("drain", () => {
          this.blocked = false;
          this.pump();
        });
      }
    }
  }

  /** EOF on stdin: a well-behaved CLI exits by itself. */
  endStdin(): void {
    try {
      this.child.stdin.end();
    } catch {
      /* already closed */
    }
  }

  /** EOF first (a healthy CLI exits by itself), then a tree kill. Callable again while the process has not exited. */
  kill(): void {
    if (this.ended) return;
    this.endStdin();
    // POSIX: a SIGKILL to the group would end the guard before it has ended what left the group.
    const pid = this.child.pid;
    if (this.guard && process.platform !== "win32" && pid) {
      try {
        process.kill(pid, "SIGTERM");
        this.hardKill ??= setTimeout(() => { this.forced = true; this.killTree(); }, GUARD_GRACE_MS);
        this.hardKill.unref?.();
        return;
      } catch { /* gone */ }
    }
    this.killTree();
  }

  private killTree(): void {
    if (this.ended) return;
    try {
      treeKill(this.child as unknown as Parameters<typeof treeKill>[0], "SIGKILL");
    } catch {
      /* the exit event reports the outcome */
    }
  }
}
