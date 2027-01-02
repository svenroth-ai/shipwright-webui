/* A 2.0 step's model through the turn port: the chat's choice, else the WebUI's default, and what `started` reports. */
import { spawn as spawnProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { afterEach, describe, expect, it } from "vitest";

import { swStepModelCapabilities } from "../core/sw-capabilities.js";
import { loopbackUrl, SwTurnGrants } from "../core/sw-turn-grants.js";
import { harness } from "./chat-test-deps.js";
import { ChatManager } from "./chat-manager.js";
import type { ModelCapabilities } from "./turn-model-watch.js";
import { createSwTurnRoutes } from "./turn-routes.js";

const RUNNER = fileURLToPath(new URL("./turn-runner-main.mjs", import.meta.url));
const CHAT = "sw:proj:c1";
let server: ServerType | undefined;
afterEach(() => { server?.close(); });

async function port(defaultModel?: string, takes?: ModelCapabilities | Promise<ModelCapabilities | null>, known?: ModelCapabilities | null) {
  const h = harness();
  h.state.cli = { ok: true, file: path.resolve("claude"), prefix: [], version: null };
  const settings = { model: defaultModel };
  h.deps.chatDefaults = async () => ({ mode: "default", ...(settings.model ? { model: settings.model } : {}) });
  const manager = new ChatManager(h.deps);
  const grants = new SwTurnGrants();
  const modelCapabilities = takes === undefined ? undefined : async () => takes;
  const app = createSwTurnRoutes({ grants, manager, options: { env: { PATH: "x" } }, ...(modelCapabilities ? { modelCapabilities } : {}), ...(known !== undefined ? { knownModelCapabilities: () => known } : {}) });
  const url = await new Promise<string>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => resolve(loopbackUrl("127.0.0.1", info.port)));
  });
  grants.configure(url);
  const folder = path.join(mkdtempSync(path.join(os.tmpdir(), "run-")), "proj", "c1", "stamp");
  const env = grants.forRun("c1", h.cwd, folder, { SHIPWRIGHT_SW_TURN_RUNNER: "1" })!;
  const request = { type: "request", client: "claude", folder: h.cwd, session: null, prompt: "p", model: "sonnet", permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] }, deadline_seconds: 20 };
  return { h, manager, env, request, settings };
}

async function until<T>(read: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 1000; i++) {
    const v = read();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("timed out");
}

/** What the stub client prints after its start line: further lines, and fields of its result. */
interface Client { more?: Record<string, unknown>[]; result?: Record<string, unknown> }

/** One whole step whose client starts on `runs`; what the runner printed and the client's `--model`. */
async function step(p: Awaited<ReturnType<typeof port>>, runs: string, request: Record<string, unknown> = p.request, then: Client = {}) {
  const at = p.h.calls.length;
  const child = spawnProcess(process.execPath, [RUNNER], { env: { ...process.env, ...p.env }, stdio: ["pipe", "pipe", "pipe"] });
  const lines: Record<string, unknown>[] = [];
  createInterface({ input: child.stdout }).on("line", (l) => lines.push(JSON.parse(l) as Record<string, unknown>));
  const exit = new Promise<number | null>((resolve) => child.on("close", resolve));
  child.stdin.write(`${JSON.stringify(request)}\n`);
  const client = await until(() => p.h.children[at]);
  const { argv } = p.h.calls[at]!;
  const session = argv[argv.indexOf("--session-id") + 1];
  client.line({ type: "system", subtype: "init", model: runs, permissionMode: "dontAsk", session_id: session });
  for (const line of then.more ?? []) client.line({ ...line, session_id: session });
  client.line({ type: "result", subtype: "success", is_error: false, session_id: session, usage: USAGE, ...then.result });
  await until(() => client.stdin.writableEnded || client.killed);
  client.stdout.end();
  client.emitExit(0);
  await exit;
  return { lines, model: argv.includes("--model") ? argv[argv.indexOf("--model") + 1] : null };
}

