/*
 * pty-host/host-core.ts — the logic of the PTY host process, free of sockets
 * and of the native library so it is unit-testable with a fake pty.
 *
 * Security line: the TOKEN is the boundary. Whoever holds it is treated as the server
 * and may start any allowed shell in any directory with any environment (parity with the
 * in-process pty). The allowlist re-check here (basename of a shell or claude, shells
 * without arguments) is defence in depth, not a sandbox: it keeps a stray or confused
 * client from turning the host into a "run this program" service (CLAUDE.md rules 1 + 17).
 *
 * Runtime copy: this file is copied into the host's own directory, so it may
 * import only `./protocol.js` and `../terminal/shell-kind.js`.
 */
import { statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { isClaudeProgram, isWhitelistedShell } from "../terminal/shell-kind.js";
import {
  HOST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOLS,
  validateClientFrame,
  type ClientFrame,
  type HostFrame,
  type SessionInfo,
  type SpawnFrame,
  clientMac,
  hostProof,
  macEqual,
} from "./protocol.js";

/** The per-session frames: everything that names a session and is not a spawn. */
type ControlFrame = Exclude<Extract<ClientFrame, { id: string }>, { t: "spawn" | "attach" }>;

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
  orphanTimer?: NodeJS.Timeout;
  pty: HostPty;
  info: SessionInfo;
  owner: HostConn | null;
  /** The client asked to pause (replay flow). */
  paused: boolean;
  /** The host paused it because the client socket is not draining. */
  throttled: boolean;
  /** Its owner asked to kill it: a respawn for the same task key is then allowed while the exit is in flight. */
  killRequested?: boolean;
}

export interface HostCoreOptions {
  spawn: HostSpawnImpl;
  token: string;
  hostVersion: string;
  /** Idle window with no session and no connection before `onIdle` fires. */
  idleMs: number;
  onIdle: () => void;
  isDirectory?: (p: string) => boolean;
  /** A detached (ownerless) session older than this is ended; 0 disables. A server re-adopts detached sessions with `attach`. */
  orphanTtlMs?: number;
}

const defaultIsDirectory = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** A kill the child survived must not block a respawn of its key forever. */
const KILL_REQUEST_GRACE_MS = 15_000;

/** How long an ownerless session whose kill was sent twice may stay in the table without an exit event. */
const FORGET_GRACE_MS = 5_000;

export class PtyHostCore {
  private readonly sessions = new Map<string, Session>();
  private readonly authed = new Set<HostConn>();
  /** hello seen, auth not yet: the nonces and the policy of the connection. */
  private readonly pending = new Map<HostConn, { cn: string; hn: string; keep: boolean; protocol: number }>();
  /** Connections whose sessions outlive them (hello keep=true). Everyone else's end with the connection. */
  private readonly keepers = new Set<HostConn>();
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

  isAuthed(conn: HostConn): boolean {
    return this.authed.has(conn);
  }

  connect(conn: HostConn): void {
    this.conns.add(conn);
    this.disarmIdle();
  }

  /**
   * A connection closed. A `keep` connection DETACHES its sessions (they live on); any other
   * connection takes its sessions down with it, which is what a server-owned pty always did,
   * also after a server crash. A keeping connection (the server, once it can re-adopt) leaves them for the next server.
   */
  disconnect(conn: HostConn): void {
    this.conns.delete(conn);
    this.authed.delete(conn);
    this.pending.delete(conn);
    const keep = this.keepers.delete(conn);
    for (const s of this.sessions.values()) {
      if (s.owner !== conn) continue;
      s.owner = null;
      if (!keep) {
        try { s.pty.kill(); } catch { /* already gone */ }
        // If the child ignores or survives the kill, it must not pin the host forever.
        this.armOrphan(s, Math.min(this.opts.orphanTtlMs || 10_000, 10_000));
        continue;
      }
      this.armOrphan(s, this.opts.orphanTtlMs ?? 0);
      // A paused pty with nobody left to resume it would stall forever.
      s.paused = false;
      s.throttled = false;
      this.applyPause(s);
    }
    this.armIdle();
  }

