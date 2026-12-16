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
import { mkdirSync } from "node:fs";
import {
  ensureEndpointDir, ensurePrivateRoot, hostPaths, installRuntime, readOrCreateToken,
} from "./host-runtime.js";
import { HostLink, createHostSpawnFn } from "./host-client.js";
import {
  HOST_PROTOCOL_VERSION, LineSplitter, encodeFrame, tryParse, type HostFrame,
} from "./protocol.js";
import type { PtySpawnFn } from "../terminal/pty-manager.js";

export interface HostLauncherOptions {
  dataDir: string;
  /** Compiled `dist/` directory of the server (the host files are copied from here). */
  distDir: string;
  /** Idle window before an empty host exits. */
  idleMs?: number;
  /** How long to wait for a freshly started host. */
  startTimeoutMs?: number;
  log?: (msg: string) => void;
}

export interface HostHandle {
  spawn: PtySpawnFn;
  /** Drop the link WITHOUT touching the sessions: they stay alive in the host. */
  detach(): void;
}

type Probe = { ok: true } | { ok: false; reason: string };

/** One short-lived hello round trip. */
export function probeHost(endpoint: string, token: string, timeoutMs = 1500): Promise<Probe> {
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
    socket.on("connect", () => socket.write(encodeFrame({ t: "hello", token, protocol: HOST_PROTOCOL_VERSION })));
    socket.on("error", (e) => done({ ok: false, reason: (e as NodeJS.ErrnoException).code ?? "error" }));
    socket.on("close", () => done({ ok: false, reason: "closed" }));
    socket.on("data", (chunk: string) => {
      for (const line of splitter.push(chunk)) {
        const f = tryParse(line) as HostFrame | undefined;
        if (f?.t === "ready") done({ ok: true });
        else if (f?.t === "error") done({ ok: false, reason: f.code });
      }
    });
  });
}

function startHost(opts: HostLauncherOptions, entry: string, version: string, token: string): Promise<void> {
  const paths = hostPaths(opts.dataDir);
  return new Promise((resolve, reject) => {
    // The intermediate re-spawns the host detached and exits at once, which orphans the
    // host: a process-tree kill of the server (dev restart, `taskkill /T`) cannot reach it.
    const child = spawnChild(process.execPath, [entry, "--launch"], {
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        SHIPWRIGHT_PTY_HOST_ENDPOINT: paths.endpoint,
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

export interface PtySpawnChoice {
  spawn: PtySpawnFn;
  hosted: boolean;
  /** Shutdown path: host-backed ptys are detached and keep running; in-process ptys are killed. */
  endSessions(killInProcess: () => void): void;
}

/** Host-backed spawn when enabled and reachable, otherwise the in-process one (never throws). */
export async function selectPtySpawn(o: HostLauncherOptions & {
  enabled: boolean;
  inProcess: () => Promise<PtySpawnFn>;
}): Promise<PtySpawnChoice> {
  if (o.enabled) {
    try {
      const host = await connectOrStartHost(o);
      return { spawn: host.spawn, hosted: true, endSessions: () => host.detach() };
    } catch (err) {
      (o.log ?? console.warn)(`[pty-host] unavailable, using in-process ptys: ${(err as Error).message}`);
    }
  }
  return { spawn: await o.inProcess(), hosted: false, endSessions: (kill) => kill() };
}

export async function connectOrStartHost(opts: HostLauncherOptions): Promise<HostHandle> {
  const log = opts.log ?? (() => {});
  const paths = hostPaths(opts.dataDir);
  ensureEndpointDir(paths.endpoint);
  if (!ensurePrivateRoot(paths.root).restricted) {
    log("[pty-host] could not restrict the host directory to the current user; the token file is the only guard");
  }
  const token = readOrCreateToken(paths.tokenFile);

  let probe = await probeHost(paths.endpoint, token);
  if (!probe.ok && (probe.reason === "auth_failed" || probe.reason === "closed")) {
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
      retries: { retries: 40, minTimeout: 100, maxTimeout: 250 },
    });
    try {
      probe = await probeHost(paths.endpoint, token);
      if (!probe.ok) {
        const { entry, version } = installRuntime(paths.root, opts.distDir);
        log(`[pty-host] starting host ${version}`);
        await startHost(opts, entry, version, token);
        const deadline = Date.now() + (opts.startTimeoutMs ?? 8000);
        do {
          await new Promise((r) => setTimeout(r, 150));
          probe = await probeHost(paths.endpoint, token);
        } while (!probe.ok && Date.now() < deadline);
      }
    } finally {
      await release();
    }
    if (!probe.ok) throw new Error(`pty host did not come up (${probe.reason})`);
  }

  const link = new HostLink(
    () => net.createConnection(paths.endpoint),
    token,
    (reason) => log(`[pty-host] ${reason}`),
    (inHost) => {
      // Iteration 1 cannot re-attach: say so loudly instead of letting the operator guess.
      if (inHost > 0) {
        log(`[pty-host] WARNING: ${inHost} session(s) from an earlier server run are still alive in the host and are NOT re-attached yet; re-opening their tasks starts a second session`);
      }
    },
  );
  link.open();
  return { spawn: createHostSpawnFn(link), detach: () => link.close() };
}
