import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  HOST_FILES, ensureEndpointDir, ensurePrivateRoot, hostEndpoint, hostEndpointOnDisk, hostPaths, hostVersionOf,
  installRuntime, pruneOldRuntimes, readOrCreateToken, RUNTIME_KEEP_MS,
} from "./host-runtime.js";

const dirs: string[] = [];
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "swrt-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** A stand-in for the compiled `dist/`: the four host files with the given marker as content. */
function fakeDist(marker: string): string {
  const dist = tmp();
  for (const f of HOST_FILES) {
    fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
    fs.writeFileSync(path.join(dist, f), `// ${marker} ${f}\n`);
  }
  return dist;
}

// @covers FR-01.28
describe("host-runtime", () => {
  it("derives every path from the data dir", () => {
    const p = hostPaths("/data");
    expect(p.root).toBe(path.join("/data", "pty-host"));
    expect(p.infoFile).toBe(path.join(p.root, "host.json"));
    expect(p.tokenFile).toBe(path.join(p.root, "host.token"));
  });

  it("endpoint depends on the secret token and the data dir, never on the data dir alone", () => {
    const a = hostEndpoint("/data", "t".repeat(40));
    expect(hostEndpoint("/data", "t".repeat(40))).toBe(a);
    expect(hostEndpoint("/data", "u".repeat(40))).not.toBe(a);
    expect(hostEndpoint("/other", "t".repeat(40))).not.toBe(a);
    if (process.platform === "win32") expect(a).toMatch(/^\\\\\.\\pipe\\shipwright-pty-host-[0-9a-f]{24}$/);
    else expect(a).toMatch(/swpty-\d+[\\/][0-9a-f]{16}\.sock$/);
  });

  it("creates the token once, reuses it, and the on-disk endpoint follows it", () => {
    const dir = tmp();
    const file = hostPaths(dir).tokenFile;
    const t1 = readOrCreateToken(file);
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(readOrCreateToken(file)).toBe(t1);
    expect(hostEndpointOnDisk(dir)).toBe(hostEndpoint(dir, t1));
  });

  it("a short token stub that is clearly abandoned is replaced; a fresh one is not stolen", () => {
    const dir = tmp();
    const file = hostPaths(dir).tokenFile;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");
    expect(() => readOrCreateToken(file)).toThrow(/incomplete/);
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(file, old, old);
    const t = readOrCreateToken(file);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.readFileSync(file, "utf8")).toBe(t);
  });

  it("makes a private directory for the host and for the socket", () => {
    const dir = tmp();
    expect(ensurePrivateRoot(path.join(dir, "pty-host")).restricted).toBe(true);
    expect(fs.statSync(path.join(dir, "pty-host")).isDirectory()).toBe(true);
    const ep = path.join(dir, "sock-dir", "a.sock");
    ensureEndpointDir(ep);
    if (process.platform !== "win32") {
      expect(fs.statSync(path.dirname(ep)).mode & 0o777).toBe(0o700);
      fs.rmSync(path.dirname(ep), { recursive: true });
      fs.writeFileSync(path.dirname(ep), "a file where the directory belongs");
      expect(() => ensureEndpointDir(ep)).toThrow();
    }
  });

  it("the version follows the host file content", () => {
    const a = fakeDist("one");
    const b = fakeDist("two");
    expect(hostVersionOf(a)).toMatch(/^[0-9a-f]{12}$/);
    expect(hostVersionOf(a)).toBe(hostVersionOf(a));
    expect(hostVersionOf(a)).not.toBe(hostVersionOf(b));
  });

  it("copies the host with the native package next to it, once, and refuses a missing build", () => {
    const root = tmp();
    const dist = fakeDist("install");
    const r = installRuntime(root, dist);
    expect(r.entry).toBe(path.join(root, "runtime", r.version, "pty-host", "host-main.js"));
    expect(fs.existsSync(r.entry)).toBe(true);
    expect(fs.existsSync(path.join(root, "runtime", r.version, ".complete"))).toBe(true);
    expect(fs.existsSync(path.join(root, "runtime", r.version, "node_modules", "@lydell", "node-pty", "package.json"))).toBe(true);
    expect(installRuntime(root, dist)).toEqual(r); // second call reuses the finished copy
    fs.rmSync(path.join(dist, HOST_FILES[0]));
    expect(() => installRuntime(root, dist)).toThrow(/not built/);
  });

  it("prunes runtime copies of earlier builds that sat untouched for a day, never the current or a fresh one", () => {
    const root = tmp();
    const base = path.join(root, "runtime");
    for (const v of ["current", "old", "fresh"]) fs.mkdirSync(path.join(base, v), { recursive: true });
    const now = Date.now();
    const aged = new Date(now - RUNTIME_KEEP_MS - 60_000);
    fs.utimesSync(path.join(base, "old"), aged, aged);
    fs.utimesSync(path.join(base, "current"), aged, aged);
    expect(pruneOldRuntimes(root, "current", now)).toEqual(["old"]);
    expect(fs.readdirSync(base).sort()).toEqual(["current", "fresh"]);
    expect(pruneOldRuntimes(path.join(root, "missing"), "x", now)).toEqual([]);
  });

  it("does not prune while a host info file exists (a running host may use an old copy)", () => {
    const root = tmp();
    const old = path.join(root, "runtime", "old");
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(root, "host.json"), JSON.stringify({ pid: process.pid }));
    const aged = new Date(Date.now() - RUNTIME_KEEP_MS - 60_000);
    fs.utimesSync(old, aged, aged);
    expect(pruneOldRuntimes(root, "current")).toEqual([]);
    expect(fs.existsSync(old)).toBe(true);
    fs.writeFileSync(path.join(root, "host.json"), "{}"); // unreadable: assume it runs
    expect(pruneOldRuntimes(root, "current")).toEqual([]);
  });

  // @covers FR-01.28
  it("a crashed host's leftover host.json (its pid is dead) no longer blocks pruning", () => {
    const root = tmp();
    const old = path.join(root, "runtime", "old");
    fs.mkdirSync(old, { recursive: true });
    const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
    fs.writeFileSync(path.join(root, "host.json"), JSON.stringify({ pid: Number(dead) }));
    const aged = new Date(Date.now() - RUNTIME_KEEP_MS - 60_000);
    fs.utimesSync(old, aged, aged);
    expect(pruneOldRuntimes(root, "current")).toEqual(["old"]);
  });

  it("installRuntime prunes stale copies of earlier builds", () => {
    const root = tmp();
    const stale = path.join(root, "runtime", "0000stale");
    fs.mkdirSync(stale, { recursive: true });
    const aged = new Date(Date.now() - RUNTIME_KEEP_MS - 60_000);
    fs.utimesSync(stale, aged, aged);
    installRuntime(root, fakeDist("prune"));
    expect(fs.existsSync(stale)).toBe(false);
  });
});
