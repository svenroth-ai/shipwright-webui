/*
 * pty-host/host-main.ts — process entry of the PTY host.
 *
 * Two modes:
 *   node host-main.js --launch   intermediate: re-spawns this file detached,
 *                                 then exits at once. The real host is thereby
 *                                 an orphan, so a process-tree kill of the
 *                                 server (dev restart script, taskkill /T)
 *                                 cannot reach it.
 *   node host-main.js            the host itself.
 *
 * Configuration comes from the environment (set by host-runtime.ts):
 *   SHIPWRIGHT_PTY_HOST_ENDPOINT, _TOKEN, _VERSION, _IDLE_MS, _INFO_FILE
 *
 * Runtime copy: lives in `<runtime>/pty-host/`, next to its own
 * `node_modules/@lydell/node-pty`, so the server install folder holds no lock.
 */
import { spawn as spawnChild } from "node:child_process";
import { chmodSync, closeSync, existsSync, fstatSync, ftruncateSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { createConnection as connectSocket, createServer, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { PtyHostCore, type HostConn, type HostPty, type HostSpawnImpl } from "./host-core.js";
import { HOST_PROTOCOL_VERSION, LineSplitter, encodeFrame, tryParse, type HostFrame } from "./protocol.js";

/** A connection that has not said hello by then is dropped; before hello it may send little. */
const PRE_AUTH_DEADLINE_MS = 5000;
const PRE_AUTH_MAX_BYTES = 4096;
const HOST_LOG_MAX_BYTES = 256 * 1024;

/**
 * A client that stops reading is throttled (its ptys pause until the socket drains). Only a client
 * that is hopelessly stuck is cut off at the hard limit, which ends its sessions under the default
 * policy, so it is far above the point where flow control normally resolves things.
 */
const MAX_WRITE_BACKLOG_BYTES = 64 * 1024 * 1024;

/** A positive integer from the environment, else the default (NaN would fire a timer after ~1 ms). */
function posInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing ${name}`);
  return v;
}

function launchDetached(): void {
  const child = spawnChild(process.execPath, [fileURLToPath(import.meta.url)], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: process.env,
  });
  child.unref();
}

async function runHost(): Promise<void> {
  const endpoint = env("SHIPWRIGHT_PTY_HOST_ENDPOINT");
  const infoFile = env("SHIPWRIGHT_PTY_HOST_INFO_FILE");
  // The host must never die of a stray exception (that would end every session), but it must
  // leave a trace: size-capped host.log next to the info file. Registered before anything else.
  const logFile = path.join(path.dirname(infoFile), "host.log");
  const trace = (kind: string, err: unknown): void => {
    try {
      // One open descriptor for size check, reset and write: no check-then-act window on the path.
      const fd = openSync(logFile, "a", 0o600);
      try {
        if (fstatSync(fd).size > HOST_LOG_MAX_BYTES) ftruncateSync(fd, 0);
        writeSync(fd, `${new Date().toISOString()} ${kind} ${String((err as Error)?.stack ?? err)}\n`);
      } finally { closeSync(fd); }
    } catch { /* logging must not throw */ }
  };
  process.on("uncaughtException", (e) => trace("uncaughtException", e));
  process.on("unhandledRejection", (e) => trace("unhandledRejection", e));
  const nodePty = await import("@lydell/node-pty");
  const spawnImpl: HostSpawnImpl = (program, args, opts) =>
    nodePty.spawn(program, args, {
      cwd: opts.cwd, cols: opts.cols, rows: opts.rows, env: opts.env, name: opts.name,
    }) as unknown as HostPty;

  const server = createServer();
  const removeInfo = (): void => {
    try {
      const cur = JSON.parse(readFileSync(infoFile, "utf8")) as { pid?: number };
      if (cur.pid === process.pid) unlinkSync(infoFile);
    } catch {
      /* already gone */
    }
  };
  const core = new PtyHostCore({
    spawn: spawnImpl,
    token: env("SHIPWRIGHT_PTY_HOST_TOKEN"),
    hostVersion: env("SHIPWRIGHT_PTY_HOST_VERSION"),
    idleMs: posInt("SHIPWRIGHT_PTY_HOST_IDLE_MS", 600_000),
    orphanTtlMs: posInt("SHIPWRIGHT_PTY_HOST_ORPHAN_TTL_MS", 6 * 60 * 60_000),
    onIdle: () => {
      removeInfo();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    },
  });

  server.on("connection", (socket: Socket) => {
    socket.setEncoding("utf8");
    let throttled = false;
    const conn: HostConn = {
      send: (frame: HostFrame) => {
        if (socket.destroyed) return;
        if (socket.writableLength > MAX_WRITE_BACKLOG_BYTES) {
          trace("backpressure-cut", `client not reading, ${socket.writableLength} bytes queued`);
          return void socket.destroy();
        }
        // write() false = the socket is full: stop reading the ptys of this client until it drains.
        if (!socket.write(encodeFrame(frame)) && !throttled) {
          throttled = true;
          core.throttle(conn, true);
        }
      },
      close: () => socket.end(),
    };
    socket.on("drain", () => {
      if (!throttled) return;
      throttled = false;
      core.throttle(conn, false);
    });
    core.connect(conn);
    const preAuth = setTimeout(() => { if (!core.isAuthed(conn)) socket.destroy(); }, PRE_AUTH_DEADLINE_MS);
    preAuth.unref?.();
    const splitter = new LineSplitter();
    let preAuthBytes = 0;
    socket.on("data", (chunk: string) => {
      if (!core.isAuthed(conn)) {
        preAuthBytes += chunk.length; // cumulative: many small chunks without a newline are cut too
        if (preAuthBytes > PRE_AUTH_MAX_BYTES) return void socket.destroy();
      }
      for (const line of splitter.push(chunk)) core.handle(conn, tryParse(line));
      if (splitter.overflow) socket.destroy();
    });
    const gone = (): void => { clearTimeout(preAuth); core.disconnect(conn); };
    socket.on("close", gone);
    socket.on("error", () => socket.destroy());
  });

  // A socket file left by a crashed host would make listen() fail with EADDRINUSE. But a
  // concurrent launch may already have a LIVE host there: only remove the file when nobody
  // answers on it (ECONNREFUSED), and step aside when somebody does.
  if (process.platform !== "win32" && existsSync(endpoint)) {
    const live = await new Promise<boolean>((resolve) => {
      const probe = connectSocket(endpoint);
      probe.once("connect", () => { probe.destroy(); resolve(true); });
      probe.once("error", () => resolve(false));
    });
    if (live) process.exit(0);
    unlinkSync(endpoint);
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(endpoint, resolve);
  });
  if (process.platform !== "win32" && existsSync(endpoint)) chmodSync(endpoint, 0o600);
  writeFileSync(
    infoFile,
    JSON.stringify({
      pid: process.pid,
      endpoint,
      protocol: HOST_PROTOCOL_VERSION,
      hostVersion: env("SHIPWRIGHT_PTY_HOST_VERSION"),
      startedAt: new Date().toISOString(),
    }),
    { mode: 0o600 },
  );
}

if (process.argv.includes("--launch")) launchDetached();
else runHost().catch(() => process.exit(1));
