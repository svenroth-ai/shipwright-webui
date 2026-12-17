/*
 * pty-host/host-runtime.ts — where the host lives on disk.
 *
 * The host runs from its OWN copy under `<dataDir>/pty-host/runtime/<version>/`
 * (host JS + the native node-pty package). On Windows a loaded native module
 * stays locked while the process runs; running from the server install folder
 * would make every server update fail on that lock.
 *
 * `<version>` is a hash of the copied host files, so a changed host is a new
 * directory and a running old host keeps its own, untouched files.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

export interface HostPaths {
  root: string;
  infoFile: string;
  tokenFile: string;
}

/** Files copied next to the host, relative to the compiled `dist/` directory. */
export const HOST_FILES = [
  "pty-host/protocol.js",
  "pty-host/host-core.js",
  "pty-host/host-main.js",
  "terminal/shell-kind.js",
] as const;

export function hostPaths(dataDir: string): HostPaths {
  const root = path.join(dataDir, "pty-host");
  return { root, infoFile: path.join(root, "host.json"), tokenFile: path.join(root, "host.token") };
}

/**
 * The endpoint name is derived from the SECRET token, so another local account cannot guess it and
 * squat it before the host does. Windows: a named pipe. POSIX: a socket in a 0700 directory under tmp
 * (a socket path is capped at ~104 bytes on macOS, so it cannot sit in a long data dir).
 */
export function hostEndpoint(dataDir: string, token: string): string {
  const tag = createHash("sha256").update(`${path.resolve(dataDir)}\n${token}`).digest("hex").slice(0, 24);
  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  return process.platform === "win32"
    ? `\\\\.\\pipe\\shipwright-pty-host-${tag}`
    : path.join(os.tmpdir(), `swpty-${uid}`, `${tag.slice(0, 16)}.sock`);
}

/** Endpoint of the host of `dataDir` as seen from disk (creates the token when missing). */
export function hostEndpointOnDisk(dataDir: string): string {
  return hostEndpoint(dataDir, readOrCreateToken(hostPaths(dataDir).tokenFile));
}

/** Create the private directory of a POSIX socket; refuse one that is not ours or not 0700. */
export function ensureEndpointDir(endpoint: string): void {
  if (process.platform === "win32") return;
  const dir = path.dirname(endpoint);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir); // not stat: a planted symlink must not pass the owner check
  if (!st.isDirectory()) throw new Error("pty host socket directory is not a plain directory");
  const uid = typeof process.getuid === "function" ? process.getuid() : st.uid;
  if (st.uid !== uid) throw new Error("pty host socket directory is owned by another user");
  chmodSync(dir, 0o700);
}

/**
 * Create the host's private directory and, on Windows, cut it down to the current user
 * (POSIX mode bits mean nothing there). Best effort: a failure is reported to the caller
 * as a thrown error only when the directory cannot be created at all; an ACL that cannot be
 * tightened is logged by the caller via the returned flag.
 */
