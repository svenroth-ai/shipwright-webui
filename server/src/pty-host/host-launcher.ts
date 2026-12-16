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
  ensureEndpointDir, ensurePrivateRoot, hostEndpoint, hostPaths, hostVersionOf, installRuntime, readOrCreateToken,
} from "./host-runtime.js";
import { HOST_SPAWN_FAILED_EXIT, HostLink, createHostSpawnFn } from "./host-client.js";
import { randomBytes } from "node:crypto";
import {
  HOST_PROTOCOL_VERSION, LineSplitter, clientMac, encodeFrame, hostProof, macEqual, tryParse, type HostFrame,
} from "./protocol.js";
import type { PtyHandleApi, PtyManager, PtySpawnFn } from "../terminal/pty-manager.js";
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
    const nonce = randomBytes(16).toString("hex");
    let proven = false;
    socket.on("connect", () => socket.write(encodeFrame({ t: "hello", protocol: HOST_PROTOCOL_VERSION, nonce })));
    socket.on("error", (e) => done({ ok: false, reason: (e as NodeJS.ErrnoException).code ?? "error" }));
    socket.on("close", () => done({ ok: false, reason: "closed" }));
    socket.on("data", (chunk: string) => {
      for (const line of splitter.push(chunk)) {
        const f = tryParse(line) as HostFrame | undefined;
        if (f?.t === "challenge") {
          if (!macEqual(f.proof, hostProof(token, nonce))) done({ ok: false, reason: "no_proof" });
          else { proven = true; socket.write(encodeFrame({ t: "auth", mac: clientMac(token, nonce, f.nonce) })); }
        } else if (f?.t === "ready") done(proven ? { ok: true } : { ok: false, reason: "no_proof" });
        else if (f?.t === "error") done({ ok: false, reason: f.code });
      }
    });
  });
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

export interface PtySpawnChoice {
  spawn: PtySpawnFn;
  hosted: boolean;
  /**
   * Shutdown path. A live host link is detached (the host decides what happens to its sessions,
   * see `keepSessions`); in-process ptys, whether chosen at boot or used after the host was lost,
   * are killed through `killInProcess`.
   */
  endSessions(killInProcess: () => void): void;
  /** Re-adopt the ptys a previous server left in the host; resolves to the task ids brought back. */
  adoptSessions(manager: Pick<PtyManager, "adopt">, isKnownTask?: (key: string) => boolean): Promise<string[]>;
}

/**
 * Host-backed spawn when enabled and reachable, otherwise the in-process one (never throws).
 * The choice is also re-made PER SPAWN: when the host link dies after boot, new terminals start
 * inside the server instead of failing ("a missing host must never cost the user their terminal").
 */
