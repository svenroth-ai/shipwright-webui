/*
 * pty-host/host-client.ts — the server side of the PTY host link.
 *
 * `createHostSpawnFn` returns a `PtySpawnFn`, so PtyManager is unchanged: the
 * spawn call returns a SYNCHRONOUS proxy handle at once. Frames sent before
 * the host has answered `hello` are queued, so a write right after spawn is
 * never lost. Spawn errors that only the host can detect arrive later as
 * `onExit` with `HOST_SPAWN_FAILED_EXIT`; the server pre-checks the cwd itself
 * so the WS-upgrade rejection (task_cwd_unusable) keeps its synchronous path.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { Socket } from "node:net";
import type { PtyHandleApi, PtySpawnFn } from "../terminal/pty-manager.js";
import { isClaudeProgram } from "../terminal/shell-kind.js";
import { buildSpawnEnv } from "../terminal/spawn-env.js";
import {
  HOST_PROTOCOL_VERSION,
  LineSplitter,
  encodeFrame,
  clientMac,
  hostProof,
  macEqual,
  tryParse,
  type ClientFrame,
  type HostFrame,
  type SessionInfo,
} from "./protocol.js";

/** onExit code for "the host could not start / lost this session". */
export const HOST_SPAWN_FAILED_EXIT = -1;
const SPAWN_ERROR_CODES = new Set(["program_rejected", "cwd_unusable", "spawn_failed", "exists", "key_busy"]);
/** Frames queued while the link is not ready; beyond this the link is treated as dead. */
const MAX_QUEUED_FRAMES = 10_000;
/** The host must answer hello within this window, or the link is dead (queued input is never held forever). */
export const HANDSHAKE_TIMEOUT_MS = 5000;
/** A list or attach request the host does not answer within this window counts as failed. */
export const REQUEST_TIMEOUT_MS = 5000;

type ExitCb = (e: { exitCode: number; signal?: number }) => void;
type DataCb = (data: string) => void;

interface Proxy {
  data: Set<DataCb>;
  exit: Set<ExitCb>;
  done: boolean;
  /** The host confirmed the spawn; until then a bad_frame answer means "it will never start". */
  spawned: boolean;
  /** Output / exit that arrived before anyone subscribed (an adopted session talks as soon as it is attached). */
  early: string[];
  earlyBytes: number;
  earlyExit?: { exitCode: number; signal?: number };
}
const MAX_EARLY_BYTES = 1024 * 1024;

export class HostLink {
  private socket: Socket | null = null;
  private ready = false;
  private dead = false;
  private handshakeTimer: NodeJS.Timeout | null = null;
  private readonly nonce = randomBytes(16).toString("hex");
  /** The host has proved it knows the token. `ready` and everything after it is refused until then. */
  private proven = false;
  private readonly queue: ClientFrame[] = [];
  private readonly proxies = new Map<string, Proxy>();
  private listWaiters: Array<(items: SessionInfo[] | null) => void> = [];
  private readonly attachWaiters = new Map<string, (info: SessionInfo | null, why?: "refused" | "timeout") => void>();

  constructor(
    private readonly connect: () => Socket,
    private readonly token: string,
    private readonly onLinkLost: (reason: string) => void = () => {},
    private readonly onReady: (sessionsInHost: number, hostVersion: string) => void = () => {},
    private readonly handshakeTimeoutMs: number = HANDSHAKE_TIMEOUT_MS,
    /** Keep the sessions in the host when this link goes away (otherwise the host ends them). */
    private readonly keep: boolean = false,
    private readonly onLate: (msg: string) => void = (m) => console.warn(m),
    /** The protocol negotiated with this host (an older host keeps being served with its own version). */
    private readonly protocol: number = HOST_PROTOCOL_VERSION,
  ) {}

  /** True once the link failed or was closed; a dead link never comes back (a new HostLink is needed). */
  get isDead(): boolean {
    return this.dead;
  }

  /** Open the link. Call once; frames sent earlier or later are queued until `ready`. */
  open(): void {
    const socket = this.connect();
    this.socket = socket;
    socket.setEncoding("utf8");
    const splitter = new LineSplitter();
    socket.on("data", (chunk: string) => {
      for (const line of splitter.push(chunk)) this.onFrame(tryParse(line) as HostFrame);
      if (splitter.overflow) socket.destroy();
    });
    socket.on("error", () => socket.destroy());
    socket.on("close", () => this.lost("host connection closed"));
    socket.on("connect", () => {
      socket.write(encodeFrame({
        t: "hello", protocol: this.protocol, nonce: this.nonce, ...(this.keep ? { keep: true } : {}),
      }));
    });
    this.handshakeTimer = setTimeout(() => {
      if (!this.ready) this.lost("host did not answer hello in time");
    }, this.handshakeTimeoutMs);
    this.handshakeTimer.unref?.();
  }

