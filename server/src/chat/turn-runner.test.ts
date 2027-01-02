import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { fakeSpawn } from "./chat-fake-child.js";
import { PLAIN_TEXT_MARK } from "./turn-rules.js";
import { runTurn, type TurnOptions } from "./turn-runner.js";
import { parseTurnRequest, type TurnRequest } from "./turn-wire.js";

const CLIENT = path.resolve("claude");
const SESSION = "11111111-2222-4333-8444-555555555555";
const init = { type: "system", subtype: "init", model: "m", permissionMode: "dontAsk", session_id: SESSION };
const result = { type: "result", subtype: "success", is_error: false, session_id: SESSION, usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 } };
const tick = () => new Promise((r) => setTimeout(r, 10));
const wire = { type: "request", client: "claude", folder: "/f", session: SESSION, prompt: "p", model: "m", permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] }, deadline_seconds: 5 };

function start(options: TurnOptions = {}, over: Partial<TurnRequest> = {}) {
  const fake = fakeSpawn();
  const folder = over.folder ?? mkdtempSync(path.join(os.tmpdir(), "turn-"));
  const request = { ...(parseTurnRequest(wire) as TurnRequest), folder, env: { SW_AUTHOR_CHANGE: "c1" }, ...over };
  const env = { ANTHROPIC_API_KEY: "x", CLAUDE_CODE_USE_BEDROCK: "1", SHIPWRIGHT_TURN_SECRET: "s", PATH: "x" };
  const handle = runTurn(request, { spawn: fake.spawn, cli: { file: CLIENT, prefix: [] }, env, ...options });
  const child = () => fake.children[0];
  const lines = async (...all: unknown[]) => { for (const l of all) child().line(l); await tick(); };
  const leave = async (code = 0) => { await tick(); child().stdout.end(); child().emitExit(code); return handle.done; };
  /** The message id the engine gave the n-th user line it wrote. */
  const uuid = (n: number) => child().sent.filter((m) => m.type === "user")[n].uuid as string;
  const started = (n: number) => ({ type: "command_lifecycle", state: "started", command_uuid: uuid(n), session_id: SESSION });
  return { handle, child, lines, leave, started, fake };
}

