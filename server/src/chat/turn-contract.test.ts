/* The turn port's contract with the core (tools/sw_usage.py RunnerReply). */
import { spawn } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { fakeSpawn } from "./chat-fake-child.js";
import { runTurn } from "./turn-runner.js";
import { outcomeLine, outputLine, parseTurnRequest, type TurnOutcome, type TurnRequest } from "./turn-wire.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const wire = {
  type: "request", client: "claude", folder: "f", session: null, prompt: "p", model: "m", deadline_seconds: 5,
  permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] },
};
const outcome: TurnOutcome = { ok: false, subtype: "success", sessionId: SESSION, usage: null, failure: "no", notTaken: [], declined: [] };

describe("turn port contract", () => {
  it("keeps of env only the finalize token and ignores message_ids", () => {
    const parsed = parseTurnRequest({ ...wire, message_ids: ["a"], env: { SW_RUNNER_FINALIZE: "t", SW_AUTHOR_CHANGE: "x", SW_OTHER: "y" } });
    expect((parsed as TurnRequest).env).toEqual({ SW_RUNNER_FINALIZE: "t" });
  });

  it("never pairs a failed step with subtype success, nor an ok one with a failure", () => {
    expect(outcomeLine(outcome)).toMatchObject({ ok: false, subtype: null, failure: "no" });
    expect(outcomeLine({ ...outcome, subtype: "error_max_turns", failure: "" })).toMatchObject({ subtype: "error_max_turns", failure: "the step failed" });
    expect(outcomeLine({ ...outcome, ok: true, failure: null })).toMatchObject({ ok: true, subtype: "success", failure: null });
  });

  it("keeps every line under the core's 1 MiB", () => {
    const huge = String.fromCharCode(1).repeat(2_000_000);
    const lines = [
      outputLine({ kind: "text", text: huge }),
      outputLine({ kind: "tool", name: huge }),
      outcomeLine({ ...outcome, failure: huge, declined: Array.from({ length: 5000 }, () => "n".repeat(5000)) }),
    ];
    for (const line of lines) expect(JSON.stringify(line).length).toBeLessThan(1_048_575);
  });

  it("reports the author's texts and tool names, after the start and never an input or result", async () => {
    const fake = fakeSpawn();
    const seen: unknown[] = [];
    const handle = runTurn({ ...(parseTurnRequest(wire) as TurnRequest), folder: process.cwd(), session: SESSION }, {
      spawn: fake.spawn, cli: { file: path.resolve("claude"), prefix: [] }, env: { PATH: "x" },
      onStarted: () => seen.push("started"), onOutput: (o) => seen.push(o),
    });
    const child = fake.children[0];
    child.line({ type: "system", subtype: "init", model: "m", permissionMode: "dontAsk", session_id: SESSION });
    child.line({ type: "assistant", session_id: SESSION, message: { role: "assistant", content: [{ type: "thinking", thinking: "hidden" }, { type: "text", text: "hello" }] } });
    child.line({ type: "assistant", session_id: SESSION, message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "secret" } }] } });
    child.line({ type: "user", session_id: SESSION, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "secret" }] } });
    expect(seen).toEqual(["started", { kind: "text", text: "hello" }, { kind: "tool", name: "Read" }]);
    child.line({ type: "result", subtype: "success", is_error: false, session_id: SESSION, usage: { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } });
    child.stdout.end();
    child.emitExit(0);
    await expect(handle.done).resolves.toMatchObject({ ok: true });
  });

  it("the runner program names in taken and not_taken only ids of message_ids", async () => {
    const lines = [{ type: "started", session: SESSION }, { type: "taken", id: "other" }, { type: "taken", id: "a" }, outcomeLine({ ...outcome, subtype: null })];
    const server = http.createServer((req, res) => {
      if (req.url?.endsWith("/input")) return void res.end("{}");
      res.writeHead(200, { "x-sw-turn-id": "t" });
      setTimeout(() => res.end(lines.map((l) => `${JSON.stringify(l)}\n`).join("")), 300);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const env = { ...process.env, SHIPWRIGHT_TURN_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, SHIPWRIGHT_TURN_CHANGE: "c", SHIPWRIGHT_TURN_SECRET: "s" };
    const child = spawn(process.execPath, [fileURLToPath(new URL("./turn-runner-main.mjs", import.meta.url))], { env });
    let out = "";
    child.stdout.on("data", (d: Buffer) => { out += String(d); });
    child.stdin.write(`${JSON.stringify({ ...wire, message_ids: ["a", "b"] })}\n`);
    for (const id of ["b", "unlisted"]) child.stdin.write(`${JSON.stringify({ type: "input", id, payload: "x" })}\n`);
    await new Promise((resolve) => child.on("close", resolve));
    server.close();
    const got = out.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(got.filter((l) => l.type === "taken")).toEqual([{ type: "taken", id: "a" }]);
    expect(got.at(-1)).toMatchObject({ type: "outcome", not_taken: ["b"] });
  });
});
