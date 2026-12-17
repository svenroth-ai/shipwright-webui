/*
 * Real-host integration: compiles the host, starts it for real (real node-pty, a real
 * shell), then proves the three properties the whole feature stands on:
 *   1. a session survives the server dropping its link,
 *   2. the host survives a process-TREE kill of the server (dev restart script),
 *   3. an empty host exits by itself and removes its info file.
 * macOS: run this file on a Mac to verify the platform (`npx vitest run src/pty-host/host-real`).
 */
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, "../..");
const shell = process.platform === "win32" ? "pwsh.exe" : "bash";

let dist = "";
let dataDir = "";
const cleanupPids = new Set<number>();
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let launcher: Mod;
let runtime: Mod;
let proto: Mod;

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, ms: number): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await sleep(50);
  }
};

function hasShell(): boolean {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [shell], { stdio: "ignore" });
  return r.status === 0;
}

/** hello -> challenge -> auth, as a real client; calls `onReady` once the host says ready. */
function handshake(s: net.Socket, token: string, onFrame: (f: any) => void, onReady: () => void): void {
  s.setEncoding("utf8");
  const sp = new proto.LineSplitter();
  const nonce = "n".repeat(32);
  s.on("connect", () => s.write(proto.encodeFrame({ t: "hello", protocol: proto.HOST_PROTOCOL_VERSION, nonce })));
  s.on("data", (c: string) => {
    for (const line of sp.push(c)) {
      const f = JSON.parse(line);
      if (f.t === "challenge") s.write(proto.encodeFrame({ t: "auth", mac: proto.clientMac(token, nonce, f.nonce) }));
      else if (f.t === "ready") onReady();
      else onFrame(f);
    }
  });
}

/** Ask a running host for its sessions over a fresh connection (what a new server does). */
function listSessions(dir: string = dataDir): Promise<Array<{ id: string }>> {
  const p = { ...runtime.hostPaths(dir), endpoint: runtime.hostEndpointOnDisk(dir) };
  const token = runtime.readOrCreateToken(p.tokenFile);
  return new Promise((resolve, reject) => {
    const s = net.createConnection(p.endpoint);
    handshake(s, token, (f) => { if (f.t === "sessions") { s.destroy(); resolve(f.items); } }, () => s.write(proto.encodeFrame({ t: "list" })));
    s.on("error", reject);
  });
}

