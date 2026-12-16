/*
 * pty-host/host-core.ts — the logic of the PTY host process, free of sockets
 * and of the native library so it is unit-testable with a fake pty.
 *
 * Security line: the host re-checks the shell / claude allowlist itself. The
 * server's PtyManager checks it too, but the host listens on a local endpoint
 * and must never become a generic "run this program" service (CLAUDE.md
 * rules 1 + 17).
 *
 * Runtime copy: this file is copied into the host's own directory, so it may
 * import only `./protocol.js` and `../terminal/shell-kind.js`.
 */
import { statSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { isClaudeProgram, isWhitelistedShell } from "../terminal/shell-kind.js";
import {
  HOST_PROTOCOL_VERSION,
  validateClientFrame,
  type ClientFrame,
  type HostFrame,
  type SessionInfo,
  type SpawnFrame,
} from "./protocol.js";

/** The per-session frames: everything that names a session and is not a spawn. */
type ControlFrame = Exclude<Extract<ClientFrame, { id: string }>, { t: "spawn" }>;

/** Subset of the native pty the host needs. */
export interface HostPty {
  readonly pid: number;
  onData(cb: (data: string) => void): unknown;
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): unknown;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  pause?(): void;
  resume?(): void;
}

export type HostSpawnImpl = (
  program: string,
  args: string[],
  opts: { cwd: string; cols: number; rows: number; env: Record<string, string>; name: string },
) => HostPty;

/** One client connection as the core sees it. */
export interface HostConn {
  send(frame: HostFrame): void;
  close(): void;
}

interface Session {
  pty: HostPty;
  info: SessionInfo;
  owner: HostConn | null;
  paused: boolean;
}

export interface HostCoreOptions {
  spawn: HostSpawnImpl;
  token: string;
  hostVersion: string;
  /** Idle window with no session and no connection before `onIdle` fires. */
  idleMs: number;
  onIdle: () => void;
  isDirectory?: (p: string) => boolean;
}

const defaultIsDirectory = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function tokenOk(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class PtyHostCore {
  private readonly sessions = new Map<string, Session>();
  private readonly authed = new Set<HostConn>();
  private readonly conns = new Set<HostConn>();
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly isDirectory: (p: string) => boolean;

  constructor(private readonly opts: HostCoreOptions) {
    this.isDirectory = opts.isDirectory ?? defaultIsDirectory;
    this.armIdle();
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  connect(conn: HostConn): void {
    this.conns.add(conn);
    this.disarmIdle();
  }

  /** A connection closed: its sessions are DETACHED, never killed. */
  disconnect(conn: HostConn): void {
    this.conns.delete(conn);
    this.authed.delete(conn);
    for (const s of this.sessions.values()) {
      if (s.owner !== conn) continue;
      s.owner = null;
      // A paused pty with nobody left to resume it would stall forever.
      if (s.paused) this.setPaused(s, false);
    }
    this.armIdle();
  }

  /** Entry point for one decoded wire object from `conn`. */
  handle(conn: HostConn, raw: unknown): void {
    const frame = validateClientFrame(raw);
    if (frame === null) {
      conn.send({ t: "error", code: "bad_frame", message: "malformed frame" });
      return;
    }
    if (frame.t === "hello") {
      if (frame.protocol !== HOST_PROTOCOL_VERSION || !tokenOk(frame.token, this.opts.token)) {
        conn.send({ t: "error", code: "auth_failed", message: "hello rejected" });
        conn.close();
        return;
      }
      this.authed.add(conn);
      conn.send({
        t: "ready",
        protocol: HOST_PROTOCOL_VERSION,
        hostVersion: this.opts.hostVersion,
        sessions: this.sessions.size,
      });
      return;
    }
    if (!this.authed.has(conn)) {
      conn.send({ t: "error", code: "not_authed", message: "hello first" });
      conn.close();
      return;
    }
    switch (frame.t) {
      case "spawn":
        this.spawn(conn, frame);
        return;
      case "list":
        conn.send({ t: "sessions", items: [...this.sessions.values()].map((s) => s.info) });
        return;
      default:
        this.control(conn, frame);
    }
  }

  private control(conn: HostConn, frame: ControlFrame): void {
    const s = this.sessions.get(frame.id);
    if (!s) {
      conn.send({ t: "error", id: frame.id, code: "no_session", message: "unknown session" });
      return;
    }
    try {
      if (frame.t === "write") s.pty.write(frame.data);
      else if (frame.t === "resize") {
        s.pty.resize(frame.cols, frame.rows);
        s.info.cols = frame.cols;
        s.info.rows = frame.rows;
      } else if (frame.t === "kill") s.pty.kill(frame.signal);
      else if (frame.t === "pause") this.setPaused(s, true);
      else if (frame.t === "resume") this.setPaused(s, false);
    } catch (err) {
      conn.send({ t: "error", id: frame.id, code: "op_failed", message: (err as Error).message });
    }
  }

  private setPaused(s: Session, paused: boolean): void {
    s.paused = paused;
    try {
      if (paused) s.pty.pause?.();
      else s.pty.resume?.();
    } catch {
      /* a failed pause never takes the host down */
    }
  }

  private spawn(conn: HostConn, f: SpawnFrame): void {
    const fail = (code: string, message: string): void =>
      conn.send({ t: "error", id: f.id, code, message });
    if (this.sessions.has(f.id)) return fail("exists", "session id already in use");
    if (f.kind === "claude" ? !isClaudeProgram(f.program) : !isWhitelistedShell(f.program)) {
      return fail("program_rejected", "program is not on the allowlist");
    }
    if (f.kind === "shell" && f.args.length > 0) {
      return fail("program_rejected", "a shell is started without arguments");
    }
    if (!this.isDirectory(f.cwd)) return fail("cwd_unusable", "cwd is not a directory");
    let pty: HostPty;
    try {
      pty = this.opts.spawn(f.program, f.args, {
        cwd: f.cwd, cols: f.cols, rows: f.rows, env: f.env, name: f.name,
      });
    } catch (err) {
      return fail("spawn_failed", (err as Error).message);
    }
    const info: SessionInfo = {
      id: f.id, pid: pty.pid, kind: f.kind, program: f.program, cwd: f.cwd, cols: f.cols, rows: f.rows,
    };
    const session: Session = { pty, info, owner: conn, paused: false };
    this.sessions.set(f.id, session);
    this.disarmIdle();
    pty.onData((data) => session.owner?.send({ t: "data", id: f.id, data }));
    pty.onExit((e) => {
      this.sessions.delete(f.id);
      session.owner?.send({ t: "exit", id: f.id, exitCode: e.exitCode, ...(e.signal !== undefined ? { signal: e.signal } : {}) });
      this.armIdle();
    });
    conn.send({ t: "spawned", id: f.id, pid: pty.pid });
  }

  private armIdle(): void {
    if (this.sessions.size > 0 || this.conns.size > 0 || this.idleTimer) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.sessions.size === 0 && this.conns.size === 0) this.opts.onIdle();
    }, this.opts.idleMs);
    this.idleTimer.unref?.();
  }

  private disarmIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
