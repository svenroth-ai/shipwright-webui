/*
 * The runner that owns nothing: real detached Node processes, a stand-in for `sw loop`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createSwStartRun, lastReason, runEnvironment, SW_RUN_LOG, SW_RUN_LOG_MAX_BYTES } from "./sw-runner.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-runner-"));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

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

  // @covers FR-01.01
  it("reads the reason of the last report, else the last line", () => {
    expect(lastReason('{"step":"plan"}\n{"step":"stop","reason":"R"}\n')).toBe("R");
    expect(lastReason("Traceback\nValueError: no\n")).toBe("ValueError: no");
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