  /** Entry point for one decoded wire object from `conn`. */
  handle(conn: HostConn, raw: unknown): void {
    const frame = validateClientFrame(raw);
    if (frame === null) {
      const id = typeof (raw as { id?: unknown } | null)?.id === "string" ? (raw as { id: string }).id : undefined;
      conn.send({ t: "error", ...(id !== undefined ? { id } : {}), code: "bad_frame", message: "malformed frame" });
      return;
    }
    if (frame.t === "hello") {
      if (this.authed.has(conn)) {
        conn.send({ t: "error", code: "auth_failed", message: "hello rejected" });
        conn.close();
        return;
      }
      if (!SUPPORTED_PROTOCOLS.includes(frame.protocol)) {
        // Distinct from a wrong token (that is `auth_failed`, after the challenge): the client may retry with an older protocol.
        conn.send({ t: "error", code: "protocol_mismatch", message: "unsupported protocol", hostProtocol: HOST_PROTOCOL_VERSION });
        conn.close();
        return;
      }
      const hn = randomBytes(16).toString("hex");
      this.pending.set(conn, { cn: frame.nonce, hn, keep: frame.keep === true, protocol: frame.protocol });
      conn.send({ t: "challenge", nonce: hn, proof: hostProof(this.opts.token, frame.nonce) });
      return;
    }
    if (frame.t === "auth") {
      const p = this.pending.get(conn);
      this.pending.delete(conn);
      if (!p || !macEqual(frame.mac, clientMac(this.opts.token, p.cn, p.hn))) {
        conn.send({ t: "error", code: "auth_failed", message: "auth rejected" });
        conn.close();
        return;
      }
      this.authed.add(conn);
      if (p.keep) this.keepers.add(conn);
      conn.send({ t: "ready", protocol: p.protocol, hostVersion: this.opts.hostVersion, sessions: this.sessions.size });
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
        conn.send({ t: "sessions", items: [...this.sessions.values()].map((s) => ({ ...s.info, owned: s.owner !== null })) });
        return;
      case "attach":
        this.attach(conn, frame);
        return;
      default:
        this.control(conn, frame);
    }
  }

  private control(conn: HostConn, frame: ControlFrame): void {
    const s = this.sessions.get(frame.id);
    // Not ours to touch: another live server owns it, or it is detached and must be attached first.
    if (!s || s.owner !== conn) {
      conn.send({ t: "error", id: frame.id, code: "no_session", message: "unknown session" });
      return;
    }
    try {
      if (frame.t === "write") s.pty.write(frame.data);
      else if (frame.t === "resize") {
        s.pty.resize(frame.cols, frame.rows);
        s.info.cols = frame.cols;
        s.info.rows = frame.rows;
      } else if (frame.t === "kill") {
        s.pty.kill(frame.signal);
        s.killRequested = true; // flag only once the kill went through
        const t = setTimeout(() => { s.killRequested = false; }, KILL_REQUEST_GRACE_MS); // a child that survives must not pin its key
        t.unref?.();
      }
      else if (frame.t === "pause") this.setPaused(s, true);
      else if (frame.t === "resume") this.setPaused(s, false);
    } catch (err) {
      conn.send({ t: "error", id: frame.id, code: "op_failed", message: (err as Error).message });
    }
  }

