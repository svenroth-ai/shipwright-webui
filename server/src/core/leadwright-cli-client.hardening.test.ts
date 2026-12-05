/*
 * leadwright-cli-client.hardening.test.ts — the review fixes on the Leadwright
 * CLI client (assistant-sessions WU B2): error.code must agree with the exit,
 * the child's leads folder and identity variables, the secrets contract
 * version, the secret scrubbed from replies, no stderr in the browser, and an
 * unknown outcome when the child ran but gave no reply.
 */
import { describe, expect, it, vi } from "vitest";

import { leadwrightChildEnv, leadwrightCliHttp, runLeadwrightCli, runLeadwrightOperatorCli } from "./leadwright-cli-client.js";
import { LEADWRIGHT_KILL_FALLBACK_MS, runLeadwrightProcess } from "./leadwright-process.js";
import { fakeChild } from "./leadwright-process.test-fixtures.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps } from "./leadwright-cli-client.test-fixtures.js";

describe("error.code agrees with the exit code", () => {
  // @covers FR-01.71
  it.each([
    [4, "denied"],
    [4, "something-new"],
    [6, "conflict"],
  ])("exit %i with error.code %s reads as failed (502), never as the exit's own answer", async (code, errorCode) => {
    const { spawn } = scriptedSpawn([{ stdout: refusal(errorCode), code }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "update", "planner"], { spawn: spawn as never });
    expect(outcome).toMatchObject({ kind: "refused", exit: "failed" });
    expect(leadwrightCliHttp(outcome).status).toBe(502);
  });

  // @covers FR-01.70
  it("the contract's kebab-case codes match their exits (not-found -> 404, invalid-state -> 409)", async () => {
    for (const [code, errorCode, status] of [[6, "not-found", 404], [7, "invalid-state", 409]] as const) {
      const { spawn } = scriptedSpawn([{ stdout: refusal(errorCode), code }]);
      const outcome = await runLeadwrightCli(CHECKOUT, ["state", "get", "x"], { spawn: spawn as never });
      expect(leadwrightCliHttp(outcome).status).toBe(status);
    }
  });

  // @covers FR-01.70
  it("an error given as text (the secrets commands' shape) keeps its message", async () => {
    const reply = { contractVersion: 2, ok: false, command: "secrets init", error: "already initialised" };
    const { spawn } = scriptedSpawn([{ stdout: reply, code: 7 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["secrets", "init"], { spawn: spawn as never });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 409, body: { error: "invalid_state", message: "already initialised" } });
  });

  // @covers FR-01.70
  it.each([
    ["an error without a code", { message: "stale" }],
    ["an error given as text", "stale"],
  ])("outside the secrets commands, %s is failed with an unknown outcome, never what the exit alone says", async (_n, error) => {
    const reply = { contractVersion: 2, ok: false, command: "state update", error };
    const { spawn } = scriptedSpawn([{ stdout: reply, code: 4 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "update", "p"], { spawn: spawn as never });
    expect(outcome).toMatchObject({ kind: "refused", exit: "failed" });
    expect(leadwrightCliHttp(outcome)).toMatchObject({ status: 502, body: { error: "leadwright_failed", applied: null, outcomeUnknown: true } });
  });
});

describe("the child's environment", () => {
  // @covers FR-01.70
  it("passes the WebUI's leads folder as LEADWRIGHT_LEADS_ROOT, and leaves the env alone otherwise", () => {
    expect(leadwrightChildEnv({}, { PATH: "p" })).toEqual({ PATH: "p" });
    expect(leadwrightChildEnv({ leadsRoot: "/leads" }, { PATH: "p" })).toEqual({ PATH: "p", LEADWRIGHT_LEADS_ROOT: "/leads" });
    expect(leadwrightChildEnv({}, { LEADWRIGHT_TASK_ID: "t", LEADWRIGHT_ASSISTANT: "a", LEADWRIGHT_CONFIG: "c" })).toEqual({});
  });

  // @covers FR-01.71
  it("an operator call drops the session identity variables, so the CLI never treats the operator as an assistant", async () => {
    // vi.stubEnv keeps Node's own env object (WU B2 3f-bis: `process.env = saved` replaced it for the worker).
    vi.stubEnv("LEADWRIGHT_TASK_ID", "t1");
    vi.stubEnv("LEADWRIGHT_ASSISTANT", "planner");
    vi.stubEnv("LEADWRIGHT_CONFIG", "/x/daemon-config.json");
    try {
      const { spawn, calls } = scriptedSpawn([contractReply(), { stdout: { contractVersion: 2, ok: true, command: "state set-status" }, code: 0 }]);
      await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "inactive"], {
        spawn: spawn as never,
        secretDeps,
        leadsRoot: "/leads",
      });
      const env = calls[1].options.env as NodeJS.ProcessEnv;
      expect(env.LEADWRIGHT_TASK_ID).toBeUndefined();
      expect(env.LEADWRIGHT_ASSISTANT).toBeUndefined();
      expect(env.LEADWRIGHT_CONFIG).toBeUndefined();
      expect(env.LEADWRIGHT_LEADS_ROOT).toBe("/leads");
      expect(JSON.stringify(env)).not.toContain(SECRET);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("operator call checks and scrubbing", () => {
  // @covers FR-01.70
  it("refuses a CLI whose secrets contract is not version 2, before reading the secret", async () => {
    const readFileSync = vi.fn(() => SECRET);
    const { spawn, calls } = scriptedSpawn([
      { stdout: { contractVersion: 2, ok: true, command: "contract", secretsContractVersion: 3 }, code: 0 },
    ]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "p", "inactive"], {
      spawn: spawn as never,
      secretDeps: { ...secretDeps, readFileSync },
    });
    expect(outcome).toEqual({ kind: "contract_mismatch", expected: 2, actual: 3 });
    expect(readFileSync).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });

  // @covers FR-01.70
  it("scrubs the secret from a reply that echoes it", async () => {
    const { spawn } = scriptedSpawn([contractReply(), { stdout: refusal("validation", { message: `bad input ${SECRET}` }), code: 3 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "create", "p"], { spawn: spawn as never, secretDeps });
    expect(JSON.stringify(leadwrightCliHttp(outcome))).not.toContain(SECRET);
    expect(JSON.stringify(outcome)).toContain("[operator secret]");
  });
});

describe("transport failures", () => {
  // @covers FR-01.70
  it("no JSON reply: 502 with outcomeUnknown and no stderr in the body", async () => {
    const { spawn } = scriptedSpawn([{ stdout: "Error: C:\\Users\\x\\stack trace", code: 1 }]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "create", "p"], { spawn: spawn as never });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 502, body: { error: "leadwright_transport_failed", outcomeUnknown: true } });
    // The log names the failed step, never stderr or a path (CodeQL js/clear-text-logging).
    expect(warn.mock.calls.flat().join(" ")).toContain("no_json_reply");
    expect(warn.mock.calls.flat().join(" ")).not.toMatch(/Users|stack trace/);
    expect(leadwrightCliHttp({ kind: "config_mismatch", code: "task_list_differs", reason: "C:/secret/place" })).toEqual({ status: 409, body: { error: "leadwright_config_mismatch" } });
    expect(warn.mock.calls.flat().join(" ")).toContain("task_list_differs");
    expect(warn.mock.calls.flat().join(" ")).not.toContain("secret/place");
    warn.mockRestore();
  });

  // @covers FR-01.70
  it("a child killed at the deadline may have applied the write; a spawn failure did not", async () => {
    const hung = fakeChild();
    const killed = await runLeadwrightProcess({ command: "node", args: [], cwd: "." }, "x", {
      spawn: (() => hung) as never,
      timeoutMs: 5,
    });
    expect(killed).toMatchObject({ ran: false, mayHaveRun: true });
    const failed = await runLeadwrightProcess({ command: "node", args: [], cwd: "." }, "x", {
      spawn: (() => {
        throw new Error("ENOENT");
      }) as never,
    });
    expect(failed).toMatchObject({ ran: false, mayHaveRun: false });
  });

  // @covers FR-01.73
  it("at the deadline ends the whole process tree (taskkill /T on Windows, the process group elsewhere), not only the CLI", async () => {
    for (const platform of ["win32", "linux"] as const) {
      const hung = fakeChild();
      const spawned: unknown[] = [];
      const treeKill = vi.fn();
      const run = await runLeadwrightProcess({ command: "node", args: [], cwd: "." }, "skill check", {
        spawn: ((_c: string, _a: string[], opts: unknown) => {
          spawned.push(opts);
          return hung;
        }) as never,
        timeoutMs: 5,
        platform,
        treeKill,
      });
      expect(run).toMatchObject({ ran: false, mayHaveRun: true });
      expect(treeKill).toHaveBeenCalledWith(hung, "SIGKILL", { platform });
      expect(hung.kill).not.toHaveBeenCalled();
      // POSIX: the child must lead its own group for kill(-pid); win32: no new console, taskkill walks the tree.
      expect(spawned[0]).toMatchObject({ shell: false, windowsHide: true, detached: platform !== "win32" });
    }
  });

  // @covers FR-01.73
  it("a runaway past the output cap is tree-killed once, keeps nothing more, and is ended directly if the tree kill did not (doubt review)", async () => {
    vi.useFakeTimers();
    try {
      const child = Object.assign(fakeChild(), { exitCode: null, signalCode: null });
      const treeKill = vi.fn();
      const pending = runLeadwrightProcess({ command: "node", args: [], cwd: "." }, "skill check", {
        spawn: (() => child) as never,
        maxOutputBytes: 10,
        platform: "win32",
        treeKill,
      });
      for (let i = 0; i < 20; i++) child.stdout.emit("data", Buffer.alloc(8, 120));
      expect(await pending).toMatchObject({ ran: false, mayHaveRun: true });
      expect(treeKill).toHaveBeenCalledTimes(1);
      expect(child.kill).not.toHaveBeenCalled();
      vi.advanceTimersByTime(LEADWRIGHT_KILL_FALLBACK_MS);
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    } finally {
      vi.useRealTimers();
    }
  });

  // @covers FR-01.70
  it("decodes a multi-byte character split across two output chunks", async () => {
    const child = fakeChild();
    const bytes = Buffer.from(JSON.stringify({ name: "Gr\u00fc\u00dfe" }), "utf-8");
    const cut = bytes.indexOf(0xc3) + 1;
    setImmediate(() => {
      child.stdout.emit("data", bytes.subarray(0, cut));
      child.stdout.emit("data", bytes.subarray(cut));
      child.emit("close", 0, null);
    });
    const run = await runLeadwrightProcess({ command: "node", args: [], cwd: "." }, "x", { spawn: (() => child) as never });
    expect(run.ran && JSON.parse(run.stdout).name).toBe("Gr\u00fc\u00dfe");
  });
});

describe("operator transport failure", () => {
  // @covers FR-01.70
  it("scrubs the secret from the logged reason when the child echoes its input to stderr", async () => {
    const { spawn } = scriptedSpawn([contractReply(), { stdout: "", code: 1 }]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "create", "p"], {
      spawn: ((cmd: string, args: string[], opts: Record<string, unknown>) => {
        const child = (spawn as unknown as (c: string, a: string[], o: Record<string, unknown>) => ReturnType<typeof fakeChild>)(cmd, args, opts);
        child.stdin.on("data", (chunk: Buffer) => child.stderr.emit("data", Buffer.from(`could not parse ${chunk.toString("utf-8")}`)));
        return child;
      }) as never,
      secretDeps,
    });
    expect(outcome.kind).toBe("transport_failed");
    expect(JSON.stringify(outcome)).not.toContain(SECRET);
    leadwrightCliHttp(outcome);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(SECRET);
    warn.mockRestore();
  });
});

