/*
 * The runner that owns nothing: real detached Node processes, a stand-in for `sw loop`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createSwStartRun, runEnvironment, SW_RUN_LOG, SW_RUN_LOG_MAX_BYTES } from "./sw-runner.js";
import { swPython } from "./sw-python.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-runner-"));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const python = swPython.path(root)!;
let runs = 0;
const run = (script: string, settleMs = 4_000, command = process.execPath) => {
  const folder = path.join(root, `run-${++runs}`);
  const start = createSwStartRun({ settleMs, env: { ...process.env, CLAUDECODE: "1" } });
  return { folder, done: start({ worktree: root, folder, command, args: ["-e", script] }) };
};

describe("starting a run", () => {
  // @covers FR-01.01
  it("counts a run that keeps working as started and keeps its output", async () => {
    const { folder, done } = run("console.log(process.env.CLAUDECODE ?? 'scrubbed'); setTimeout(() => {}, 1500)", 1_000);
    expect(await done).toEqual({ error: null });
    expect(readFileSync(path.join(folder, SW_RUN_LOG), "utf-8").trim()).toBe("scrubbed");
    await new Promise((resolve) => setTimeout(resolve, 900));
  }, 15_000);

  // @covers FR-01.01
  it("gives the reason of a run that stops at once", async () => {
    const stop = `console.log(JSON.stringify({ step: "stop", reason: "Another sw loop is running" })); process.exit(2)`;
    expect(await run(stop).done).toEqual({ error: "Another sw loop is running" });
  }, 15_000);

  // @covers FR-01.01
  it("takes a finished step or a pending review as started", async () => {
    expect(await run("process.exit(4)").done).toEqual({ error: null });
    expect(await run("process.exit(3)").done).toEqual({ error: null });
  }, 15_000);

  // @covers FR-01.01
  it("says when the command cannot be run", async () => {
    const { error } = await run("", 4_000, path.join(root, "no-such-program")).done;
    expect(error).toContain("ENOENT");
  }, 15_000);
});

describe("what a run is given and said", () => {
  // @covers FR-01.01
  it("leaves the session markers and the server's ports behind", () => {
    const env = runEnvironment({ CLAUDECODE: "1", PORT: "3847", PATH: "x" });
    expect(env).toMatchObject({ PATH: "x", GIT_TERMINAL_PROMPT: "0" });
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.PORT).toBeUndefined();
  });

});

describe("what a run leaves on disk", () => {
  // @covers FR-01.01
  it("empties a log that grows past the cap and goes on writing", async () => {
    const script = `process.stdout.write("x".repeat(400000)); setTimeout(() => console.log("after"), 1800); setTimeout(() => {}, 2200)`;
    const { folder, done } = run(script, 2_500);
    await done;
    // The run is over before the folder is read and removed.
    while (!existsSync(path.join(folder, "exit.json"))) await new Promise((resolve) => setTimeout(resolve, 100));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const log = path.join(folder, SW_RUN_LOG);
    expect(statSync(log).size).toBeLessThan(SW_RUN_LOG_MAX_BYTES);
    expect(readFileSync(log, "utf-8")).toContain("after");
    if (process.platform !== "win32") expect([statSync(folder).mode & 0o777, statSync(log).mode & 0o777]).toEqual([0o700, 0o600]);
  }, 15_000);
});

describe("the environment of a run", () => {
  // @covers FR-01.01
  it("keeps Windows from looking in the working copy for a program", () => {
    expect(runEnvironment({})).toMatchObject({ NoDefaultCurrentDirectoryInExePath: "1" });
  });
});

describe("a loop that asks to be started again", () => {
  // `sw.py` in the working folder stands in for the loop: it counts its starts and ends with the code asked for.
  const loop = (name: string, codes: string) => {
    const cwd = path.join(root, name);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(path.join(cwd, "sw.py"), [
      "import pathlib, sys",
      "starts = pathlib.Path('starts'); n = len(starts.read_text()) if starts.exists() else 0; starts.write_text('x' * (n + 1))",
      `codes = [${codes}]`,
      "import json; print(json.dumps({'step': 'restart', 'reason': 'changed'}))",
      "sys.exit(codes[min(n, len(codes) - 1)])",
    ].join("\n"));
    return cwd;
  };
  const finished = async (cwd: string, args: string[], mode: string | null = "autonomous") => {
    const folder = path.join(cwd, "run");
    await createSwStartRun({ settleMs: 500 })({ worktree: cwd, folder, command: python, args, mode });
    while (!existsSync(path.join(folder, "exit.json"))) await new Promise((resolve) => setTimeout(resolve, 100));
    await new Promise((resolve) => setTimeout(resolve, 200));
    return { code: (JSON.parse(readFileSync(path.join(folder, "exit.json"), "utf-8")) as { code: number }).code, starts: readFileSync(path.join(cwd, "starts"), "utf-8").length };
  };

  it("starts it again on exit code 6 until it ends otherwise", async () => {
    expect(await finished(loop("twice", "6, 6, 4"), ["-m", "sw", "loop", "one"])).toEqual({ code: 4, starts: 3 });
  }, 30_000);

  it("gives up after 8 restarts in a row and keeps the exit code", async () => {
    expect(await finished(loop("always", "6"), ["-m", "sw", "loop", "one"])).toEqual({ code: 6, starts: 9 });
  }, 60_000);

  it("hands a guided change back after its step: exit 6 counts as 4, and it is not started again", async () => {
    expect(await finished(loop("guided", "6"), ["-m", "sw", "loop", "one"], "guided")).toEqual({ code: 4, starts: 1 });
    expect(await finished(loop("unknown-mode", "6"), ["-m", "sw", "loop", "one"], null)).toEqual({ code: 4, starts: 1 });
  }, 30_000);

  it("retries no other exit code and no other command", async () => {
    expect(await finished(loop("stop", "2"), ["-m", "sw", "loop", "one"])).toEqual({ code: 2, starts: 1 });
    expect(await finished(loop("campaign", "6"), ["-m", "sw", "campaign", "run", "one"])).toEqual({ code: 6, starts: 1 });
  }, 30_000);
});