  /** Re-adoption: a new server takes a detached session over. A session another live connection owns is refused. */
  private attach(conn: HostConn, f: { id: string; cols: number; rows: number }): void {
    const s = this.sessions.get(f.id);
    if (!s) return void conn.send({ t: "error", id: f.id, code: "no_session", message: "unknown session" });
    if (s.owner !== null && s.owner !== conn) {
      return void conn.send({ t: "error", id: f.id, code: "owned", message: "session is owned by another connection" });
    }
    s.owner = conn;
    if (s.orphanTimer) clearTimeout(s.orphanTimer);
    s.orphanTimer = undefined;
    s.paused = false;
    s.throttled = false;
    this.applyPause(s);
    try {
      s.pty.resize(f.cols, f.rows);
      s.info.cols = f.cols;
      s.info.rows = f.rows;
    } catch { /* the session may be exiting; the exit frame follows */ }
    this.disarmIdle();
    conn.send({ t: "attached", info: s.info });
  }

  private setPaused(s: Session, paused: boolean): void {
    s.paused = paused;
    this.applyPause(s);
  }

  private applyPause(s: Session): void {
    try {
      if (s.paused || s.throttled) s.pty.pause?.();
      else s.pty.resume?.();
    } catch {
      /* a failed pause never takes the host down */
    }
  }

  /** Flow control: the connection's socket is full (`on`) or drained again; its ptys stop/resume reading. */
  throttle(conn: HostConn, on: boolean): void {
    for (const s of this.sessions.values()) {
      if (s.owner !== conn || s.throttled === on) continue;
      s.throttled = on;
      this.applyPause(s);
    }
  }

  private spawn(conn: HostConn, f: SpawnFrame): void {
    const fail = (code: string, message: string): void =>
      conn.send({ t: "error", id: f.id, code, message });
    if (this.sessions.has(f.id)) return fail("exists", "session id already in use");
    // One live pty per task: a second Claude on the same session must never start next to a detached one (DO-NOT #5).
    // Only a session this very connection is killing is exempt (kill, then respawn): any other live one blocks,
    // including one this connection owns but holds no handle for (a late attach).
    if (f.key !== "" && [...this.sessions.values()].some((s) => s.info.key === f.key && !(s.owner === conn && s.killRequested))) {
      return fail("key_busy", "a session for this task is still running in the host");
    }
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
      id: f.id, pid: pty.pid, kind: f.kind, program: f.program, cwd: f.cwd, cols: f.cols, rows: f.rows, key: f.key,
    };
    const session: Session = { pty, info, owner: conn, paused: false, throttled: false };
    this.sessions.set(f.id, session);
    this.disarmIdle();
    pty.onData((data) => session.owner?.send({ t: "data", id: f.id, data }));
    pty.onExit((e) => {
      if (session.orphanTimer) clearTimeout(session.orphanTimer);
      this.sessions.delete(f.id);
      session.owner?.send({ t: "exit", id: f.id, exitCode: e.exitCode, ...(e.signal !== undefined ? { signal: e.signal } : {}) });
      this.armIdle();
    });
    conn.send({ t: "spawned", id: f.id, pid: pty.pid });
  }

  /** Nobody can reach a detached session in iteration 1: bound its life instead of keeping the host forever. */
  private armOrphan(s: Session, ttl: number): void {
    if (ttl <= 0 || s.orphanTimer) return;
    s.orphanTimer = setTimeout(() => {
      s.orphanTimer = undefined;
      if (s.owner === null) {
        // Escalate: a child that ignored the first (default, SIGHUP) kill must not pin the host.
        // node-pty on Windows throws when given a signal, so there the default kill is repeated.
        try { s.pty.kill(process.platform === "win32" ? undefined : "SIGKILL"); } catch { /* already gone */ }
        // A pty whose exit event never arrives (seen with a Windows conpty whose shell is already gone) must
        // not pin the host for good: after one more grace period the session is dropped from the table.
        const forget = setTimeout(() => {
          if (this.sessions.get(s.info.id) === s && s.owner === null) {
            this.sessions.delete(s.info.id);
            this.armIdle();
          }
        }, FORGET_GRACE_MS);
        forget.unref?.();
      }
    }, ttl);
    s.orphanTimer.unref?.();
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
