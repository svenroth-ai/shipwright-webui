/*
 * pty-host/host-launcher.ts — find a running host or start one, then hand the
 * server a `PtySpawnFn` that talks to it.
 *
 * Fallback contract: any failure here THROWS and the caller (index.ts) falls
 * back to the in-process node-pty spawn function, exactly as before this
 * feature existed. A missing host must never cost the user their terminal.
 */
import { spawn as spawnChild } from "node:child_process";
import net from "node:net";
import { sep as nodePathSep } from "node:path";
import lockfile from "proper-lockfile";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import {
  ensureEndpointDir, ensurePrivateRoot, hostEndpoint, hostPaths, hostVersionOf, installRuntime, readOrCreateToken,
} from "./host-runtime.js";
import { HostLink, createHostSpawnFn } from "./host-client.js";
import { adoptAll } from "./host-adopt.js";
import type { HostInspection } from "./stranded-guard.js";
import { randomBytes } from "node:crypto";
import {
  HOST_PROTOCOL_VERSION, SUPPORTED_PROTOCOLS, LineSplitter, clientMac, encodeFrame, hostProof, macEqual, tryParse, type HostFrame,
} from "./protocol.js";
import type { PtyHandleApi, PtySpawnFn } from "../terminal/pty-manager.js";
import type { SessionInfo } from "./protocol.js";

export interface HostLauncherOptions {
  dataDir: string;
  /** Compiled `dist/` directory of the server (the host files are copied from here). */
  distDir: string;
  /** Sessions outlive this server (needs re-adoption to be useful: experimental). */
  keepSessions?: boolean;
  /** Idle window before an empty host exits. */
  idleMs?: number;
  /** How long to wait for a freshly started host. */
  startTimeoutMs?: number;
  log?: (msg: string) => void;
}

export interface HostHandle {
  spawn: PtySpawnFn;
  /** True once the link to the host failed for good. */
  isDead(): boolean;
  /** Drop the link WITHOUT touching the sessions: they stay alive in the host. */
  detach(): void;
  /** Take over every detached session the host holds that carries a key (a previous server's ptys). */
  adoptDetached(): Promise<Array<{ info: SessionInfo; pty: PtyHandleApi }>>;
  /** The host's sessions; null when it did not answer. */
  listSessions(): Promise<SessionInfo[] | null>;
  /** Take one session over (re-attach), whether or not the host reports it as owned. */
  adoptOne(info: SessionInfo): Promise<PtyHandleApi | "refused" | "timeout">;
}

type Probe = { ok: true } | { ok: false; reason: string; /** refused at `hello`, before any challenge: the host may speak another protocol */ helloRefused?: boolean };

/** One short-lived hello round trip, speaking `protocol`. */
export function probeHost(endpoint: string, token: string, timeoutMs = 1500, protocol: number = HOST_PROTOCOL_VERSION): Promise<Probe> {
  return new Promise((resolve) => {
    const socket = net.createConnection(endpoint);
    const splitter = new LineSplitter();
    let settled = false;
    const done = (r: Probe): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, reason: "timeout" }), timeoutMs);
    socket.setEncoding("utf8");
    const nonce = randomBytes(16).toString("hex");
    let proven = false;
    let challenged = false;
    socket.on("connect", () => socket.write(encodeFrame({ t: "hello", protocol, nonce })));
    socket.on("error", (e) => done({ ok: false, reason: (e as NodeJS.ErrnoException).code ?? "error" }));
    socket.on("close", () => done({ ok: false, reason: "closed" }));
    socket.on("data", (chunk: string) => {
      for (const line of splitter.push(chunk)) {
        const f = tryParse(line) as HostFrame | undefined;
        if (f?.t === "challenge") {
          challenged = true;
          if (!macEqual(f.proof, hostProof(token, nonce))) done({ ok: false, reason: "no_proof" });
          else { proven = true; socket.write(encodeFrame({ t: "auth", mac: clientMac(token, nonce, f.nonce) })); }
        } else if (f?.t === "ready") done(proven ? { ok: true } : { ok: false, reason: "no_proof" });
        else if (f?.t === "error") done({ ok: false, reason: f.code, ...(!challenged ? { helloRefused: true } : {}) });
      }
    });
  });
}

