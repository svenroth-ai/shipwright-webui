/*
 * The guard with real processes: what a client leaves behind, a server that dies, and an orderly server shutdown.
 * On Windows these run against the real job object (`npm run test:windows`), on Linux against the subreaper.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { swPython } from "../core/sw-python.js";
import { ChatManager } from "./chat-manager.js";
import { realSpawn } from "./chat-process.js";
import { harness } from "./chat-test-deps.js";
import { guarded } from "./turn-process.js";
import { parseTurnRequest, type TurnRequest } from "./turn-wire.js";

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return !zombie(pid); } catch { return false; } };
const zombie = (pid: number): boolean => { try { return /\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
const python = (folder: string): string => swPython.path(folder)!;
const detached = process.platform !== "win32";

async function until(read: () => boolean): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (read()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("timed out");
}

/** A "client" that starts a sleeper of its own (a new session, as a tool shell may), writes its pid and then leaves or stays. */
function scripts(stay: boolean) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "guard-"));
  const pidFile = path.join(dir, "sleeper.pid");
  const client = path.join(dir, "client.cjs");
  writeFileSync(client, `
    const { spawn } = require("node:child_process");
    const fs = require("node:fs");
    const s = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" });
    s.unref();
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(s.pid));
    process.stdin.on("data", (d) => process.stdout.write(d));
    ${stay ? "setTimeout(() => {}, 60000);" : "setTimeout(() => process.exit(7), 700);"}
  `);
  const sleeper = () => Number(readFileSync(pidFile, "utf8"));
  return { dir, client, pidFile, sleeper, ready: () => existsSync(pidFile) && readFileSync(pidFile, "utf8") !== "" };
}

describe("turn guard", () => {
  it("passes input, output and the exit code through, and ends what the client left running", async () => {
    const s = scripts(false);
    const g = guarded(python(s.dir), process.execPath, [s.client]);
    const child = spawn(g.file, g.args, { stdio: ["pipe", "pipe", "inherit"], detached });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    await until(s.ready);
    child.stdin.write("line\n");
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect([code, out]).toEqual([7, "line\n"]);
    await until(() => !alive(s.sleeper()));
  }, 30_000);

  it("ends the client's tree when the server that started it is killed", async () => {
    const s = scripts(true);
    const server = path.join(s.dir, "server.cjs");
    // The "server" names its own pid to the guard, as turn-process.ts does.
    writeFileSync(server, `
      const args = ["-I", ${JSON.stringify(guarded("", "", []).args[1])}, String(process.pid), process.execPath, ${JSON.stringify(s.client)}];
      require("node:child_process").spawn(${JSON.stringify(python(s.dir))}, args, { stdio: "pipe", detached: process.platform !== "win32" });
      setTimeout(() => {}, 60000);
    `);
    const parent = spawn(process.execPath, [server], { stdio: "ignore" });
    await until(s.ready);
    expect(alive(s.sleeper())).toBe(true);
    parent.kill("SIGKILL");
    await until(() => !alive(s.sleeper()));
  }, 30_000);

  it.skipIf(process.platform === "win32")("starts nothing when the server is gone before the guard looks", async () => {
    const s = scripts(true);
    const g = guarded(python(s.dir), process.execPath, [s.client]);
    g.args[2] = "1"; // the pid of a server that is not this process's parent
    const child = spawn(g.file, g.args, { stdio: "ignore", detached });
    expect(await new Promise((resolve) => child.on("close", resolve))).toBe(1);
    expect(s.ready()).toBe(false);
  }, 30_000);

  it.runIf(process.platform === "linux")("ends a process whose main thread has left while another thread runs", async () => {
    const s = scripts(true);
    const pidFile = path.join(s.dir, "threads.pid");
    const script = path.join(s.dir, "threads.py");
    writeFileSync(script, [
      "import ctypes, os, sys, threading, time",
      "open(sys.argv[1], 'w').write(str(os.getpid()))",
      "threading.Thread(target=time.sleep, args=(60,)).start()",
      "ctypes.CDLL(None).pthread_exit(None)",
    ].join("\n"));
    writeFileSync(s.client, `
      require("node:child_process").spawn(${JSON.stringify(python(s.dir))}, [${JSON.stringify(script)}, ${JSON.stringify(pidFile)}], { detached: true, stdio: "ignore" }).unref();
      setTimeout(() => process.exit(0), 1500);
    `);
    const g = guarded(python(s.dir), process.execPath, [s.client]);
    const child = spawn(g.file, g.args, { stdio: "ignore", detached });
    const code = await new Promise((resolve) => child.on("close", resolve));
    const threads = () => { try { return readdirSync(`/proc/${Number(readFileSync(pidFile, "utf8"))}/task`).length; } catch { return 0; } };
    await until(() => threads() <= 1);
    expect(code).toBe(0);
  }, 30_000);

  it("ends the whole tree on an orderly server shutdown", async () => {
    const s = scripts(true);
    const h = harness();
    h.deps.spawn = realSpawn;
    h.state.cli = { ok: true, file: process.execPath, prefix: [s.client], version: null };
    const manager = new ChatManager(h.deps);
    const request = parseTurnRequest({ type: "request", client: "claude", folder: h.cwd, session: null, prompt: "p", model: "m", permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] }, deadline_seconds: 60 }) as TurnRequest;
    // The stand-in only echoes, so the step's own judging is not the point here.
    const handle = manager.runStep("sw:p:c", request, { env: process.env, onRawLine: () => undefined });
    await until(s.ready);
    expect(alive(s.sleeper())).toBe(true);
    manager.killAll();
    await until(() => !alive(s.sleeper()));
    await handle.done;
  }, 30_000);
});
