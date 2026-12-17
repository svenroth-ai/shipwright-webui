/*
 * A real host of the PREVIOUS protocol (3) keeps working after the server is updated: the new build finds it,
 * speaks protocol 3 to it, lists and re-adopts its session instead of stranding it. The "legacy" host is the
 * current build with protocol.js / host-core.js rewritten to the version-3 wire behaviour (supports only 3,
 * answers any other hello with `auth_failed`) - a real process, a real node-pty shell.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, "../..");
const shell = process.platform === "win32" ? "pwsh.exe" : "bash";
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, ms: number): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error("condition not met in time"); await sleep(50); }
};
const runnable = spawnSync(process.platform === "win32" ? "where" : "which", [shell], { stdio: "ignore" }).status === 0;
const d = runnable ? describe : describe.skip;
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

d("a running host of the previous protocol", () => {
  let dist = "";
  let legacy = "";
  let launcher: Mod;
  let runtime: Mod;
  const pids = new Set<number>();

  beforeAll(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-new-"));
    const tsc = path.join(serverRoot, "node_modules", "typescript", "bin", "tsc");
    const r = spawnSync(process.execPath, [
      tsc, "--outDir", dist, "--rootDir", path.join(serverRoot, "src"), "--module", "NodeNext",
      "--moduleResolution", "NodeNext", "--target", "ES2022", "--skipLibCheck", "--esModuleInterop",
      "--strict", "--types", "node", "--typeRoots", path.join(serverRoot, "node_modules", "@types"),
      path.join(serverRoot, "src/pty-host/host-launcher.ts"), path.join(serverRoot, "src/pty-host/host-main.ts"),
    ], { cwd: serverRoot, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`host compile failed:\n${r.stdout}${r.stderr}`);
    fs.symlinkSync(path.join(serverRoot, "node_modules"), path.join(dist, "node_modules"), "junction");
    legacy = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-v3-"));
    fs.cpSync(dist, legacy, { recursive: true, dereference: false, filter: (s) => path.basename(s) !== "node_modules" });
    fs.symlinkSync(path.join(serverRoot, "node_modules"), path.join(legacy, "node_modules"), "junction");
    const proto = path.join(legacy, "pty-host/protocol.js");
    const p = fs.readFileSync(proto, "utf8");
    const p3 = p.replace(/HOST_PROTOCOL_VERSION = 4/, "HOST_PROTOCOL_VERSION = 3").replace(/SUPPORTED_PROTOCOLS = \[4, 3\]/, "SUPPORTED_PROTOCOLS = [3]");
    if (p3 === p) throw new Error("legacy rewrite of protocol.js did not apply");
    fs.writeFileSync(proto, p3);
    const core = path.join(legacy, "pty-host/host-core.js");
    const c = fs.readFileSync(core, "utf8");
    const c3 = c.replace('code: "protocol_mismatch"', 'code: "auth_failed"');
    if (c3 === c) throw new Error("legacy rewrite of host-core.js did not apply");
    fs.writeFileSync(core, c3);
  }, 180_000);

  afterAll(async () => {
    for (const pid of pids) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
    for (const p of [dist, legacy]) { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp */ } }
  });

  // @covers FR-01.28
  it("the new server keeps using it: same host, session listed and re-adopted, input still works", async () => {
    const url = (root: string, f: string) => pathToFileURL(path.join(root, f)).href;
    launcher = await import(url(dist, "pty-host/host-launcher.js"));
    runtime = await import(url(dist, "pty-host/host-runtime.js"));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-v3data-"));
    try {
      // 1. an "old server" starts the legacy host and a keyed shell, then goes away
      const h1 = await launcher.connectOrStartHost({ dataDir: dir, distDir: legacy, idleMs: 3000, startTimeoutMs: 20_000, keepSessions: true });
      h1.spawn(shell, [], { cwd: os.homedir(), key: "task-v3" });
      await sleep(2000);
      const pid = JSON.parse(fs.readFileSync(runtime.hostPaths(dir).infoFile, "utf8")).pid as number;
      pids.add(pid);
      h1.detach();
      await sleep(500);
      // 2. the NEW build (different host version, protocol 4 first) finds that host and does not strand its session
      const h2 = await launcher.connectOrStartHost({ dataDir: dir, distDir: dist, idleMs: 3000, startTimeoutMs: 20_000, keepSessions: true });
      expect(JSON.parse(fs.readFileSync(runtime.hostPaths(dir).infoFile, "utf8")).pid).toBe(pid); // no second host
      const list = await h2.listSessions();
      expect(list?.map((s: { key: string }) => s.key)).toEqual(["task-v3"]);
      let adopted: Array<{ info: { key: string }; pty: any }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      await until(() => { void h2.adoptDetached().then((a: typeof adopted) => { if (a.length > 0) adopted = a; }); return adopted.length > 0; }, 15_000);
      let out = "";
      adopted[0]!.pty.onData((x: string) => { out += x; });
      adopted[0]!.pty.write(process.platform === "win32" ? "echo V3-$(6*7)\r" : "echo V3-$((6*7))\r");
      await until(() => out.includes("V3-42"), 15_000);
      // a NEW session on the legacy host through the new link (AC: the host is used, not only read)
      const fresh = h2.spawn(shell, [], { cwd: os.homedir(), key: "task-v3-new" });
      let freshOut = "";
      fresh.onData((x: string) => { freshOut += x; });
      await sleep(2000);
      fresh.write(process.platform === "win32" ? "echo NEW-$(6*7)\r" : "echo NEW-$((6*7))\r");
      await until(() => freshOut.includes("NEW-42"), 15_000);
      fresh.kill();
      adopted[0]!.pty.kill();
      h2.detach();
      await until(() => !alive(pid), 20_000);
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp */ }
    }
  }, 120_000);
});