describe("a generic failed refusal", () => {
  // @covers FR-01.70
  it.each([
    ["omits applied", {}, null, true],
    ["says applied: true", { applied: true }, true, false],
    ["says applied: false", { applied: false }, false, false],
  ])("when the reply %s, the browser gets applied %s and outcomeUnknown accordingly", async (_n, extra, applied, unknown) => {
    const { spawn } = scriptedSpawn([{ stdout: refusal("failed", extra), code: 1 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "create", "p"], { spawn: spawn as never });
    expect(leadwrightCliHttp(outcome).body).toMatchObject({ error: "leadwright_failed", applied, outcomeUnknown: unknown });
  });

  // @covers FR-01.70
  it("a code that disagrees with the exit is failed with an unknown outcome", async () => {
    const { spawn } = scriptedSpawn([{ stdout: refusal("denied"), code: 4 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "create", "p"], { spawn: spawn as never });
    expect(leadwrightCliHttp(outcome).body).toMatchObject({ applied: null, outcomeUnknown: true });
  });

  // @covers FR-01.70
  it("scrubs a secret that straddles the 500-character cut of a logged stderr", async () => {
    const { spawn } = scriptedSpawn([contractReply(), { stdout: "", code: 1 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "create", "p"], {
      spawn: ((cmd: string, args: string[], opts: Record<string, unknown>) => {
        const child = (spawn as unknown as (c: string, a: string[], o: Record<string, unknown>) => ReturnType<typeof fakeChild>)(cmd, args, opts);
        child.stderr.emit("data", Buffer.from(`${"x".repeat(480)}${SECRET} tail`));
        return child;
      }) as never,
      secretDeps,
    });
    expect(outcome.kind === "transport_failed" && outcome.reason).not.toContain(SECRET.slice(0, 10));
  });
});