describe("turn runner", () => {
  it("refuses a client program that is not an absolute path", async () => {
    const t = start({ cli: { file: "claude", prefix: [] } });
    await expect(t.handle.done).resolves.toMatchObject({ ok: false, failure: "the client's program is not an absolute path" });
    expect(t.fake.calls).toEqual([]);
  });

  it("returns one outcome with session id and the core's usage, in the core's environment", async () => {
    const t = start();
    await t.lines(init, result);
    await expect(t.leave()).resolves.toMatchObject({ ok: true, sessionId: SESSION, usage: { input: 6, cachedInput: 3, output: 4 }, notTaken: [] });
    const { env } = t.fake.calls[0].opts;
    expect(Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE_CODE_USE_|SHIPWRIGHT_TURN_)/.test(k))).toEqual([]);
    expect(env).toMatchObject({ SW_AUTHOR_CHANGE: "c1", CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", CLAUDE_CODE_DISABLE_CRON: "1", GIT_TERMINAL_PROMPT: "0", NoDefaultCurrentDirectoryInExePath: "1" });
    expect(t.fake.calls[0].argv).toEqual(expect.arrayContaining(["dontAsk", "stdio", "--strict-mcp-config", "--resume", SESSION]));
  });

  // @covers FR-01.86
  it("interrupts a working step as a confirmed end, and leaves one that has its result", async () => {
    const t = start();
    await t.lines(init);
    expect(t.handle.interrupt("stopped by the operator")).toBe(true);
    const outcome = await t.handle.done;
    expect(outcome).toMatchObject({ ok: false, failure: "stopped by the operator", sessionId: SESSION });
    expect(outcome).not.toHaveProperty("mayStillRun");
    expect(t.child().killed).toBe(true);

    const done = start();
    await done.lines(init, result);
    expect(done.handle.interrupt("stopped by the operator")).toBe(false);
    await expect(done.leave()).resolves.toMatchObject({ ok: true });
  });

  it("runs a late input in the client's follow-on turn and sums the usage", async () => {
    const taken: string[] = [];
    const t = start({ onTaken: (id) => taken.push(id) });
    await t.lines(init);
    expect(t.handle.say("m1", "one more thing")).toBe(true);
    await t.lines(result);
    expect(t.child().stdin.writableEnded).toBe(false); // the client is not told to leave yet
    await t.lines(t.started(1), init, result);
    expect(taken).toEqual(["m1"]);
    expect(t.handle.say("m2", "too late")).toBe(false);
    expect(t.child().sent.filter((m) => m.type === "user")).toHaveLength(2); // the refused one never reaches the client
    await expect(t.leave()).resolves.toMatchObject({ ok: true, usage: { input: 12, cachedInput: 6, output: 8 }, notTaken: [] });
  });

  // @covers FR-01.86
  it("fails when the start line of a follow-on turn names another model", async () => {
    const t = start();
    await t.lines({ ...init, model: "claude-sonnet-5-5" });
    t.handle.say("m1", "one more thing");
    await t.lines(result, t.started(1), { ...init, model: "claude-opus-5-5" });
    await expect(t.leave()).resolves.toMatchObject({ ok: false, failure: "The step's client reported the model sonnet and then ran opus, so the step is stopped." });
  });

  it("takes an input up inside the running turn", async () => {
    const t = start();
    await t.lines(init);
    t.handle.say("m1", "also this");
    await t.lines(t.started(1), result);
    await expect(t.leave()).resolves.toMatchObject({ ok: true, notTaken: [] });
  });

  it("gives up on a follow-on turn that never starts and reports the input", async () => {
    const t = start({ followOnMs: 20 });
    await t.lines(init);
    t.handle.say("m1", "late");
    await t.lines(result);
    await expect(t.handle.done).resolves.toMatchObject({ ok: true, notTaken: ["m1"] });
    expect(t.child().killed).toBe(true);
  });

  it("gives the prompt and every input to the client as plain text, with commands off", async () => {
    const t = start({}, { prompt: "/wide" });
    await t.lines(init);
    for (const [n, text] of ["/model opus", "  /wide now", "!ls", "plain /model"].entries()) expect(t.handle.say(`i${n}`, text)).toBe(true);
    const written = t.child().sent.filter((m) => m.type === "user").map((m) => (m.message as { content: string }).content);
    expect(written).toEqual([`${PLAIN_TEXT_MARK}\n/wide`, `${PLAIN_TEXT_MARK}\n/model opus`, `${PLAIN_TEXT_MARK}\n  /wide now`, `${PLAIN_TEXT_MARK}\n!ls`, "plain /model"]);
    expect(t.fake.calls[0].argv).toContain("--disable-slash-commands");
    await t.handle.stop();
  });

  it("runs the client under the guard", async () => {
    const t = start();
    expect(path.isAbsolute(t.fake.calls[0].file)).toBe(true);
    expect(t.fake.calls[0].argv.slice(0, 4)).toEqual(["-I", expect.stringContaining("turn-guard.py"), String(process.pid), CLIENT]);
    await t.handle.stop();
  });

  it("fails when an input was taken and never answered", async () => {
    const t = start({ followOnMs: 20 });
    await t.lines(init);
    t.handle.say("m1", "late");
    await t.lines(result, t.started(1));
    await expect(t.handle.done).resolves.toMatchObject({ ok: false, failure: "an input was taken and never answered" });
  });

  it("reports nothing as taken after a failure", async () => {
    const taken: string[] = [];
    const t = start({ onTaken: (id) => taken.push(id) });
    await t.lines(init);
    t.handle.say("m1", "more");
    const line = t.started(1);
    await t.lines("{oops", line);
    await expect(t.leave()).resolves.toMatchObject({ ok: false, notTaken: ["m1"] });
    expect(taken).toEqual([]);
  });

  it("checks the mode on every line that names one, and needs usage", async () => {
    const a = start();
    await a.lines(init, { type: "system", subtype: "status", session_id: SESSION, permissionMode: "acceptEdits" });
    await expect(a.handle.done).resolves.toMatchObject({ ok: false, failure: "client runs in mode acceptEdits" });
    const b = start();
    await b.lines(init, { ...result, usage: undefined });
    await expect(b.leave()).resolves.toMatchObject({ ok: false, failure: "the client reported no usage" });
  });

  it("survives a request that arrives after the client's input was closed", async () => {
    const t = start();
    await t.lines(init, result);
    await t.lines({ type: "control_request", request_id: "r9", request: { subtype: "can_use_tool", tool_name: "Bash", input: {} } });
    await expect(t.leave()).resolves.toMatchObject({ ok: true, declined: ["Bash"] });
  });

  it("says the process may still run when the guard reports processes left", async () => {
    const t = start();
    await t.lines(init, result);
    await expect(t.leave(113)).resolves.toMatchObject({ ok: false, mayStillRun: true });
  });

  it.runIf(process.platform === "linux")("says so too when the guard itself was killed", async () => {
    const t = start();
    t.child().pid = 999_999_999;
    await t.lines(init, result);
    t.child().stdout.end();
    t.child().emitExit(null, "SIGKILL");
    await expect(t.handle.done).resolves.toMatchObject({ ok: false, mayStillRun: true });
  });

  it("retries the kill and says when the process may still run", async () => {
    const t = start({ killRetryMs: 5 });
    let tries = 0;
    t.child().kill = () => { tries++; return true; };
    await t.lines(init);
    await expect(t.handle.stop()).resolves.toMatchObject({ ok: false, mayStillRun: true, failure: expect.stringContaining("may still be running") });
    expect(tries).toBeGreaterThanOrEqual(5);
    t.child().emitExit(null, "SIGKILL");
  });

  it("declines a request over stdio at once, and it cannot be decided again", async () => {
    const t = start();
    await t.lines(init, { type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "curl x" } } });
    expect(t.child().sent.at(-1)).toMatchObject({ type: "control_response", response: { request_id: "r1", response: { behavior: "deny" } } });
    await t.lines(result);
    await expect(t.leave()).resolves.toMatchObject({ ok: true, declined: ["Bash"] });
  });

  it.each([
    ["damaged line", ["{oops"]],
    ["second start", [init]],
    ["second start", [result, init]],
    ["second result", [result, result]],
    ["foreign session id", [{ type: "system", subtype: "status", session_id: "other" }]],
  ])("fails on %s", async (why, extra) => {
    const t = start();
    await t.lines(init, ...extra);
    await expect(t.leave()).resolves.toMatchObject({ ok: false, failure: why });
  });

  it("fails on a failed result, an exit code and a passed deadline", async () => {
    const a = start();
    await a.lines(init, { ...result, subtype: "error_max_turns", is_error: true });
    await expect(a.handle.done).resolves.toMatchObject({ ok: false, subtype: "error_max_turns" });
    const b = start();
    await b.lines(init, result);
    await expect(b.leave(1)).resolves.toMatchObject({ ok: false, failure: "client exited with 1" });
    const c = start({}, { deadlineMs: 20 });
    await expect(c.handle.done).resolves.toMatchObject({ ok: false, failure: "deadline passed" });
  });

  it("stop ends the client", async () => {
    const t = start();
    await t.lines(init);
    await expect(t.handle.stop()).resolves.toMatchObject({ ok: false, failure: "stopped by the caller" });
    expect(t.child().killed).toBe(true);
  });

  it("refuses a folder with client settings, as the core does", async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), "turn-"));
    mkdirSync(path.join(folder, ".claude"));
    writeFileSync(path.join(folder, ".claude", "settings.local.json"), "{}");
    const t = start({}, { folder });
    await expect(t.handle.done).resolves.toMatchObject({ ok: false, failure: expect.stringContaining(".claude/settings.local.json") });
    expect(t.fake.calls).toEqual([]);
  });

  it("refuses a request that could read as a flag or reach beyond SW_ variables", () => {
    for (const bad of [{ model: "--x" }, { session: "--resume" }, { env: { PATH: "/tmp" } }, { permissions: { ...wire.permissions, allowed: ["--dangerously-skip-permissions"] } }, { client: "codex" }])
      expect(typeof parseTurnRequest({ ...wire, ...bad })).toBe("string");
  });
});