export async function selectPtySpawn(o: HostLauncherOptions & {
  enabled: boolean;
  inProcess: () => Promise<PtySpawnFn>;
  /** Test seam. */
  connectHost?: (opts: HostLauncherOptions) => Promise<HostHandle>;
}): Promise<PtySpawnChoice> {
  const log = o.log ?? ((m: string) => console.warn(m));
  const inProcess = await o.inProcess();
  if (o.enabled) {
    try {
      const host = await (o.connectHost ?? connectOrStartHost)({ ...o, log });
      let fellBack = false;
      // Task keys whose pty lives in the host (kept sessions): once the link is gone they may still run there.
      const hostedKeys = new Map<string, PtyHandleApi>(); // key -> the CURRENT pty of that task
      const exited = new WeakSet<PtyHandleApi>();
      const track = (key: string | undefined, pty: PtyHandleApi): void => {
        if (o.keepSessions !== true || !key) return;
        const prev = hostedKeys.get(key);
        hostedKeys.set(key, pty);
        pty.onExit((e) => {
          exited.add(pty);
          if (hostedKeys.get(key) !== pty) return; // only the current pty of a task may touch its key (kill, respawn, old one exits late)
          const linkLost = e.exitCode === HOST_SPAWN_FAILED_EXIT && host.isDead(); // -1 on a live link = the host refused this spawn
          if (linkLost) return; // it may live on in the host
          // A refused spawn (for example key_busy) leaves the earlier pty of the task in force.
          if (e.exitCode === HOST_SPAWN_FAILED_EXIT && prev !== undefined && !exited.has(prev)) hostedKeys.set(key, prev);
          else hostedKeys.delete(key);
        }); // -1 with a dead link = lost, it may live on; -1 on a live link = refused spawn
      };
      const spawn: PtySpawnFn = (shell, args, opts) => {
        if (host.isDead() && opts.key && hostedKeys.has(opts.key)) {
          // A detached session of this task may still run in the host: a second Claude beside it is worse than a refusal.
          throw new Error("the terminal of this task may still be running in the pty host; restart the server to pick it up again");
        }
        if (host.isDead()) {
          if (!fellBack) log("[pty-host] host link is gone: new terminals start inside the server");
          fellBack = true;
          return inProcess(shell, args, opts);
        }
        try {
          const pty = host.spawn(shell, args, opts);
          track(opts.key, pty);
          return pty;
        } catch (err) {
          // The link died between the isDead() check and the call: still do not cost the user the terminal.
          if (!fellBack) log(`[pty-host] host spawn failed (${(err as Error).message}): new terminals start inside the server`);
          fellBack = true;
          return inProcess(shell, args, opts);
        }
      };
      let ended = false;
      return {
        spawn,
        hosted: true,
        endSessions: (kill) => {
          if (ended) return; // shutdown() and the process 'exit' handler both call this; the second call must not undo "detach"
          ended = true;
          // Same teardown as in-process (closing marker, finalize, scrollback; HostLink.close() then delivers the
          // proxy exits so PtyManager's onExit side effects run too) unless sessions are kept.
          if (o.keepSessions !== true || fellBack || host.isDead()) kill();
          host.detach();
        },
        adoptSessions: async (manager, isKnownTask) => {
          if (o.keepSessions !== true) return []; // adoption belongs to keep mode (a non-keeping server would just kill them at shutdown)
          const adopted: string[] = [];
          for (const { info, pty } of await host.adoptDetached()) {
            // A task that already has a pty (or a program that is no longer allowed) must not get a second one.
            // A key no task owns (deleted meanwhile) gets no table entry either.
            if ((isKnownTask?.(info.key) ?? true) && manager.adopt(info.key, pty, info) !== null) { adopted.push(info.key); track(info.key, pty); }
            else pty.kill();
          }
          if (adopted.length > 0) log(`[pty-host] re-adopted ${adopted.length} session(s) from the previous server`);
          return adopted;
        },
      };
    } catch (err) {
      log(`[pty-host] unavailable, using in-process ptys: ${(err as Error).message}`);
    }
  }
  return { spawn: inProcess, hosted: false, endSessions: (kill) => kill(), adoptSessions: async () => [] };
}

/**
 * Take over every detached, keyed session. A refused one (it exited meanwhile, or another server took it)
 * only skips that session; a silent host or dead link ends the whole attempt so boot is not delayed N x 5 s.
 * Sessions still owned are asked for once more after a second (a quick restart can list while the old
 * server's socket is still closing).
 */
export async function adoptAll(
  link: Pick<HostLink, "listSessions" | "adopt">,
  retryDelayMs = 1000,
  log: (m: string) => void = () => {},
): Promise<Array<{ info: SessionInfo; pty: PtyHandleApi }>> {
  const out: Array<{ info: SessionInfo; pty: PtyHandleApi }> = [];
  for (let round = 0; round < 2; round++) {
    let stillOwned = false;
    const sessions = await link.listSessions();
    for (const info of sessions) {
      // Not a task's pty / already ours / an assistant's own claude (its exit bookkeeping is bound at spawn time; left to its TTL).
      if (info.key === "" || info.kind === "claude" || out.some((o) => o.info.id === info.id)) continue;
      if (info.owned === true) { stillOwned = true; continue; }
      const got = await link.adopt(info, info.cols, info.rows);
      if (got === "timeout") {
        const rest = sessions.filter((x) => x.key !== "" && x.id !== info.id && !out.some((o) => o.info.id === x.id)).map((x) => x.key);
        log(`[pty-host] the host stopped answering during re-adoption; not adopted: ${[info.key, ...rest].join(", ")}`);
        return out;
      }
      if (got !== "refused") out.push({ info, pty: got });
    }
    if (!stillOwned) break;
    await new Promise((r) => setTimeout(r, retryDelayMs));
  }
  return out;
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

  let probe = await probeHost(endpoint, token);
  if (!probe.ok && (probe.reason === "auth_failed" || probe.reason === "closed" || probe.reason === "no_proof")) {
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
      probe = await probeHost(endpoint, token);
      if (!probe.ok) {
        const { entry, version } = installRuntime(paths.root, opts.distDir);
        log(`[pty-host] starting host ${version}`);
        await startHost(opts, endpoint, entry, version, token);
        const deadline = Date.now() + (opts.startTimeoutMs ?? 8000);
        do {
          await new Promise((r) => setTimeout(r, 150));
          probe = await probeHost(endpoint, token);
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
  };
}
