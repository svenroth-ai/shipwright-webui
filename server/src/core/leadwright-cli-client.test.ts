/*
 * leadwright-cli-client.test.ts — the Leadwright CLI client (assistant-sessions
 * WU B2): invocation, stdin framing of the operator secret, exit codes
 * respected and mapped to HTTP, contract version refused when it differs.
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";

import {
  LEADWRIGHT_CLI_CONTRACT_VERSION,
  leadwrightCliHttp,
  runLeadwrightCli,
  runLeadwrightOperatorCli,
  type LeadwrightCliOutcome,
} from "./leadwright-cli-client.js";
import { fakeChild, type FakeChild } from "./leadwright-process.test-fixtures.js";

const CHECKOUT = path.join("C:", "lw-checkout");
const SECRET = "A".repeat(20) + "b".repeat(20) + "_-9";

interface Scripted {
  stdout: unknown;
  code: number | null;
}

/** A spawn fake that answers each call with the next scripted reply and records argv, options and stdin. */
function scriptedSpawn(replies: Scripted[]) {
  const calls: Array<{ command: string; args: string[]; options: Record<string, unknown>; stdin: string; child: FakeChild }> = [];
  const spawn = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
    const child = fakeChild();
    const call = { command, args, options, stdin: "", child };
    calls.push(call);
    child.stdin.on("data", (chunk: Buffer) => {
      call.stdin += chunk.toString("utf-8");
    });
    const reply = replies.shift() ?? { stdout: "", code: 1 };
    setImmediate(() => {
      const text = typeof reply.stdout === "string" ? reply.stdout : JSON.stringify(reply.stdout);
      if (text) child.stdout.emit("data", Buffer.from(text));
      child.emit("close", reply.code, null);
    });
    return child;
  });
  return { spawn, calls };
}

const contractReply = (version = LEADWRIGHT_CLI_CONTRACT_VERSION): Scripted => ({
  stdout: { contractVersion: version, ok: true, command: "contract", secretsContractVersion: 2, commands: [] },
  code: 0,
});
const refusal = (code: string, extra: Record<string, unknown> = {}) => ({
  contractVersion: LEADWRIGHT_CLI_CONTRACT_VERSION,
  ok: false,
  command: "state update",
  error: { code, message: `refused: ${code}`, ...extra },
});
const secretDeps = { readFileSync: () => `${SECRET}\n`, existsSync: () => false, homedir: () => path.join("C:", "home"), env: {} };

