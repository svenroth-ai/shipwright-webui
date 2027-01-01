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

import { loopbackUrl, SwTurnGrants } from "../core/sw-turn-grants.js";
import { harness } from "./chat-test-deps.js";
import { ChatManager } from "./chat-manager.js";
import { createSwTurnRoutes } from "./turn-routes.js";

const RUNNER = fileURLToPath(new URL("./turn-runner-main.mjs", import.meta.url));
const CHAT = "sw:proj:c1";
let server: ServerType | undefined;
afterEach(() => { server?.close(); });

async function port(defaultModel?: string) {
  const h = harness();
  h.state.cli = { ok: true, file: path.resolve("claude"), prefix: [], version: null };
  const settings = { model: defaultModel };
  h.deps.chatDefaults = async () => ({ mode: "default", ...(settings.model ? { model: settings.model } : {}) });
  const manager = new ChatManager(h.deps);
  const grants = new SwTurnGrants();
  const app = createSwTurnRoutes({ grants, manager, options: { env: { PATH: "x" } } });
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

/** One whole step whose client starts on `runs`; what the runner printed and the client's `--model`. */
async function step(p: Awaited<ReturnType<typeof port>>, runs: string, request: Record<string, unknown> = p.request) {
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
  client.line({ type: "result", subtype: "success", is_error: false, session_id: session, usage: { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } });
  await until(() => client.stdin.writableEnded);
  client.stdout.end();
  client.emitExit(0);
  await exit;
  return { lines, model: argv.includes("--model") ? argv[argv.indexOf("--model") + 1] : null };
}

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