/**
 * Find the protocol a running host serves: the newest one in SUPPORTED_PROTOCOLS it accepts. Only a refusal
 * at `hello` (before any challenge) moves on to the next version; a failure after the challenge (wrong
 * token, no proof) is final, so a bad token never cycles through the versions.
 */
export async function negotiateHost(endpoint: string, token: string, timeoutMs = 1500): Promise<Probe & { protocol?: number }> {
  let last: Probe = { ok: false, reason: "no_protocol" };
  for (const protocol of SUPPORTED_PROTOCOLS) {
    last = await probeHost(endpoint, token, timeoutMs, protocol);
    if (last.ok) return { ...last, protocol };
    if (!(last.helloRefused === true && (last.reason === "auth_failed" || last.reason === "protocol_mismatch"))) return last;
  }
  return last;
}

/** Is the process named in host.json alive? (secondary signal only: pids get reused) */
export function hostPidAlive(infoFile: string): boolean {
  try {
    const pid = (JSON.parse(readFileSync(infoFile, "utf8")) as { pid?: unknown }).pid;
    if (typeof pid !== "number") return false;
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"; // alive but not ours
  }
}

/**
 * Look at the host of a data dir without keeping a session: gone (the endpoint is authoritative: no pipe or a
 * refused connection), alive with an authenticated list, or unresolved. Never starts a host, never creates a token.
 */
export async function inspectHost(dataDir: string): Promise<HostInspection> {
  const paths = hostPaths(dataDir);
  if (!existsSync(paths.tokenFile)) return { status: "gone" };
  const token = readOrCreateToken(paths.tokenFile);
  const endpoint = hostEndpoint(dataDir, token);
  const r = await negotiateHost(endpoint, token);
  if (!r.ok) return r.reason === "ENOENT" || r.reason === "ECONNREFUSED" ? { status: "gone" } : { status: "unresolved" };
  const link = new HostLink(() => net.createConnection(endpoint), token, () => {}, () => {}, 3000, false, () => {}, r.protocol);
  link.open();
  const sessions = await link.requestList();
  link.close();
  return sessions === null ? { status: "unresolved" } : { status: "alive", sessions };
}

function startHost(opts: HostLauncherOptions, endpoint: string, entry: string, version: string, token: string): Promise<void> {
  const paths = hostPaths(opts.dataDir);
  return new Promise((resolve, reject) => {
    // The intermediate re-spawns the host detached and exits at once, which orphans the
    // host: a process-tree kill of the server (dev restart, `taskkill /T`) cannot reach it.
    const child = spawnChild(process.execPath, [entry, "--launch"], {
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        SHIPWRIGHT_PTY_HOST_ENDPOINT: endpoint,
        SHIPWRIGHT_PTY_HOST_TOKEN: token,
        SHIPWRIGHT_PTY_HOST_VERSION: version,
        SHIPWRIGHT_PTY_HOST_INFO_FILE: paths.infoFile,
        SHIPWRIGHT_PTY_HOST_IDLE_MS: String(opts.idleMs ?? 600_000),
      },
    });
    child.once("error", reject);
    child.once("exit", () => resolve());
  });
}

