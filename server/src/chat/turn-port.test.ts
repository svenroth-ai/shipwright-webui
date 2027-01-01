/* The turn port end to end: the runner program against a real HTTP server, the chat manager and a fake client. */
import { spawn as spawnProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { afterEach, describe, expect, it } from "vitest";

import { runEnvironment } from "../core/sw-runner.js";
import { loopbackUrl, SwTurnGrants } from "../core/sw-turn-grants.js";
import { harness } from "./chat-test-deps.js";
import { ChatManager } from "./chat-manager.js";
import { pickToMakeRoom } from "./chat-room.js";
import { createSwTurnRoutes } from "./turn-routes.js";
import type { TurnOptions } from "./turn-runner.js";
import { parseTurnRequest, type TurnRequest } from "./turn-wire.js";

const RUNNER = fileURLToPath(new URL("./turn-runner-main.mjs", import.meta.url));
const ON = { SHIPWRIGHT_SW_TURN_RUNNER: "1" };
let server: ServerType | undefined;
afterEach(() => { server?.close(); });

async function port(options: TurnOptions = {}) {
  const h = harness();
  h.state.cli = { ok: true, file: path.resolve("claude"), prefix: [], version: null };
  const manager = new ChatManager(h.deps);
  const grants = new SwTurnGrants();
  const app = createSwTurnRoutes({ grants, manager, options: { env: { PATH: "x" }, ...options } });
  const url = await new Promise<string>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => resolve(loopbackUrl("127.0.0.1", info.port)));
  });
  grants.configure(url);
  const folder = path.join(mkdtempSync(path.join(os.tmpdir(), "run-")), "proj", "c1", "stamp");
  const env = grants.forRun("c1", h.cwd, folder, ON)!;
  const request = { type: "request", client: "claude", folder: h.cwd, session: null, prompt: "p", model: "m", permissions: { tools: "Read", allowed: ["Edit(/**)"], denied: ["Bash(x *)"] }, deadline_seconds: 20, env: { SW_AUTHOR_CHANGE: "c1" } };
  return { h, manager, grants, url, env, folder, request };
}

type Line = Record<string, unknown>;