function killTree(child: ChildProcess): void {
  if (process.platform === "win32") {
    try { execFileSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" }); } catch { /* gone */ }
  } else {
    try { process.kill(-(child.pid as number), "SIGKILL"); } catch { /* gone */ }
  }
}

// A host leaked by a failed assertion must not live for the 6 h default TTL.
process.env.SHIPWRIGHT_PTY_HOST_ORPHAN_TTL_MS = process.env.SHIPWRIGHT_PTY_HOST_ORPHAN_TTL_MS ?? "120000";

const runnable = hasShell();
const d = runnable ? describe : describe.skip;
// Silent-skip CI discipline: a missing shell must fail loudly in CI, not skip.
if (!runnable && ["true", "1"].includes((process.env.CI ?? "").toLowerCase())) {
  describe("real PTY host prerequisites", () => {
    // @covers FR-01.28
    it("needs a shell on PATH in CI", () => { throw new Error(`${shell} not found: install it so the host integration test can run`); });
  });
}

d("real PTY host (compiled, real node-pty, real shell)", () => {
  beforeAll(async () => {
    // Compile the host files only (not the whole server) into a temp dir.
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-dist-"));
    dist = out;
    const tsc = path.join(serverRoot, "node_modules", "typescript", "bin", "tsc");
    const r = spawnSync(process.execPath, [
      tsc, "--outDir", out, "--rootDir", path.join(serverRoot, "src"), "--module", "NodeNext",
      "--moduleResolution", "NodeNext", "--target", "ES2022", "--skipLibCheck", "--esModuleInterop",
      "--strict", "--types", "node", "--typeRoots", path.join(serverRoot, "node_modules", "@types"),
      path.join(serverRoot, "src/pty-host/host-launcher.ts"), path.join(serverRoot, "src/pty-host/host-main.ts"),
    ], { cwd: serverRoot, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`host compile failed:\n${r.stdout}${r.stderr}`);
    // The compiled output resolves @lydell/node-pty and friends from the server's node_modules.
    fs.symlinkSync(path.join(serverRoot, "node_modules"), path.join(out, "node_modules"), "junction");
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-data-"));
    const url = (f: string) => pathToFileURL(path.join(out, f)).href;
    launcher = await import(url("pty-host/host-launcher.js"));
    runtime = await import(url("pty-host/host-runtime.js"));
    proto = await import(url("pty-host/protocol.js"));
  }, 180_000);

  afterAll(() => {
    for (const pid of cleanupPids) {
      try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    }
    for (const p of [dist, dataDir]) {
      if (!p) continue;
      try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ }
    }
  });

  // @covers FR-01.28
  it("session survives the link being cut; a second connect reuses the SAME host; idle host exits", async () => {
    const h1 = await launcher.connectOrStartHost({ dataDir, distDir: dist, idleMs: 2500, startTimeoutMs: 20_000, keepSessions: true });
    const sh = h1.spawn(shell, [], { cwd: os.homedir(), cols: 100, rows: 30 });
    let out = "";
    sh.onData((x: string) => { out += x; });
    await sleep(2000);
    sh.write("echo MARK-ONE\r");
    await until(() => out.includes("MARK-ONE"), 15_000);

    const hostPid = JSON.parse(fs.readFileSync(runtime.hostPaths(dataDir).infoFile, "utf8")).pid as number;
    cleanupPids.add(hostPid);
    h1.detach(); // what the server's shutdown does
    await sleep(500);
    expect(alive(hostPid)).toBe(true);

    const items = await listSessions();
    expect(items).toHaveLength(1);

    const h2 = await launcher.connectOrStartHost({ dataDir, distDir: dist, idleMs: 2500 });
    expect(JSON.parse(fs.readFileSync(runtime.hostPaths(dataDir).infoFile, "utf8")).pid).toBe(hostPid);
    h2.detach();

    // end the surviving session over a new connection, then the empty host leaves on its own
    const p = { ...runtime.hostPaths(dataDir), endpoint: runtime.hostEndpointOnDisk(dataDir) };
    const token = runtime.readOrCreateToken(p.tokenFile);
    await new Promise<void>((resolve) => {
      const s = net.createConnection(p.endpoint);
      handshake(s, token, () => {}, () => {
        s.write(proto.encodeFrame({ t: "attach", id: items[0]!.id, cols: 80, rows: 24 }));
        s.write(proto.encodeFrame({ t: "kill", id: items[0]!.id }));
        setTimeout(() => { s.destroy(); resolve(); }, 500);
      });
    });
    await until(() => !alive(hostPid), 15_000);
    expect(fs.existsSync(p.infoFile)).toBe(false);
  }, 90_000);

  // @covers FR-01.28
  it("DEFAULT policy: without keepSessions the host ends the sessions when the server link goes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-default-"));
    try {
      const h = await launcher.connectOrStartHost({ dataDir: dir, distDir: dist, idleMs: 2000, startTimeoutMs: 20_000 });
      h.spawn(shell, [], { cwd: os.homedir() });
      await sleep(2000);
      expect(await listSessions(dir)).toHaveLength(1);
      const pid = JSON.parse(fs.readFileSync(runtime.hostPaths(dir).infoFile, "utf8")).pid as number;
      cleanupPids.add(pid);
      h.detach();
      await until(() => !fs.existsSync(runtime.hostPaths(dir).infoFile), 20_000); // session killed -> host idle -> exits
      await until(() => !alive(pid), 10_000); // the info file goes first; the process follows a moment later
      expect(alive(pid)).toBe(false);
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ }
    }
  }, 90_000);

  // @covers FR-01.28
  it("a NEW server link re-adopts the running shell by its key and keeps talking to it", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-adopt-"));
    try {
      const h1 = await launcher.connectOrStartHost({ dataDir: dir, distDir: dist, idleMs: 2500, startTimeoutMs: 20_000, keepSessions: true });
      const sh = h1.spawn(shell, [], { cwd: os.homedir(), cols: 100, rows: 30, key: "task-adopt" });
      let before = "";
      sh.onData((x: string) => { before += x; });
      await sleep(2000);
      sh.write("echo BEFORE-RESTART\r");
      await until(() => before.includes("BEFORE-RESTART"), 15_000);
      const pid = JSON.parse(fs.readFileSync(runtime.hostPaths(dir).infoFile, "utf8")).pid as number;
      cleanupPids.add(pid);
      h1.detach(); // the old server ends

      const h2 = await launcher.connectOrStartHost({ dataDir: dir, distDir: dist, idleMs: 2500, keepSessions: true });
      let adopted: Array<{ info: { key: string }; pty: any }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      await until(() => { void h2.adoptDetached().then((a: typeof adopted) => { if (a.length > 0) adopted = a; }); return adopted.length > 0; }, 15_000);
      expect(adopted[0]!.info.key).toBe("task-adopt");
      let after = "";
      adopted[0]!.pty.onData((x: string) => { after += x; });
      // The expected text exists only once the shell COMPUTED it: the typed (echoed) command never contains it.
      adopted[0]!.pty.write(process.platform === "win32" ? "echo AFTER-$(6*7)\r" : "echo AFTER-$((6*7))\r");
      await until(() => after.includes("AFTER-42"), 15_000);
      adopted[0]!.pty.kill();
      h2.detach();
      await until(() => !alive(pid), 20_000);
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ }
    }
  }, 90_000);

  // @covers FR-01.28
  it("host survives a process-TREE kill of the server", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-tk-"));
    const childScript = path.join(dir, "child.mjs");
    fs.writeFileSync(childScript, `
      import { pathToFileURL } from "node:url"; import path from "node:path";
      const [dist, dataDir, shell] = process.argv.slice(2);
      const L = await import(pathToFileURL(path.join(dist, "pty-host/host-launcher.js")).href);
      const h = await L.connectOrStartHost({ dataDir, distDir: dist, idleMs: 600000, startTimeoutMs: 20000, keepSessions: true });
      h.spawn(shell, [], { cwd: process.cwd() });
      console.log("CHILD-READY"); setInterval(() => {}, 1000);
    `);
    const tkData = fs.mkdtempSync(path.join(os.tmpdir(), "swhost-tkdata-"));
    const child = spawn(process.execPath, [childScript, dist, tkData, shell], {
      stdio: ["ignore", "pipe", "inherit"], detached: process.platform !== "win32",
    });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("child never became ready")), 40_000);
      child.stdout!.on("data", (b) => { if (String(b).includes("CHILD-READY")) { clearTimeout(t); resolve(); } });
    });
    await sleep(1000);
    const info = JSON.parse(fs.readFileSync(runtime.hostPaths(tkData).infoFile, "utf8")) as { pid: number };
    cleanupPids.add(info.pid);

    killTree(child);
    await until(() => !alive(child.pid as number), 10_000);
    await sleep(800);
    expect(alive(info.pid)).toBe(true);
    // not only the host: the SESSION it holds is still there
    expect(await listSessions(tkData)).toHaveLength(1);
    try { process.kill(info.pid, "SIGKILL"); } catch { /* gone */ }
    // The killed host's shell may hold the directory for a moment: clean up best-effort.
    for (const p of [dir, tkData]) {
      try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp dir */ }
    }
  }, 120_000);
});