export async function connectOrStartHost(opts: HostLauncherOptions): Promise<HostHandle> {
  const log = opts.log ?? (() => {});
  const paths = hostPaths(opts.dataDir);
  if (!ensurePrivateRoot(paths.root).restricted) {
    // The token file and the executable runtime copy live here: without a private directory another local
    // account could read the token or replace the runtime. Not worth the risk: use in-process ptys.
    throw new Error("could not restrict the host directory to the current user");
  }
  const expectedVersion = hostVersionOf(opts.distDir); // resolved here, inside the awaited start (a missing build falls back)
  const token = readOrCreateToken(paths.tokenFile);
  const endpoint = hostEndpoint(opts.dataDir, token);
  ensureEndpointDir(endpoint);

  let probe: Probe & { protocol?: number } = await negotiateHost(endpoint, token);
  if (!probe.ok && (probe.reason === "auth_failed" || probe.reason === "protocol_mismatch" || probe.reason === "closed" || probe.reason === "no_proof")) {
    // A host answers, but it is not ours to use (other protocol or token): starting a second
    // one on the same endpoint cannot work. The caller falls back to in-process ptys.
    throw new Error(`pty host present but unusable (${probe.reason})`);
  }
  if (!probe.ok) {
    // Two servers (dev + production, or a quick restart) must not both start a host: serialize
    // the start per data directory and probe again once the lock is ours.
    mkdirSync(paths.root, { recursive: true });
    const release = await lockfile.lock(paths.root, {
      lockfilePath: `${paths.root}${nodePathSep}start.lock`, stale: 30_000, realpath: false,
      // The default handler throws from a timer (= crash during boot); the probe below still decides.
      onCompromised: (err) => log(`[pty-host] start lock compromised: ${err.message}`),
      retries: { retries: 40, minTimeout: 100, maxTimeout: 250 },
    });
    try {
      probe = await negotiateHost(endpoint, token);
      if (!probe.ok) {
        const { entry, version } = installRuntime(paths.root, opts.distDir);
        log(`[pty-host] starting host ${version}`);
        await startHost(opts, endpoint, entry, version, token);
        const deadline = Date.now() + (opts.startTimeoutMs ?? 8000);
        do {
          await new Promise((r) => setTimeout(r, 150));
          probe = await negotiateHost(endpoint, token);
        } while (!probe.ok && Date.now() < deadline);
      }
    } finally {
      await release();
    }
    if (!probe.ok) throw new Error(`pty host did not come up (${probe.reason})`);
  }

  let markReady!: () => void;
  let failStart!: (e: Error) => void;
  const readyOnce = new Promise<void>((res, rej) => { markReady = res; failStart = rej; });
  readyOnce.catch(() => {}); // a rejection nobody awaits (link lost after start) must not be unhandled
  let started = false;
  const link = new HostLink(
    () => net.createConnection(endpoint),
    token,
    (reason) => {
      log(`[pty-host] ${reason}`);
      if (!started) failStart(new Error(reason));
    },
    (inHost, hostVersion) => {
      started = true;
      markReady();
      if (inHost > 0) log(`[pty-host] ${inHost} session(s) are alive in the host; detached ones are re-adopted`);
      // A running host is reused across server restarts, so a fix to the host files only arrives once it idles out.
      if (hostVersion !== expectedVersion) {
        log(`[pty-host] running host ${hostVersion} differs from this build (${expectedVersion}); it is reused until it exits (idle ${Math.round((Number(process.env.SHIPWRIGHT_PTY_HOST_IDLE_MS) || 600_000) / 1000)} s without sessions)`);
      }
    },
    undefined,
    opts.keepSessions === true,
    undefined,
    probe.protocol ?? HOST_PROTOCOL_VERSION,
  );
  link.open();
  // Do not hand out a link that has not authenticated: the probe used its own socket, so the host may have
  // vanished since. A failed handshake here must reach selectPtySpawn's catch (= in-process fallback).
  await readyOnce;
  return {
    spawn: createHostSpawnFn(link),
    isDead: () => link.isDead,
    detach: () => link.close(),
    adoptDetached: () => adoptAll(link, 1000, log),
    listSessions: () => link.requestList(),
    adoptOne: (info) => link.adopt(info, info.cols, info.rows),
  };
}