const USAGE = { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
/** A model usage entry that counts what `usage` counts, and one that does not. */
const MAIN = { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
const OTHER = { inputTokens: 9, outputTokens: 40, cacheReadInputTokens: 0, cacheCreationInputTokens: 7 };
const answer = (model: string, parent?: string) => ({ type: "assistant", ...(parent ? { parent_tool_use_id: parent } : {}), message: { model, content: [{ type: "text", text: "ok" }] } });
const failed = (other: string) => ({ ok: false, failure: `The step's client reported the model sonnet and then ran ${other}, so the step is stopped.` });

describe("a step that runs another model than it reported", () => {
  // @covers FR-01.86
  it("fails on an assistant line of the main session, and not on a subagent's or the client's own", async () => {
    const p = await port();
    const other = await step(p, "claude-sonnet-5-5", p.request, { more: [answer("claude-sonnet-5-5"), answer("claude-opus-5-5")] });
    expect(other.lines[0]).toMatchObject({ type: "started", model: "sonnet" });
    expect(other.lines.at(-1)).toMatchObject(failed("opus"));
    const same = await step(p, "claude-sonnet-5-5", p.request, { more: [answer("claude-sonnet-5-5"), answer("claude-opus-5-5", "toolu_1"), answer("<synthetic>")] });
    expect(same.lines.at(-1)).toMatchObject({ ok: true });
  });

  // @covers FR-01.86
  it("fails where the result's usage names another model for the main session", async () => {
    const p = await port();
    // The reported model appears, but only as an auxiliary entry.
    const table = { "claude-sonnet-5-5": OTHER, "claude-opus-5-5": MAIN };
    expect((await step(p, "claude-sonnet-5-5", p.request, { result: { model_usage_since_last_result: table } })).lines.at(-1)).toMatchObject(failed("opus"));
    expect((await step(p, "claude-sonnet-5-5", p.request, { result: { modelUsage: { "claude-haiku-5-5": OTHER } } })).lines.at(-1)).toMatchObject(failed("haiku"));
  });

  // @covers FR-01.86
  it("counts where the main session's entry is the reported model, whatever else the usage lists", async () => {
    const p = await port();
    const table = { "claude-haiku-5-5": OTHER, "claude-sonnet-5-5[1m]": MAIN };
    const done = await step(p, "claude-sonnet-5-5", p.request, { result: { model_usage_since_last_result: table, modelUsage: { "claude-opus-5-5": MAIN } } });
    expect(done.lines.at(-1)).toMatchObject({ ok: true });
  });

  // @covers FR-01.86
  it("fails where the start line names an empty model, as where it names none", async () => {
    const p = await port();
    const empty = await step(p, "");
    expect(empty.lines.at(-1)).toMatchObject({ ok: false, failure: expect.stringContaining("init message") });
    expect(empty.lines[0]).not.toHaveProperty("model");
  });
});

/* The lines the runner program prints are what a core reads. */
describe("a step of a core that takes every model at once and in the outcome", () => {
  const BOTH = { outcomeModels: true, modelLines: true };
  const OUTCOME_ONLY = { outcomeModels: true, modelLines: false };
  const two = { more: [answer("claude-opus-5-5"), answer("claude-opus-5-5", "toolu_1")] };

  // @covers FR-01.86
  it("goes on with a second model, names it at once before anything of it, and both in its outcome", async () => {
    const p = await port(undefined, BOTH);
    const { lines } = await step(p, "claude-sonnet-5-5", p.request, two);
    const at = lines.findIndex((line) => line.type === "model");
    expect(lines[at]).toEqual({ type: "model", model: "opus" });
    expect(lines.filter((line) => line.type === "model")).toHaveLength(1);
    expect(at).toBeGreaterThan(lines.findIndex((line) => line.type === "started"));
    expect(at).toBeLessThan(lines.findIndex((line) => line.type === "output"));
    expect(lines.at(-1)).toMatchObject({ type: "outcome", ok: true, subtype: "success", models: ["sonnet", "opus"] });
  });

  // @covers FR-01.86
  it.each([
    ["takes models only in the outcome", OUTCOME_ONLY, ["sonnet", "opus"]],
    ["takes none", { outcomeModels: false, modelLines: false }, undefined],
    ["takes model lines and no list in the outcome", { outcomeModels: false, modelLines: true }, undefined],
    ["has not answered yet", new Promise<ModelCapabilities>(() => undefined), ["sonnet", "opus"]],
  ])("stops at a second model and writes no model line where the core %s", async (_what, takes, named) => {
    const p = await port(undefined, takes);
    const { lines } = await step(p, "claude-sonnet-5-5", p.request, two);
    expect(lines.filter((line) => line.type === "model")).toEqual([]);
    expect(lines.at(-1)).toMatchObject(failed("opus"));
    expect(lines.at(-1)!.models).toEqual(named);
  });

  // @covers FR-01.86
  it("stops at a second model where the read of the core fails, and names both in the outcome", async () => {
    const failing = swStepModelCapabilities("/wt/unreadable", async () => ({ code: 128, stdout: "", stderr: "" }));
    const p = await port(undefined, failing);
    await failing;
    const { lines } = await step(p, "claude-sonnet-5-5", p.request, two);
    expect(lines.filter((line) => line.type === "model")).toEqual([]);
    expect(lines.at(-1)).toMatchObject({ ...failed("opus"), models: ["sonnet", "opus"] });
  });

  const unread = () => new Promise<ModelCapabilities>(() => undefined);

  // @covers FR-01.86
  it("goes on with a second model that comes before this step's read has ended, where the copy is known to take it", async () => {
    const p = await port(undefined, unread(), BOTH);
    const { lines } = await step(p, "claude-sonnet-5-5", p.request, { more: [answer("claude-opus-5-5"), answer("claude-opus-5-5")] });
    expect(lines.map((line) => line.type)).toEqual(["started", "model", "output", "output", "outcome"]);
    expect(lines.at(-1)).toMatchObject({ ok: true, models: ["sonnet", "opus"] });
  });

  // @covers FR-01.86
  it("has written the model line when the step is killed before its outcome", async () => {
    const p = await port(undefined, unread(), BOTH);
    const runner = spawnProcess(process.execPath, [RUNNER], { env: { ...process.env, ...p.env }, stdio: ["pipe", "pipe", "pipe"], timeout: 30_000 });
    const lines: Record<string, unknown>[] = [];
    createInterface({ input: runner.stdout }).on("line", (l) => lines.push(JSON.parse(l) as Record<string, unknown>));
    const closed = new Promise((resolve) => runner.on("close", resolve));
    try {
      runner.stdin.write(`${JSON.stringify(p.request)}\n`);
      const client = await until(() => p.h.children[0]);
      const { argv } = p.h.calls[0]!;
      const session = argv[argv.indexOf("--session-id") + 1];
      client.line({ type: "system", subtype: "init", model: "claude-sonnet-5-5", permissionMode: "dontAsk", session_id: session });
      client.line({ ...answer("claude-opus-5-5"), session_id: session });
      await until(() => lines.some((line) => line.type === "output"));
      runner.kill();
      await closed;
      expect(lines.map((line) => line.type)).toEqual(["started", "model", "output"]);
      expect(lines[1]).toEqual({ type: "model", model: "opus" });
    } finally {
      runner.kill();
      const client = p.h.children[0];
      client?.stdout.end();
      client?.emitExit(1);
    }
  });

  // @covers FR-01.86
  it.each([["an empty name", ""], ["a blank name", "  "], ["a number", 5], ["no name", undefined]])(
    "writes no model line for an assistant line with %s and goes on", async (_what, model) => {
      const p = await port(undefined, BOTH);
      const nameless = { type: "assistant", message: { model, content: [{ type: "text", text: "ok" }] } };
      const { lines } = await step(p, "claude-sonnet-5-5", p.request, { more: [nameless] });
      expect(lines.filter((line) => line.type === "model")).toEqual([]);
      expect(lines.at(-1)).toMatchObject({ ok: true, models: ["sonnet"] });
    });
});

describe("the model of a 2.0 step", () => {
  // @covers FR-01.86
  it("is the client's own default where neither the chat nor the WebUI names one, whatever the core asked for", async () => {
    const p = await port();
    const done = await step(p, "claude-opus-5-5[1m]");
    expect(done.model).toBeNull();
    expect(done.lines[0]).toMatchObject({ type: "started", model: "opus" });
  });

  // @covers FR-01.86
  it("runs a request that names no model", async () => {
    const p = await port();
    const { model: _core, ...bare } = p.request;
    const done = await step(p, "some-proxy-model", bare);
    expect(done.lines[0]).toMatchObject({ type: "started", model: "some-proxy-model" });
    expect(done.lines.at(-1)).toMatchObject({ ok: true });
  });

  // @covers FR-01.86
  it("is the WebUI's default, read anew for each step", async () => {
    const p = await port("haiku");
    const page = p.manager.attach(CHAT, () => undefined);
    expect((await step(p, "claude-haiku-5-5")).model).toBe("haiku");
    p.settings.model = "opus";
    expect((await step(p, "claude-opus-5-5")).model).toBe("opus");
    // The chat then stands on "Default" again, not on the id the last step ran.
    await until(() => page.session.meta().status === "idle");
    expect(page.session.meta().model).toBeNull();
    page();
  });

  // @covers FR-01.86
  it("is the one chosen in the chat, also for a page opened later, until Default is chosen again", async () => {
    const p = await port("haiku");
    const first = await p.manager.attachWhenReady(CHAT, () => undefined);
    await expect(p.manager.handle(CHAT, { type: "set_model", model: "opus" }, first.session)).resolves.toBeNull();
    expect(first.session.meta().model).toBe("opus");
    expect((await step(p, "claude-opus-5-5")).model).toBe("opus");
    await until(() => first.session.meta().model === "opus");
    first();
    const page = await p.manager.attachWhenReady(CHAT, () => undefined);
    expect(page.session.meta().model).toBe("opus");
    await expect(p.manager.handle(CHAT, { type: "set_model", model: null }, page.session)).resolves.toBeNull();
    expect((await step(p, "claude-haiku-5-5")).model).toBe("haiku");
    page();
  });
});