export function ensurePrivateRoot(root: string): { restricted: boolean } {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") {
    chmodSync(root, 0o700);
    return { restricted: true };
  }
  try {
    // Grant by SID: DOMAIN\\USER from the environment is fragile on Azure AD / Microsoft accounts.
    // Absolute system paths: a bare `whoami` / `icacls` can resolve to a GNU or user-installed lookalike on PATH.
    const sys32 = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    const csv = execFileSync(path.join(sys32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
    const sid = /"(S-1-[0-9-]+)"/.exec(csv)?.[1];
    if (!sid) return { restricted: false };
    execFileSync(path.join(sys32, "icacls.exe"), [root, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`], { stdio: "ignore", windowsHide: true });
    return { restricted: true };
  } catch {
    return { restricted: false };
  }
}

/** The shared secret. Created once (0600) and reused, so a surviving host stays reachable. */
export function readOrCreateToken(tokenFile: string): string {
  try {
    const t = readFileSync(tokenFile, "utf8").trim();
    if (t.length >= 32) return t;
  } catch {
    /* create below */
  }
  mkdirSync(path.dirname(tokenFile), { recursive: true });
  const token = randomBytes(32).toString("hex");
  try {
    // 'wx': two servers booting at once must not overwrite each other's token.
    writeFileSync(tokenFile, token, { mode: 0o600, flag: "wx" });
    return token;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    for (let i = 0; i < 20; i++) {
      const t = readFileSync(tokenFile, "utf8").trim();
      if (t.length >= 32) return t;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); // the winner is still writing
    }
    // Still short after the wait: a crash between create and write left a stub. Once it is clearly
    // not a racing writer (older than a few seconds) replace it atomically instead of disabling hosted mode.
    if (Date.now() - statSync(tokenFile).mtimeMs > 5000) {
      const tmp = `${tokenFile}.tmp-${process.pid}`;
      writeFileSync(tmp, token, { mode: 0o600 });
      renameSync(tmp, tokenFile);
      return token;
    }
    throw new Error(`pty host token file ${tokenFile} is incomplete; delete it to recreate`);
  }
}

export function hostVersionOf(distDir: string): string {
  const h = createHash("sha256");
  // The native module is built per node ABI: a different node must not reuse an old runtime copy.
  h.update(`${process.versions.modules}:${process.platform}:${process.arch}:${nativePackageVersion()}`);
  for (const f of HOST_FILES) h.update(readFileSync(path.join(distDir, f)));
  return h.digest("hex").slice(0, 12);
}

/** Version of the node-pty package the runtime copy is made from (an upgrade must not reuse an old copy). */
function nativePackageVersion(): string {
  try {
    const dir = path.dirname(createRequire(import.meta.url).resolve("@lydell/node-pty/package.json"));
    return String((JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { version?: string }).version);
  } catch {
    return "unknown";
  }
}

/** Directory of the native package and of its platform sibling, as found by this server. */
function nativePackageDirs(): string[] {
  const req = createRequire(import.meta.url);
  const main = path.dirname(req.resolve("@lydell/node-pty/package.json"));
  const scope = path.dirname(main);
  const platform = path.join(scope, `node-pty-${process.platform}-${process.arch}`);
  return existsSync(platform) ? [main, platform] : [main];
}

/**
 * Copy the host into its runtime directory (idempotent: a finished copy carries a
 * `.complete` marker). Returns the entry script. Throws when the compiled host is
 * missing, e.g. under `tsx watch`: the caller then falls back to in-process ptys.
 */
export function installRuntime(root: string, distDir: string): { entry: string; version: string } {
  for (const f of HOST_FILES) {
    if (!existsSync(path.join(distDir, f))) throw new Error(`pty host not built: ${f} missing in ${distDir}`);
  }
  const version = hostVersionOf(distDir);
  const dir = path.join(root, "runtime", version);
  const entry = path.join(dir, "pty-host", "host-main.js");
  if (existsSync(path.join(dir, ".complete"))) {
    pruneOldRuntimes(root, version);
    return { entry, version };
  }

  const tmp = `${dir}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  for (const f of HOST_FILES) {
    mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    cpSync(path.join(distDir, f), path.join(tmp, f));
  }
  writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module", private: true }));
  for (const src of nativePackageDirs()) {
    cpSync(src, path.join(tmp, "node_modules", "@lydell", path.basename(src)), { recursive: true });
  }
  // macOS/Linux: some node-pty tarballs ship `spawn-helper` without the execute bit
  // (posix_spawnp failed). Make sure the copy can run.
  if (process.platform !== "win32") {
    const helper = path.join(tmp, "node_modules", "@lydell", `node-pty-${process.platform}-${process.arch}`, "spawn-helper");
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
  writeFileSync(path.join(tmp, ".complete"), version);
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  pruneOldRuntimes(root, version);
  return { entry, version };
}

/** The pid host.json names, or undefined when the file is missing or unreadable. */
export function hostPidOf(infoFile: string): number | undefined {
  try {
    const pid = (JSON.parse(readFileSync(infoFile, "utf8")) as { pid?: unknown }).pid;
    return typeof pid === "number" ? pid : undefined;
  } catch {
    return undefined;
  }
}

/** Is the process named in host.json alive? (a secondary signal only: pids get reused) */
export function hostPidAlive(infoFile: string): boolean {
  const pid = hostPidOf(infoFile);
  if (pid === undefined) return existsSync(infoFile); // a file we cannot read (lock, damage) counts as running, as in pruning
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"; // alive but not ours
  }
}

/** Runtime copies of earlier builds are left behind by every update; remove those untouched for a day. */
export const RUNTIME_KEEP_MS = 24 * 3600 * 1000;

/**
 * Best-effort: a copy a still-running old host holds open (Windows locks the native library) simply
 * fails to delete and is tried again at the next start. The current version is never touched.
 */
export function pruneOldRuntimes(root: string, currentVersion: string, now: number = Date.now()): string[] {
  const base = path.join(root, "runtime");
  const removed: string[] = [];
  const info = path.join(root, "host.json");
  // A host is (or may be) running from one of them. A host that crashed leaves host.json behind: its dead pid no longer blocks pruning.
  if (existsSync(info) && (hostPidOf(info) === undefined || hostPidAlive(info))) return removed; // unreadable: assume it runs
  let names: string[];
  try { names = readdirSync(base); } catch { return removed; }
  for (const name of names) {
    if (name === currentVersion) continue;
    const full = path.join(base, name);
    try {
      if (now - statSync(full).mtimeMs < RUNTIME_KEEP_MS) continue;
      rmSync(full, { recursive: true, force: true });
      removed.push(name);
    } catch { /* locked or already gone: next start retries */ }
  }
  return removed;
}