describe("runLeadwrightCli — invocation", () => {
  // @covers FR-01.71
  it("runs `node <checkout>/bin/leadwright.mjs <command>` with windowsHide and no shell, stdin closed without --stdin", async () => {
    const { spawn, calls } = scriptedSpawn([{ stdout: { contractVersion: 1, ok: true, command: "state list", assistants: {} }, code: 0 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "list"], { spawn: spawn as never, nodePath: "node.exe" });
    expect(outcome.kind).toBe("ok");
    expect(calls[0].command).toBe("node.exe");
    expect(calls[0].args).toEqual([path.join(CHECKOUT, "bin", "leadwright.mjs"), "state", "list"]);
    expect(calls[0].options).toMatchObject({ cwd: CHECKOUT, windowsHide: true, shell: false });
    expect(calls[0].stdin).toBe("");
  });

  it("fails closed without a configured checkout and spawns nothing", async () => {
    const spawn = vi.fn();
    const outcome = await runLeadwrightCli(undefined, ["state", "list"], { spawn: spawn as never });
    expect(outcome).toEqual({ kind: "not_configured" });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 503, body: { error: "leadwright_not_configured" } });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("sends an input object as ONE JSON object on stdin, with --stdin appended", async () => {
    const { spawn, calls } = scriptedSpawn([{ stdout: { contractVersion: 1, ok: true, command: "state update" }, code: 0 }]);
    await runLeadwrightCli(CHECKOUT, ["state", "update", "planner", "--if-match", "3"], {
      spawn: spawn as never,
      input: { change: { name: "Planner" } },
    });
    expect(calls[0].args.slice(-1)).toEqual(["--stdin"]);
    expect(JSON.parse(calls[0].stdin)).toEqual({ change: { name: "Planner" } });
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

  it("an undocumented exit code (or a kill) reads as failed, never as success", async () => {
    expect(leadwrightCliHttp(await outcomeFor(42, refusal("something-new"))).status).toBe(502);
    expect(await outcomeFor(null, refusal("failed"))).toMatchObject({ kind: "refused", exit: "failed" });
  });

  // @covers FR-01.71
  it("a reply that disagrees with its exit code is not believed (ok:true under exit 4, ok:false under exit 0)", async () => {
    const okUnderConflict = await outcomeFor(4, { contractVersion: 1, ok: true, command: "state update" });
    expect(okUnderConflict.kind).toBe("transport_failed");
    const refusalUnderZero = await outcomeFor(0, refusal("conflict"));
    expect(refusalUnderZero.kind).toBe("transport_failed");
    expect(leadwrightCliHttp(refusalUnderZero).status).toBe(502);
  });

  it("no JSON reply is a transport failure naming the exit code", async () => {
    const outcome = await outcomeFor(1, "Error: cannot find module tsx");
    expect(outcome).toMatchObject({ kind: "transport_failed" });
    expect((outcome as { reason: string }).reason).toContain("exit 1");
  });

  // @covers FR-01.71
  it("a reply of another contract version is refused as a contract mismatch, whatever its exit code", async () => {
    const outcome = await outcomeFor(0, { contractVersion: 2, ok: true, command: "state list" });
    expect(outcome).toEqual({ kind: "contract_mismatch", expected: 1, actual: 2 });
    expect(leadwrightCliHttp(outcome).status).toBe(502);
  });
});

describe("runLeadwrightOperatorCli — the operator secret", () => {
  // @covers FR-01.71
  it("checks the contract first, then passes the secret on stdin only: never in argv, never in the child's environment", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(), { stdout: { contractVersion: 1, ok: true, command: "state set-status" }, code: 0 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "inactive"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(outcome.kind).toBe("ok");
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["state", "set-status", "planner", "inactive", "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    for (const call of calls) {
      expect(call.args.join(" ")).not.toContain(SECRET);
      // No env option: the child inherits the server's environment, which never holds the secret.
      expect(call.options.env).toBeUndefined();
    }
    expect(JSON.stringify(process.env)).not.toContain(SECRET);
    expect(calls[0].stdin).toBe("");
  });

  it("merges the command's own input with the secret into the one stdin object", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(), { stdout: { contractVersion: 1, ok: true, command: "state create" }, code: 0 }]);
    await runLeadwrightOperatorCli(CHECKOUT, ["state", "create", "planner"], {
      spawn: spawn as never,
      secretDeps,
      input: { record: { name: "Planner" } },
    });
    expect(JSON.parse(calls[1].stdin)).toEqual({ record: { name: "Planner" }, operatorSecret: SECRET });
  });

  // @covers FR-01.71
  it("a CLI of another contract version is refused before the operator command runs", async () => {
    const { spawn, calls } = scriptedSpawn([contractReply(2)]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "active"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(outcome).toEqual({ kind: "contract_mismatch", expected: 1, actual: 2 });
    expect(calls).toHaveLength(1);
  });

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

  it("denied by the CLI (a wrong secret) is 403", async () => {
    const { spawn } = scriptedSpawn([contractReply(), { stdout: refusal("denied", { credential: "mismatch" }), code: 5 }]);
    const outcome = await runLeadwrightOperatorCli(CHECKOUT, ["state", "set-status", "planner", "active"], {
      spawn: spawn as never,
      secretDeps,
    });
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 403, body: { error: "denied", message: "refused: denied" } });
  });
});