  send(frame: ClientFrame): void {
    if (this.dead) return;
    if (!this.ready) {
      if (this.queue.length >= MAX_QUEUED_FRAMES) return this.lost("host link queue overflow");
      this.queue.push(frame);
      return;
    }
    this.socket?.write(encodeFrame(frame));
  }

  /** The sessions the host holds (including detached ones). Resolves to [] when the link is down or silent. */
  async listSessions(): Promise<SessionInfo[]> {
    return (await this.requestList()) ?? [];
  }

  /** Like `listSessions`, but null when the host did not answer (an empty answer then means "holds nothing"). */
  requestList(): Promise<SessionInfo[] | null> {
    if (this.dead) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(null), REQUEST_TIMEOUT_MS);
      const done = (items: SessionInfo[] | null): void => {
        clearTimeout(timer);
        this.listWaiters = this.listWaiters.filter((w) => w !== done);
        resolve(items);
      };
      this.listWaiters.push(done);
      this.send({ t: "list" });
    });
  }

  /**
   * Take over a detached session after a server restart. Resolves to a proxy handle, or null when the
   * session is gone or owned by someone else ("refused"), or "timeout" when the host did not answer or the
   * link is down. The caller repaints via the existing redraw nudge, so no scroll buffer crosses the link.
   * A host that answers only AFTER the timeout leaves the session owned by this link without a handle; it is
   * detached again when the server stops (kept sessions) and picked up at the next start - never killed.
   */
  adopt(info: SessionInfo, cols: number, rows: number): Promise<PtyHandleApi | "refused" | "timeout"> {
    if (this.dead) return Promise.resolve("timeout");
    if (this.proxies.has(info.id)) return Promise.resolve("refused");
    const proxy = this.register(info.id);
    proxy.spawned = true;
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(null, "timeout"), REQUEST_TIMEOUT_MS);
      const settle = (got: SessionInfo | null, why: "refused" | "timeout" = "refused"): void => {
        clearTimeout(timer);
        this.attachWaiters.delete(info.id);
        if (got === null) this.proxies.delete(info.id);
        resolve(got === null ? why : this.handleFor(info.id, proxy));
      };
      this.attachWaiters.set(info.id, settle);
      this.send({ t: "attach", id: info.id, cols, rows });
    });
  }

  handleFor(id: string, proxy: Proxy): PtyHandleApi {
    return {
      onData: (cb) => {
        proxy.data.add(cb);
        for (const chunk of proxy.early.splice(0)) cb(chunk);
        proxy.earlyBytes = 0;
        return { dispose: () => void proxy.data.delete(cb) };
      },
      onExit: (cb) => {
        proxy.exit.add(cb);
        if (proxy.earlyExit) { const e = proxy.earlyExit; proxy.earlyExit = undefined; cb(e); }
        return { dispose: () => void proxy.exit.delete(cb) };
      },
      write: (data) => this.send({ t: "write", id, data }),
      resize: (c, r) => this.send({ t: "resize", id, cols: c, rows: r }),
      kill: (signal) => this.send({ t: "kill", id, ...(signal !== undefined ? { signal } : {}) }),
      pause: () => this.send({ t: "pause", id }),
      resume: () => this.send({ t: "resume", id }),
    };
  }

  register(id: string): Proxy {
    const p: Proxy = { data: new Set(), exit: new Set(), done: false, spawned: false, early: [], earlyBytes: 0 };
    this.proxies.set(id, p);
    return p;
  }

  /**
   * Deliberate close (shutdown). Without `keep` the host ends this link's sessions anyway, so the
   * proxies are finished HERE: PtyManager's onExit side effects (stopped marker, exit listener that
   * records an interrupted assistant session) then run exactly as they do in-process. With `keep`
   * the sessions live on and nothing is reported. The socket is ended, not destroyed, so a kill
   * frame written a moment ago still reaches the host.
   */
  close(): void {
    if (this.dead) return;
    this.dead = true;
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.queue.length = 0;
    if (!this.keep) for (const id of this.proxies.keys()) this.finish(id, { exitCode: HOST_SPAWN_FAILED_EXIT });
    else this.proxies.clear(); // kept sessions live on in the host; this link holds nothing after the detach
    const socket = this.socket;
    if (!socket) return;
    socket.end();
    setTimeout(() => socket.destroy(), 500).unref?.();
  }

  private onFrame(f: HostFrame | undefined): void {
    if (!f || typeof f !== "object") return;
    if (f.t === "challenge") {
      // The host must prove it knows the token BEFORE we answer or send anything: a process that only
      // squatted the endpoint name cannot, and learns nothing (the token is never sent).
      if (this.ready || !macEqual(f.proof, hostProof(this.token, this.nonce))) return this.lost("host failed to prove the token");
      this.proven = true;
      this.socket?.write(encodeFrame({ t: "auth", mac: clientMac(this.token, this.nonce, f.nonce) }));
    } else if (!this.proven) {
      // Any other frame before a verified challenge (a bare `ready` from an endpoint squatter, say) is a violation.
      this.lost("host skipped the proof");
    } else if (f.t === "ready") {
      if (f.protocol !== this.protocol) return this.lost("host answered with another protocol version");
      this.ready = true;
      if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
      for (const q of this.queue.splice(0)) this.socket?.write(encodeFrame(q));
      this.onReady(f.sessions, f.hostVersion);
    } else if (f.t === "sessions") {
      for (const w of this.listWaiters.splice(0)) w(f.items);
    } else if (f.t === "attached") {
      const waiter = this.attachWaiters.get(f.info.id);
      if (waiter) waiter(f.info);
      else this.onLate(`[pty-host] session ${f.info.id} (task ${f.info.key}) was attached after the adopt timeout: it stays running in the host, owned by this server, until the server stops`);
    } else if (f.t === "data") {
      const p = this.proxies.get(f.id);
      if (p && p.data.size === 0) {
        if (p.earlyBytes < MAX_EARLY_BYTES) { p.early.push(f.data); p.earlyBytes += f.data.length; }
      } else for (const cb of p?.data ?? []) cb(f.data);
    } else if (f.t === "spawned") {
      const p = this.proxies.get(f.id);
      if (p) p.spawned = true;
    } else if (f.t === "exit") {
      this.finish(f.id, { exitCode: f.exitCode, ...(f.signal !== undefined ? { signal: f.signal } : {}) });
    } else if (f.t === "error") {
      // Only a refused SPAWN ends a proxy. A failed write/resize/kill (`op_failed`, `no_session`) leaves
      // the pty alive in the host; reporting it as exited would let the UI start a second Claude on it.
      const proxy = f.id !== undefined ? this.proxies.get(f.id) : undefined;
      if (f.id !== undefined && this.attachWaiters.has(f.id)) { // any refusal of an attach settles only that session
        return this.attachWaiters.get(f.id)?.(null);
      }
      if (f.id !== undefined && (SPAWN_ERROR_CODES.has(f.code) || (f.code === "bad_frame" && proxy && !proxy.spawned))) {
        this.finish(f.id, { exitCode: HOST_SPAWN_FAILED_EXIT });
      }
      else if (f.code === "auth_failed") this.lost("host rejected the token");
      else if (f.code === "protocol_mismatch") this.lost("host does not speak this protocol version");
    }
  }

  private finish(id: string, e: { exitCode: number; signal?: number }): void {
    const p = this.proxies.get(id);
    if (!p || p.done) return;
    p.done = true;
    this.proxies.delete(id);
    if (p.exit.size === 0) p.earlyExit = e; // replayed to the first onExit subscriber
    for (const cb of p.exit) cb(e);
  }

  private lost(reason: string): void {
    if (this.dead) return;
    this.dead = true;
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.queue.length = 0; // queued keystrokes of a dead link must not stay in memory
    this.socket?.destroy();
    for (const w of this.listWaiters.splice(0)) w(null);
    for (const w of [...this.attachWaiters.values()]) w(null, "timeout");
    for (const id of this.proxies.keys()) this.finish(id, { exitCode: HOST_SPAWN_FAILED_EXIT });
    this.onLinkLost(reason);
  }
}

/** Build the PtySpawnFn that PtyManager gets instead of the in-process node-pty one. */
export function createHostSpawnFn(link: HostLink): PtySpawnFn {
  return (shell, args, opts): PtyHandleApi => {
    // A dead link would swallow the spawn silently. Throwing here reaches PtyManager's
    // spawn try/catch (PtySpawnFailedError), so the caller gets a clean refusal instead.
    if (link.isDead) throw new Error("pty host link is down");
    const id = randomUUID();
    const proxy = link.register(id);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(buildSpawnEnv(process.env as Record<string, string | undefined>, opts.env))) {
      if (v !== undefined) env[k] = v;
    }
    const cols = opts.cols ?? 120;
    const rows = opts.rows ?? 30;
    link.send({
      t: "spawn", id, kind: isClaudeProgram(shell) ? "claude" : "shell", program: shell, args,
      cwd: opts.cwd, cols, rows, name: opts.name ?? "xterm", env, key: opts.key ?? "",
    });
    return link.handleFor(id, proxy);
  };
}
