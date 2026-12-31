import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { fakeSpawn } from "./chat-fake-child.js";
import { CORE_PERMISSIONS, runTurn } from "./turn-runner.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const init = { type: "system", subtype: "init", model: "m", permissionMode: "dontAsk", session_id: SESSION };
const result = { type: "result", subtype: "success", is_error: false, session_id: SESSION, usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 } };
const tick = () => new Promise((r) => setTimeout(r, 10));

function start() {
  const fake = fakeSpawn();
  const handle = runTurn(
    { client: "claude", folder: mkdtempSync(path.join(os.tmpdir(), "turn-")), session: SESSION, prompt: "p", model: "m", permissions: CORE_PERMISSIONS, deadlineMs: 5000 },
    { spawn: fake.spawn, cli: { file: "claude", prefix: [] }, env: { ANTHROPIC_API_KEY: "x", CLAUDE_CODE_USE_BEDROCK: "1", KEEP: "1" } },
  );
  const child = fake.children[0];
  const leave = async (code = 0) => { await tick(); child.stdout.end(); child.emitExit(code); return handle.done; };
  return { handle, child, leave, call: fake.calls[0] };
}

describe("turn runner", () => {
  it("returns one result with session id and the core's usage, stripped environment", async () => {
    const t = start();
    t.child.line(init);
    t.child.line(result);
    await expect(t.leave()).resolves.toMatchObject({ ok: true, sessionId: SESSION, usage: { input: 6, cachedInput: 3, output: 4 } });
    expect(Object.keys(t.call.opts.env).filter((k) => /^(ANTHROPIC_|CLAUDE_CODE_USE_)/.test(k))).toEqual([]);
    expect(t.call.argv).toEqual(expect.arrayContaining(["dontAsk", "stdio", "--strict-mcp-config", SESSION]));
  });

  it("declines a permission request at once and refuses a later approval", async () => {
    const t = start();
    t.child.line(init);
    t.child.line({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "curl x" } } });
    await tick();
    expect(t.child.sent.at(-1)).toMatchObject({ type: "control_response", response: { request_id: "r1", response: { behavior: "deny" } } });
    t.child.line(result);
    await expect(t.leave()).resolves.toMatchObject({ ok: true, declined: ["Bash"] });
  });

  it.each([
    ["damaged line", ["{oops"]],
    ["second start", [init]],
    ["second result", [result, result]],
    ["foreign session id", [{ type: "system", subtype: "status", session_id: "other" }]],
  ])("fails on %s", async (why, lines) => {
    const t = start();
    t.child.line(init);
    for (const line of lines) t.child.line(line);
    await expect(t.leave()).resolves.toMatchObject({ ok: false, failure: why });
  });

  it("reports a message the client never started on and ends the process at the result", async () => {
    const t = start();
    t.child.line(init);
    await tick();
    expect(t.handle.say("late")).toBe(true);
    t.child.line(result);
    await tick();
    expect(t.child.killed).toBe(true);
    await expect(t.handle.done).resolves.toMatchObject({ ok: true, undelivered: ["late"] });
  });
});
