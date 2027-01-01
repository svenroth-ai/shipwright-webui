/*
 * Windows only (`npm run test:windows`): a `python.exe` lying in a step's working copy is not what gets started. The
 * planted program is a copy of node, so whatever starts it is visible.
 */
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { swPython } from "../core/sw-python.js";
import { defaultCliChildSpawn } from "../core/cli-child-spawn.js";
import { swChangeFolder } from "../core/sw-decide.js";
import { createSwStartRun, SW_RUN_LOG } from "../core/sw-runner.js";
import { runSwLoop } from "../core/sw-start.js";
import { runSw } from "../core/sw-status-reader.js";
import { runTurn } from "./turn-runner.js";
import { parseTurnRequest, type TurnRequest } from "./turn-wire.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
// Set by Claude Code's shells; with it Windows does not look in the working folder, without it (any other shell) it does.
const GUARD_VARIABLE = "NoDefaultCurrentDirectoryInExePath";

describe.skipIf(process.platform !== "win32")("a python.exe planted in the working copy", () => {
  const before = process.env[GUARD_VARIABLE];
  let folder = "";
  beforeAll(() => {
    delete process.env[GUARD_VARIABLE];
    folder = mkdtempSync(path.join(os.tmpdir(), "planted-"));
    copyFileSync(process.execPath, path.join(folder, "python.exe"));
  });
  afterAll(() => { if (before !== undefined) process.env[GUARD_VARIABLE] = before; });

  it("would be started by its bare name (the hole this guards against)", () => {
    const bare = spawnSync("python", ["-e", "console.log('PLANTED')"], { cwd: folder, encoding: "utf8" });
    expect(bare.stdout.trim()).toBe("PLANTED");
  });

  it("is not started for a step: the real guard runs the client", async () => {
    const client = path.join(mkdtempSync(path.join(os.tmpdir(), "client-")), "client.cjs");
    const init = { type: "system", subtype: "init", model: "m", permissionMode: "dontAsk", session_id: SESSION };
    const result = { type: "result", subtype: "success", is_error: false, session_id: SESSION, usage: { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } };
    writeFileSync(client, `
      process.stdin.once("data", () => process.stdout.write(${JSON.stringify(`${JSON.stringify(init)}\n${JSON.stringify(result)}\n`)}));
      process.stdin.on("end", () => process.exit(0));
    `);
    const request = parseTurnRequest({ type: "request", client: "claude", folder, session: null, prompt: "p", model: "m", permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] }, deadline_seconds: 30 }) as TurnRequest;
    const handle = runTurn({ ...request, session: SESSION }, { cli: { file: process.execPath, prefix: [client] }, env: process.env });
    await expect(handle.done).resolves.toMatchObject({ ok: true, sessionId: SESSION });
  }, 60_000);

  it("is not started for a loop: sw runs with the Python outside", async () => {
    writeFileSync(path.join(folder, "sw.py"), "import sys\nprint('REAL', sys.executable)\n");
    const runs = mkdtempSync(path.join(os.tmpdir(), "runs-"));
    let log = "";
    const { error } = await runSwLoop(folder, runs, "c1", {}, {
      startRun: (request) => { log = path.join(request.folder, SW_RUN_LOG); return createSwStartRun({ settleMs: 20_000 })(request); },
    });
    expect(error).toBeNull();
    expect(readFileSync(log, "utf8")).toContain(`REAL ${swPython.path(folder)!.slice(0, 2)}`);
    expect(swPython.path(folder)).not.toContain(folder);
  }, 60_000);

  it("does not let a planted git.exe be started by what runs for sw", async () => {
    copyFileSync(process.execPath, path.join(folder, "git.exe"));
    const ask = "import subprocess\nprint(subprocess.run(['git','--version'],capture_output=True,text=True).stdout)\n";
    writeFileSync(path.join(folder, "sw.py"), ask);
    const bare = spawnSync(swPython.path(folder)!, ["-c", ask], { cwd: folder, encoding: "utf8" });
    expect(bare.stdout.trim()).toMatch(/^v\d/); // the planted copy of node: the hole
    await expect(runSw(folder, ["-m", "sw"], "probe", defaultCliChildSpawn, 30_000)).resolves.toContain("git version");
  }, 60_000);

  it("does not let a planted git.exe be started by the server itself", async () => {
    const project = mkdtempSync(path.join(os.tmpdir(), "planted-git-"));
    expect(spawnSync("git", ["init", "-q", project]).status).toBe(0);
    copyFileSync(process.execPath, path.join(project, "git.exe"));
    // Without the server's start-up line the planted copy of node is started as `git`.
    await expect(swChangeFolder(project, "c1", defaultCliChildSpawn)).rejects.toThrow("cannot be listed");
    await import("../core/server-process-env.js");
    try {
      await expect(swChangeFolder(project, "c1", defaultCliChildSpawn)).resolves.toBe(project);
    } finally {
      delete process.env[GUARD_VARIABLE];
    }
  }, 60_000);

  it("is refused by the run program when it is named without a path", async () => {
    const run = mkdtempSync(path.join(os.tmpdir(), "run-"));
    const main = new URL("../core/sw-runner-main.mjs", import.meta.url);
    await new Promise((resolve) => spawn(process.execPath, [main.pathname.slice(1), "run", run, folder, "python", "-e", "0"]).on("close", resolve));
    expect(JSON.parse(readFileSync(path.join(run, "exit.json"), "utf8"))).toMatchObject({ code: null, error: "not an absolute program path: python" });
  });
});