describe("a step of a core that takes every model names them however it ends", () => {
  const sonnet = { ...init, model: "claude-sonnet-5-5" };
  const opus = { type: "assistant", session_id: SESSION, message: { model: "claude-opus-5-5", content: [] } };
  const yes = () => Promise.resolve({ outcomeModels: true, modelLines: true });
  const never = () => new Promise<never>(() => undefined);

  // @covers FR-01.86
  it("also one first seen in a line that came after the stop or the failure", async () => {
    for (const end of [(t: ReturnType<typeof start>) => void t.handle.stop(), (t: ReturnType<typeof start>) => t.child().line("not json")]) {
      const t = start({ modelCapabilities: yes() });
      await t.lines(sonnet);
      end(t);
      await t.lines(opus);
      await expect(t.leave()).resolves.toMatchObject({ ok: false, models: ["sonnet", "opus"] });
    }
  });

  // @covers FR-01.86
  it("ends a minute before the core's deadline", async () => {
    vi.useFakeTimers();
    try {
      const t = start({ modelCapabilities: yes() }, { deadlineMs: 1_800_000 });
      await vi.advanceTimersByTimeAsync(0);
      t.child().line(sonnet);
      t.child().line(opus);
      await vi.advanceTimersByTimeAsync(1_739_000);
      expect(t.child().killed).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(t.child().killed).toBe(true);
      t.child().stdout.end();
      t.child().emitExit(1);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(t.handle.done).resolves.toMatchObject({ ok: false, failure: "deadline passed", models: ["sonnet", "opus"] });
    } finally {
      vi.useRealTimers();
    }
  });

  // @covers FR-01.86
  it("has its outcome before a short deadline of the core, also where the client does not end", async () => {
    vi.useFakeTimers();
    try {
      const t = start({}, { deadlineMs: 20_000 });
      t.child().kill = () => true; // a client that cannot be ended
      let ended = false;
      void t.handle.done.then(() => { ended = true; });
      await vi.advanceTimersByTimeAsync(18_000);
      expect(ended).toBe(true);
      await expect(t.handle.done).resolves.toMatchObject({ ok: false, mayStillRun: true });
    } finally {
      vi.useRealTimers();
    }
  });

  // @covers FR-01.86
  it("does not wait for an answer that is not there", async () => {
    const t = start({ modelCapabilities: never() });
    await t.lines(sonnet, result);
    const outcome = await t.leave();
    expect(outcome).toMatchObject({ ok: true });
    expect(outcome).not.toHaveProperty("models");
  });
});
