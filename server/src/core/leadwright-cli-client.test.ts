/*
 * leadwright-cli-client.test.ts — the Leadwright CLI client (assistant-sessions
 * WU B2): invocation, stdin framing of the operator secret, exit codes
 * respected and mapped to HTTP, contract version refused when it differs.
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";

import {
  leadwrightCliHttp,
  runLeadwrightCli,
  runLeadwrightOperatorCli,
  type LeadwrightCliOutcome,
} from "./leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps } from "./leadwright-cli-client.test-fixtures.js";


describe("runLeadwrightCli — invocation", () => {
  // @covers FR-01.71
  it("runs `node <checkout>/bin/leadwright.mjs <command>` with windowsHide and no shell, stdin closed without --stdin", async () => {
    const { spawn, calls } = scriptedSpawn([{ stdout: { contractVersion: 2, ok: true, command: "state list", assistants: {} }, code: 0 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "list"], { spawn: spawn as never, nodePath: "node.exe" });
    expect(outcome.kind).toBe("ok");
    expect(calls[0].command).toBe("node.exe");
    expect(calls[0].args).toEqual([path.join(CHECKOUT, "bin", "leadwright.mjs"), "state", "list"]);
    expect(calls[0].options).toMatchObject({ cwd: CHECKOUT, windowsHide: true, shell: false });
    expect(calls[0].stdin).toBe("");
  });

  // @covers FR-01.70
  it("fails closed without a configured checkout and spawns nothing", async () => {
    const spawn = vi.fn();
    const outcome = await runLeadwrightCli(undefined, ["state", "list"], { spawn: spawn as never });
    expect(outcome).toEqual({ kind: "not_configured" });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 503, body: { error: "leadwright_not_configured" } });
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.70
  it("sends an input object as ONE JSON object on stdin, with --stdin appended", async () => {
    const { spawn, calls } = scriptedSpawn([{ stdout: { contractVersion: 2, ok: true, command: "state update" }, code: 0 }]);
    await runLeadwrightCli(CHECKOUT, ["state", "update", "planner", "--if-match", "3"], {
      spawn: spawn as never,
      input: { change: { name: "Planner" } },
    });
    expect(calls[0].args.slice(-1)).toEqual(["--stdin"]);
    expect(JSON.parse(calls[0].stdin)).toEqual({ change: { name: "Planner" } });
  });
});

describe("home layout handshake", () => {
  const home = path.resolve("synthetic-home");
  const options = { leadsRoot: path.join(home, ".leadwright"), configDeps: { homedir: () => home, existsSync: () => false } };

  it("refuses an old CLI before any access to new storage", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply()]);
    expect(await runLeadwrightCli(CHECKOUT, ["state", "list"], { ...options, spawn: spawn as never })).toMatchObject({ kind: "transport_failed", code: "command_unsupported", outcomeUnknown: false });
    expect(calls.map(call => call.args.slice(1))).toEqual([["contract"]]);
  });

  it("accepts layout-aware CLI and preserves the original one-shot command", async () => {
    const { spawn, calls } = scriptedSpawn([
      { stdout: { ...contractReply().stdout as object, homeLayoutVersion: 2 }, code: 0 },
      { stdout: { contractVersion: 2, ok: true, command: "state list", assistants: {} }, code: 0 },
    ]);
    expect(await runLeadwrightCli(CHECKOUT, ["state", "list"], { ...options, spawn: spawn as never })).toMatchObject({ kind: "ok" });
    expect(calls.map(call => call.args.slice(1))).toEqual([["contract"], ["state", "list"]]);
  });

  it("does not dispatch an operator write or secret to an old CLI", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply()]);
    expect(await runLeadwrightOperatorCli(CHECKOUT, ["state", "update", "planner"], { ...options, spawn: spawn as never, secretDeps })).toMatchObject({ kind: "transport_failed", code: "command_unsupported", outcomeUnknown: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].stdin).toBe("");
  });
});

describe("runLeadwrightCli — exit codes are respected and mapped to HTTP", () => {
  async function outcomeFor(code: number | null, stdout: unknown): Promise<LeadwrightCliOutcome> {
    const { spawn } = scriptedSpawn([{ stdout, code }]);
    return runLeadwrightCli(CHECKOUT, ["state", "update", "planner"], { spawn: spawn as never });
  }

  // @covers FR-01.71
  it("conflict (exit 4) with a valid reply is 412 carrying the current record", async () => {
    const current = { rev: 8, name: "Planner" };
    const outcome = await outcomeFor(4, refusal("conflict", { current }));
    expect(outcome).toMatchObject({ kind: "refused", exit: "conflict" });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 412, body: { error: "conflict", message: "refused: conflict", current } });
  });

  // @covers FR-01.71
  it.each([
    [5, "denied", 403, "denied"],
    [3, "validation", 422, "validation"],
    [6, "not-found", 404, "not_found"],
    [7, "invalid-state", 409, "invalid_state"],
    [8, "busy", 409, "busy"],
    [2, "usage", 500, "leadwright_usage"],
    [1, "failed", 502, "leadwright_failed"],
  ])("exit %i (%s) maps to HTTP %i", async (code, errorCode, status, httpError) => {
    const outcome = await outcomeFor(code, refusal(errorCode));
    const http = leadwrightCliHttp(outcome);
    expect(http.status).toBe(status);
    expect(http.body.error).toBe(httpError);
  });

  // @covers FR-01.70
  it("an undocumented exit code (or a kill) reads as failed, never as success", async () => {
    expect(leadwrightCliHttp(await outcomeFor(42, refusal("something-new"))).status).toBe(502);
    expect(await outcomeFor(null, refusal("failed"))).toMatchObject({ kind: "refused", exit: "failed" });
  });

  // @covers FR-01.71
  it("a reply that disagrees with its exit code is not believed (ok:true under exit 4, ok:false under exit 0)", async () => {
    const okUnderConflict = await outcomeFor(4, { contractVersion: 2, ok: true, command: "state update" });
    expect(okUnderConflict.kind).toBe("transport_failed");
    const refusalUnderZero = await outcomeFor(0, refusal("conflict"));
    expect(refusalUnderZero.kind).toBe("transport_failed");
    expect(leadwrightCliHttp(refusalUnderZero).status).toBe(502);
  });

  // @covers FR-01.70
  it("no JSON reply is a transport failure naming the exit code", async () => {
    const outcome = await outcomeFor(1, "Error: cannot find module tsx");
    expect(outcome).toMatchObject({ kind: "transport_failed" });
    expect((outcome as { reason: string }).reason).toContain("exit 1");
  });

  // @covers FR-01.71
  it("a reply of another contract version is refused as a contract mismatch, whatever its exit code", async () => {
    const outcome = await outcomeFor(0, { contractVersion: 1, ok: true, command: "state list" });
    expect(outcome).toEqual({ kind: "contract_mismatch", expected: 2, actual: 1 });
    expect(leadwrightCliHttp(outcome).status).toBe(502);
  });
});

describe("runLeadwrightOperatorCli — the operator secret", () => {
  // @covers FR-01.71
  it("checks the contract first, then passes the secret on stdin only: never in argv, never in the child's environment", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(), { stdout: { contractVersion: 2, ok: true, command: "state set-status" }, code: 0 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "inactive"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(outcome.kind).toBe("ok");
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["state", "set-status", "planner", "inactive", "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    for (const call of calls) {
      expect(call.args.join(" ")).not.toContain(SECRET);
      expect(JSON.stringify(call.options.env ?? {})).not.toContain(SECRET);
    }
    expect(JSON.stringify(process.env)).not.toContain(SECRET);
    expect(calls[0].stdin).toBe("");
  });

  // @covers FR-01.70
  it("merges the command's own input with the secret into the one stdin object", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(), { stdout: { contractVersion: 2, ok: true, command: "state create" }, code: 0 }]);
    await runLeadwrightOperatorCli(CHECKOUT, ["state", "create", "planner"], {
      spawn: spawn as never,
      secretDeps,
      input: { record: { name: "Planner" } },
    });
    expect(JSON.parse(calls[1].stdin)).toEqual({ record: { name: "Planner" }, operatorSecret: SECRET });
  });

  // @covers FR-01.71
  it("a CLI of another contract version is refused before the operator command runs", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(1)]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "active"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(outcome).toEqual({ kind: "contract_mismatch", expected: 2, actual: 1 });
    expect(calls).toHaveLength(1);
  });

  // @covers FR-01.70
  it("an unreadable secret refuses before the command runs (503), and the reason is named", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply()]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "active"], {
      spawn: spawn as never,
      secretDeps: { ...secretDeps, readFileSync: () => "not-a-secret" },
    });
    expect(outcome).toMatchObject({ kind: "secret_unavailable", reason: "malformed" });
    expect(leadwrightCliHttp(outcome).status).toBe(503);
    expect(calls).toHaveLength(1);
  });

  // @covers FR-01.70
  it("denied by the CLI (a wrong secret) is 403", async () => {
    const { spawn } = scriptedSpawn([contractReply(), { stdout: refusal("denied", { credential: "mismatch" }), code: 5 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "active"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 403, body: { error: "denied", message: "refused: denied" } });
  });
});

// @covers FR-01.84
it("only identifies genuine pre-options chat runtimes before sending an operator secret",async()=>{
  for(const marker of [{},{assistantChatOptionsVersion:2}]){
    const probe=scriptedSpawn([{stdout:{contractVersion:2,ok:true,command:"contract",secretsContractVersion:2,
      commands:["assistant chat --stdin"],assistantChatVersion:1,...marker},code:0}]);
    const result=await runLeadwrightOperatorCli(CHECKOUT,["assistant","chat"],{spawn:probe.spawn as never,secretDeps,
      requiredCommandUsage:"assistant chat --stdin",requiredAssistantChatVersion:1,requiredAssistantChatOptionsVersion:1});
    expect(result).toMatchObject({kind:"transport_failed",code:"command_unsupported",outcomeUnknown:false});
    expect("missingFeature" in result).toBe(!("assistantChatOptionsVersion" in marker));
    expect(probe.calls).toHaveLength(1);
  }
});

// @covers FR-01.84
it("requires the native creator feature and streams complete UTF-8 stderr lines without the operator secret", async () => {
  const old = scriptedSpawn([{ stdout:{contractVersion:2,ok:true,command:"contract",secretsContractVersion:2,commands:["skill creator --stdin"]},code:0 }]);
  expect(await runLeadwrightOperatorCli(CHECKOUT,["skill","creator"],{spawn:old.spawn as never,secretDeps,requiredCommandUsage:"skill creator --stdin",requiredCreatorChatVersion:1})).toMatchObject({kind:"transport_failed",code:"command_unsupported",outcomeUnknown:false});
  expect(old.calls).toHaveLength(1);
  const payload = Buffer.from("LW_CREATOR Grüezi " + SECRET + "\n");
  const split = payload.indexOf(Buffer.from("ü")) + 1;
  const fresh = scriptedSpawn([{ stdout:{contractVersion:2,ok:true,command:"contract",secretsContractVersion:2,commands:["skill creator --stdin"],creatorChatVersion:1},code:0,stderrChunks:[Buffer.from("do not emit the contract probe\n")] },
    { stdout:{contractVersion:2,ok:true,command:"skill creator"},code:0,stderrChunks:[payload.subarray(0,split),payload.subarray(split)] }]);
  const lines: string[]=[];
  expect(await runLeadwrightOperatorCli(CHECKOUT,["skill","creator"],{spawn:fresh.spawn as never,secretDeps,requiredCommandUsage:"skill creator --stdin",requiredCreatorChatVersion:1,onStderrLine:line=>lines.push(line)})).toMatchObject({kind:"ok"});
  expect(lines).toEqual(["LW_CREATOR Grüezi [operator secret]"]);
});
