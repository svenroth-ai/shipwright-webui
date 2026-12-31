/* The guard with real processes: what a client leaves behind, and a server that dies. */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { guarded } from "./turn-process.js";

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return !zombie(pid); } catch { return false; } };
const zombie = (pid: number): boolean => { try { return /\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };

async function until(read: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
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
    const g = guarded(process.execPath, [s.client]);
    const child = spawn(g.file, g.args, { stdio: ["pipe", "pipe", "inherit"], detached: process.platform !== "win32" });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    await until(s.ready);
    child.stdin.write("line\n");
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect([code, out]).toEqual([7, "line\n"]);
    await until(() => !alive(s.sleeper()));
  });

  it("ends the client's tree when the server that started it is killed", async () => {
    const s = scripts(true);
    const g = guarded(process.execPath, [s.client]);
    const server = path.join(s.dir, "server.cjs");
    writeFileSync(server, `
      require("node:child_process").spawn(${JSON.stringify(g.file)}, ${JSON.stringify(g.args)}, { stdio: "pipe", detached: process.platform !== "win32" });
      setTimeout(() => {}, 60000);
    `);
    const parent = spawn(process.execPath, [server], { stdio: "ignore" });
    await until(s.ready);
    expect(alive(s.sleeper())).toBe(true);
    parent.kill("SIGKILL");
    await until(() => !alive(s.sleeper()));
  });
});