function runner(env: Record<string, string>) {
  const child = spawnProcess(process.execPath, [RUNNER], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const lines: Line[] = [];
  createInterface({ input: child.stdout }).on("line", (l) => lines.push(JSON.parse(l) as Line));
  const exit = new Promise<number | null>((resolve) => child.on("close", resolve));
  return { child, lines, exit, send: (l: unknown) => child.stdin.write(`${JSON.stringify(l)}\n`) };
}

async function until<T>(read: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 1000; i++) {
    const v = read();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("timed out");
}

/** The fake client's side of a started step. */
async function client(h: Awaited<ReturnType<typeof port>>["h"]) {
  const child = await until(() => h.children[0]);
  const session = h.calls[0].argv[h.calls[0].argv.indexOf("--session-id") + 1];
  const users = () => child.sent.filter((m) => m.type === "user");
  return {
    child, session, users,
    init: () => child.line({ type: "system", subtype: "init", model: "m", permissionMode: "dontAsk", session_id: session }),
    result: () => child.line({ type: "result", subtype: "success", is_error: false, session_id: session, usage: { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } }),
    leave: () => { child.stdout.end(); child.emitExit(0); },
  };
}

describe("turn port", () => {
  it("streams started, taken and the outcome; exit code and last line agree", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));

    // An attached page cannot approve, change the mode or model, or write; the server's other ends leave the step alone.
    const page = p.manager.attach("sw:proj:c1", () => undefined);
    for (const frame of [{ type: "permission", id: "req:1", decision: "allow" }, { type: "set_mode", mode: "acceptEdits" }, { type: "set_model", model: "opus" }, { type: "send", text: "hi" }, { type: "stop" }] as const) {
      await expect(p.manager.handle("sw:proj:c1", frame as never, page.session)).resolves.toMatchObject({ code: "turn_running" });
    }
    p.manager.endAll("view_switched");
    expect(c.child.killed).toBe(false);

    r.send({ type: "input", id: "m1", payload: "also this" });
    const second = await until(() => c.users()[1]);
    c.child.line({ type: "command_lifecycle", state: "started", command_uuid: second.uuid, session_id: c.session });
    await until(() => r.lines.find((l) => l.type === "taken"));
    c.result();
    await until(() => c.child.stdin.writableEnded);
    c.leave();
    await expect(r.exit).resolves.toBe(0);
    expect(r.lines.at(-1)).toMatchObject({ type: "outcome", ok: true, session: c.session, not_taken: [], usage: { input: 1, cached_input: 0, output: 1 } });
    page();
  });

  it("sends started before the author's lines of the same tick, and no subagent's", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    const say = (text: string, parent: string | null) => c.child.line({ type: "assistant", session_id: c.session, parent_tool_use_id: parent, message: { role: "assistant", content: [{ type: "text", text }] } });
    c.init();
    say("from a subagent", "toolu_1");
    say("from the author", null);
    c.result();
    await until(() => c.child.stdin.writableEnded);
    c.leave();
    await r.exit;
    expect(r.lines.map((l) => l.type)).toEqual(["started", "output", "outcome"]);
    expect(r.lines[1]).toMatchObject({ kind: "text", text: "from the author" });
  });

  it("keeps the order of inputs given before the server named the step", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    for (const n of [1, 2, 3]) r.send({ type: "input", id: `m${n}`, payload: `message ${n}` });
    const c = await client(p.h);
    c.init();
    await until(() => c.users().length === 4);
    expect(c.users().map((u) => (u.message as { content: string }).content)).toEqual(["p", "message 1", "message 2", "message 3"]);
    r.send({ type: "stop" });
    await r.exit;
    expect(r.lines.at(-1)).toMatchObject({ not_taken: ["m1", "m2", "m3"] });
  });

  it("stop ends the client's process", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    r.send({ type: "stop" });
    await expect(r.exit).resolves.toBe(1);
    expect(c.child.killed).toBe(true);
    expect(r.lines.at(-1)).toMatchObject({ type: "outcome", ok: false, failure: "stopped by the caller" });
  });

  it("hands the chat's pictures folder to the step and leaves an attached page usable after it", async () => {
    const p = await port();
    const pictures = path.join(mkdtempSync(path.join(os.tmpdir(), "pics-")), "pastes");
    p.h.deps.swPastesDir = () => pictures;
    const r = runner(p.env);
    const page = p.manager.attach("sw:proj:c1", () => undefined);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    const argv = p.h.calls[0].argv;
    expect(argv.filter((_, i) => argv[i - 1] === "--add-dir")).toContain(pictures);
    c.result();
    c.leave();
    await until(() => r.lines.find((l) => l.type === "outcome"));
    await until(() => page.session.meta().status === "idle");
  });

  it("stops the step when its caller goes away", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    r.child.kill();
    await until(() => c.child.killed);
  });

  it.each([
    ["a missing secret", (): Record<string, string> => ({ SHIPWRIGHT_TURN_SECRET: "" }), "must be set"],
    ["a wrong secret", () => ({ SHIPWRIGHT_TURN_SECRET: "wrong" }), "401"],
    ["another change", () => ({ SHIPWRIGHT_TURN_CHANGE: "c2" }), "401"],
  ])("refuses %s", async (_name, over, why) => {
    const p = await port();
    const r = runner({ ...p.env, ...over() });
    r.send(p.request);
    await expect(r.exit).resolves.toBe(1);
    expect(r.lines).toEqual([expect.objectContaining({ type: "outcome", ok: false, failure: expect.stringContaining(why), not_taken: [] })]);
    expect(p.h.calls).toEqual([]);
  });

  it("ends the step when the loop process is killed, not the runner", async () => {
    const p = await port();
    // A loop as the core is one: a Python process holding the runner's standard input and output.
    const loop = spawnProcess(process.platform === "win32" ? "python" : "python3", ["-c", [
      "import subprocess,sys,time",
      "child = subprocess.Popen([sys.argv[1], sys.argv[2]], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL)",
      "child.stdin.write((sys.argv[3] + chr(10)).encode()); child.stdin.flush()",
      "time.sleep(60)",
    ].join("\n"), process.execPath, RUNNER, JSON.stringify(p.request)], { env: { ...process.env, ...p.env }, stdio: "ignore" });
    const c = await client(p.h);
    c.init();
    expect(c.child.killed).toBe(false);
    loop.kill("SIGKILL");
    await until(() => c.child.killed);
  });

  it("ends the step when the run of the loop has ended", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    mkdirSync(p.folder, { recursive: true });
    writeFileSync(path.join(p.folder, "exit.json"), "{}");
    await expect(r.exit).resolves.toBe(1);
    expect(c.child.killed).toBe(true);
    expect(r.lines.at(-1)).toMatchObject({ ok: false, failure: "the run of the loop ended" });
  });

  it.each([["omitted", {}], ["changed", { SW_AUTHOR_CHANGE: "c2" }]])("sets SW_AUTHOR_CHANGE itself when the request has it %s", async (_how, env) => {
    const p = await port();
    const r = runner(p.env);
    r.send({ ...p.request, env });
    await client(p.h);
    expect(p.h.calls[0].opts.env.SW_AUTHOR_CHANGE).toBe("c1");
    // The working copy of the grant, not the spelling the request used.
    expect(p.h.calls[0].opts.cwd).toBe(p.h.cwd);
    r.send({ type: "stop" });
    await r.exit;
  });

  it("lists an input the loop sent that was never read as not taken", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    r.child.stdin.write(`${JSON.stringify({ type: "stop" })}\n${JSON.stringify({ type: "input", id: "late", payload: "more" })}\n`);
    await r.exit;
    expect(r.lines.at(-1)).toMatchObject({ type: "outcome", ok: false, not_taken: ["late"] });
    expect(r.lines.filter((l) => l.type === "taken")).toEqual([]);
  });

  it("answers a caller without the secret before reading a byte of a chunked body", async () => {
    const p = await port();
    const status = await new Promise<number | undefined>((resolve, reject) => {
      // No content-length and never ended: only an answer that does not wait for the body arrives.
      const req = http.request(`${p.url}/api/internal/sw-turns/c1`, { method: "POST", headers: { "x-sw-turn-secret": "wrong" } }, (res) => {
        resolve(res.statusCode);
        req.destroy();
      });
      req.on("error", reject);
      req.write("x".repeat(1024));
    });
    expect(status).toBe(401);
  });

  it("exits 3 and says may_still_run when the end of the step is not confirmed", async () => {
    // A server that takes the request and breaks the connection.
    const broken = http.createServer((req, res) => { res.writeHead(200, { "x-sw-turn-id": "t" }); res.flushHeaders(); setTimeout(() => res.destroy(), 50); });
    await new Promise<void>((resolve) => broken.listen(0, "127.0.0.1", resolve));
    const p = await port();
    const r = runner({ ...p.env, SHIPWRIGHT_TURN_URL: loopbackUrl("127.0.0.1", (broken.address() as AddressInfo).port) });
    r.send(p.request);
    await expect(r.exit).resolves.toBe(3);
    expect(r.lines.at(-1)).toMatchObject({ ok: false, may_still_run: true });
    broken.close();
  });

  it("exits 1 without may_still_run when the step never started", async () => {
    const p = await port();
    const gone = runner({ ...p.env, SHIPWRIGHT_TURN_URL: "http://127.0.0.1:1" });
    const refused = runner({ ...p.env, SHIPWRIGHT_TURN_SECRET: "wrong" });
    for (const r of [gone, refused]) {
      r.send(p.request);
      await expect(r.exit).resolves.toBe(1);
      expect(r.lines.at(-1)).not.toHaveProperty("may_still_run");
    }
  });

  it("exits 3 when the server could not confirm that the client ended", async () => {
    const p = await port({ killRetryMs: 5 });
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    c.child.kill = () => true;
    r.send({ type: "stop" });
    await expect(r.exit).resolves.toBe(3);
    expect(r.lines.at(-1)).toMatchObject({ may_still_run: true });
    c.child.emitExit(null, "SIGKILL");
  });

  it("never exits 0 when nobody receives the outcome", async () => {
    const p = await port();
    const r = runner(p.env);
    r.send(p.request);
    const c = await client(p.h);
    c.init();
    await until(() => r.lines.find((l) => l.type === "started"));
    r.child.stdout.destroy(); // the loop no longer reads
    c.result();
    await until(() => c.child.stdin.writableEnded);
    c.leave();
    await expect(r.exit).resolves.toBe(3);
  });

  it("refuses a request over the size limit", async () => {
    const p = await port();
    const res = await fetch(`${p.url}/api/internal/sw-turns/c1`, { method: "POST", headers: { "x-sw-turn-secret": p.env.SHIPWRIGHT_TURN_SECRET }, body: "x".repeat(6 * 1024 * 1024) });
    expect(res.status).toBe(413);
    expect(p.h.calls).toEqual([]);
  });

  it("does not count a step against the limit of chats", () => {
    const session = { meta: () => ({ status: "running" }) as never, hasPending: () => false, hasUnconfirmedSend: () => false, isEnded: false, listenerCount: 0 };
    const entry = { taskId: "sw:proj:c1", session, proc: { hasExited: false }, starting: null, discardOnExit: false, lastActivity: 0 };
    expect(pickToMakeRoom([entry], "t1", 1).kind).toBe("full");
    expect(pickToMakeRoom([{ ...entry, step: {} }], "t1", 1).kind).toBe("enough");
  });

  it("releases a change whose client could not be ended", async () => {
    const p = await port();
    const request = parseTurnRequest(p.request) as TurnRequest;
    const handle = p.manager.runStep("sw:proj:c1", request, { killRetryMs: 5 });
    p.h.children[0].kill = () => true;
    expect(() => p.manager.runStep("sw:proj:c1", request)).toThrow();
    await expect(handle.stop()).resolves.toMatchObject({ mayStillRun: true });
    await until(() => !p.manager.isLive("sw:proj:c1"));
    await p.manager.runStep("sw:proj:c1", request).stop();
  });

  it("refuses a secret once its loop ended, another folder, and a browser page", async () => {
    const p = await port();
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${p.url}/api/internal/sw-turns/c1`, { method: "POST", headers: { "x-sw-turn-secret": p.env.SHIPWRIGHT_TURN_SECRET, ...headers }, body: JSON.stringify(body) });
    expect((await post({ ...p.request, folder: os.tmpdir() })).status).toBe(403);
    expect((await post(p.request, { origin: "http://localhost:5173" })).status).toBe(403);
    mkdirSync(p.folder, { recursive: true });
    writeFileSync(path.join(p.folder, "exit.json"), "{}");
    expect((await post(p.request)).status).toBe(401);
    expect(p.h.calls).toEqual([]);
  });

  it("is on by default, off only for exactly 0, and never passed on from the server's own environment", () => {
    const grants = new SwTurnGrants();
    grants.configure("http://127.0.0.1:1");
    const grant = (setting?: string) => grants.forRun("c1", "/w", "/d/proj/c1/s", setting === undefined ? {} : { SHIPWRIGHT_SW_TURN_RUNNER: setting });
    expect(grant()).toMatchObject({ SHIPWRIGHT_TURN_CHANGE: "c1" });
    expect(grant("1")).toMatchObject({ SHIPWRIGHT_TURN_CHANGE: "c1" });
    expect(grant("0")).toBeNull();
    for (const other of ["", "false", "off", "00", " 0"]) expect(grant(other)).not.toBeNull();
    const env = runEnvironment({ PATH: "x", SHIPWRIGHT_TURN_SECRET: "old", SHIPWRIGHT_TURN_URL: "u" });
    expect(Object.keys(env).filter((k) => k.startsWith("SHIPWRIGHT_TURN_"))).toEqual([]);
  });
});
