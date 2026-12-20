/*
 * routes.test.ts — the chat HTTP surface against a REAL server and REAL ws
 * clients, with the CLI replaced by an in-process fake (FR-01.86, AC-1, AC-2,
 * AC-6, AC-7, AC-9, AC-13, E-8, E-9, E-13, E-20).
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import WebSocketClient from "ws";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { createChatGuard } from "./chat-guard.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";
import { createChatRoutes } from "./routes.js";
import type { ChatServerFrame } from "./chat-types.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const closers: (() => void)[] = [];
afterEach(() => { while (closers.length) closers.pop()?.(); });

async function boot(opts: { view?: "chat" | "terminal" | undefined; mode?: TrustedOriginPolicy["mode"]; over?: object } = {}) {
  const h = harness(opts.over);
  const manager = new ChatManager(h.deps);
  const app = new Hono();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
  let port = 0;
  const policy: TrustedOriginPolicy = {
    mode: opts.mode ?? "loopback",
    isAllowed: (o) => opts.mode === "any" || (o?.startsWith("http://127.0.0.1") ?? false),
    isOwnOrigin: (o) => o.startsWith("http://127.0.0.1"),
    describe: () => "t",
  };
  createChatRoutes({
    manager,
    deps: h.deps,
    guard: createChatGuard({ policy, audit: () => {}, taskView: async () => ("view" in opts ? opts.view : "chat") }),
    upgradeWebSocket: upgradeWebSocket as never,
    centralRootFor: () => null,
  })(app);
  const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  injectWebSocket(server);
  await new Promise<void>((r) => server.once("listening", () => r()));
  port = (server.address() as AddressInfo).port;
  closers.push(() => { manager.killAll(); server.close(); });
  return { h, manager, port, origin: `http://127.0.0.1:${port}` };
}

function connect(port: number, taskId: string, origin: string | null): Promise<{ ws: WebSocketClient; frames: ChatServerFrame[] } | { refused: number }> {
  return new Promise((resolve) => {
    const ws = new WebSocketClient(`ws://127.0.0.1:${port}/api/chat/${taskId}/ws`, origin ? { headers: { origin, "sec-fetch-site": "same-origin" } } : {});
    const frames: ChatServerFrame[] = [];
    ws.on("message", (d) => frames.push(JSON.parse(String(d))));
    ws.on("open", () => resolve({ ws, frames }));
    ws.on("unexpected-response", (_req, res) => { res.resume(); resolve({ refused: res.statusCode ?? 0 }); });
    ws.on("error", () => undefined);
    closers.push(() => ws.terminate());
  });
}
/** The node-ws upgrade path answers a status line only, so the CODE of a refusal is read from the same route as a plain GET (same middleware chain). */
async function code(port: number, taskId: string, origin: string | null): Promise<{ status: number; error?: string; reason?: string }> {
  const r = await fetch(`http://127.0.0.1:${port}/api/chat/${taskId}/ws`, { headers: origin ? { origin, "sec-fetch-site": "same-origin" } : {} });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const until = async (cond: () => boolean) => { const end = Date.now() + 5000; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 10)); } };
const opened = (c: Awaited<ReturnType<typeof connect>>) => { if ("refused" in c) throw new Error(`refused ${c.refused}`); return c; };

describe("upgrade refusals (AC-1, AC-9, E-8, E-9)", () => {
  it("setting off: 403 chat_disabled, no upgrade and no child (AC-1)", async () => { // @covers FR-01.86
    for (const view of [undefined, "terminal" as const]) {
      const s = await boot({ view });
      expect(await connect(s.port, "t1", s.origin)).toEqual({ refused: 403 });
      expect(await code(s.port, "t1", s.origin)).toEqual({ status: 403, error: "chat_disabled" });
      expect(s.h.children).toHaveLength(0);
    }
  });

  it("a foreign Origin, a missing Origin and a trust-any policy are 403 operator_route_refused", async () => { // @covers FR-01.86
    const s = await boot();
    for (const origin of ["https://evil.example", null]) {
      expect(await connect(s.port, "t1", origin)).toEqual({ refused: 403 });
      expect(await code(s.port, "t1", origin)).toMatchObject({ status: 403, error: "operator_route_refused" });
    }
    const open = await boot({ mode: "any" });
    expect(await connect(open.port, "t1", open.origin)).toEqual({ refused: 403 });
    expect(await code(open.port, "t1", open.origin)).toMatchObject({ status: 403, error: "operator_route_refused", reason: "origin_untrusted" });
    expect(s.h.children).toHaveLength(0);
  });

  it("an unknown task is 404 task_not_found and an untrusted folder 403 folder_not_trusted", async () => { // @covers FR-01.86
    const s = await boot();
    expect(await connect(s.port, "nope", s.origin)).toEqual({ refused: 404 });
    expect(await code(s.port, "nope", s.origin)).toMatchObject({ status: 404, error: "task_not_found" });
    s.h.state.trusted = false;
    expect(await connect(s.port, "t1", s.origin)).toEqual({ refused: 403 });
    expect(await code(s.port, "t1", s.origin)).toMatchObject({ status: 403, error: "folder_not_trusted" });
    expect(s.h.children).toHaveLength(0);
  });

  it("a task whose folder is gone is 404 task_cwd_unresolvable", async () => { // @covers FR-01.86
    const s = await boot();
    s.h.tasks.set("t1", { ...s.h.tasks.get("t1")!, cwd: `${s.h.cwd}-missing` });
    expect(await connect(s.port, "t1", s.origin)).toEqual({ refused: 404 });
    expect(await code(s.port, "t1", s.origin)).toMatchObject({ status: 404, error: "task_cwd_unresolvable" });
  });
});

describe("a task switched to the terminal (unit 4, R-7)", () => {
  it("is 409 task_view_terminal before the upgrade, with no child; another task stays open", async () => { // @covers FR-01.86
    const s = await boot({ over: { view: "terminal" } });
    expect(await connect(s.port, "t1", s.origin)).toEqual({ refused: 409 });
    expect(await code(s.port, "t1", s.origin)).toMatchObject({ status: 409, error: "task_view_terminal" });
    expect(s.h.children).toHaveLength(0);
    const open = await boot();
    opened(await connect(open.port, "t1", open.origin));
  });
});

describe("conversation over a real socket (AC-2, AC-6, AC-7)", () => {
  it("send starts the child, two sockets share it, a reconnect gets a snapshot with the conversation", async () => { // @covers FR-01.86
    const s = await boot();
    const a = opened(await connect(s.port, "t1", s.origin));
    await until(() => a.frames.length >= 1);
    expect(a.frames[0]).toMatchObject({ type: "snapshot", items: [] });
    a.ws.send(JSON.stringify({ type: "send", text: "hello" }));
    await until(() => s.h.children.length === 1 && s.h.children[0]!.sent.length === 1);
    s.h.children[0]!.line(initLine());
    s.h.children[0]!.line({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "Hi!" }] } });
    s.h.children[0]!.line(resultLine());
    await until(() => a.frames.some((f) => f.type === "turn_end"));
    const b = opened(await connect(s.port, "t1", s.origin));
    await until(() => b.frames.length >= 1);
    expect(s.h.children).toHaveLength(1);
    const snap = b.frames[0] as Extract<ChatServerFrame, { type: "snapshot" }>;
    expect(snap.items.map((i) => i.kind)).toEqual(["user", "assistant_text"]);
    expect(snap.seq).toBeGreaterThan(0);
  });

  it("a refused start comes back as an error frame, malformed and oversize frames as errors, and the socket stays open", async () => { // @covers FR-01.86
    const s = await boot();
    s.h.state.verdict = "assistant";
    const a = opened(await connect(s.port, "t1", s.origin));
    a.ws.send(JSON.stringify({ type: "send", text: "x" }));
    a.ws.send("{not json");
    a.ws.send(JSON.stringify({ type: "send", text: "x".repeat(300_000) }));
    await until(() => a.frames.filter((f) => f.type === "error").length === 3);
    expect(a.frames.filter((f) => f.type === "error").map((f) => (f as { code: string }).code)).toEqual(["assistant_task", "invalid_frame", "frame_too_large"]);
    expect(s.h.children).toHaveLength(0);
    expect(a.ws.readyState).toBe(WebSocketClient.OPEN);
  });

  it("stop and set_mode reach the child; bypassPermissions is refused and nothing is sent (AC-7)", async () => { // @covers FR-01.86
    const s = await boot();
    const a = opened(await connect(s.port, "t1", s.origin));
    a.ws.send(JSON.stringify({ type: "send", text: "go" }));
    await until(() => s.h.children[0]?.sent.length === 1);
    s.h.children[0]!.line(initLine());
    s.h.children[0]!.line(resultLine());
    await until(() => a.frames.some((f) => f.type === "turn_end"));
    a.ws.send(JSON.stringify({ type: "set_mode", mode: "bypassPermissions" }));
    await until(() => a.frames.some((f) => f.type === "error"));
    expect(s.h.children[0]!.sent).toHaveLength(1);
    a.ws.send(JSON.stringify({ type: "set_mode", mode: "plan" }));
    await until(() => s.h.children[0]!.sent.length === 2);
    a.ws.send(JSON.stringify({ type: "send", text: "again" }));
    await until(() => s.h.children[0]!.sent.length === 3);
    s.h.children[0]!.line(initLine());
    await until(() => a.frames.some((f) => f.type === "status" && (f as { meta: { status: string } }).meta.status === "running"));
    a.ws.send(JSON.stringify({ type: "stop" }));
    await until(() => s.h.children[0]!.sent.length === 4);
    expect((s.h.children[0]!.sent[1]!.request as { subtype: string }).subtype).toBe("set_permission_mode");
    expect((s.h.children[0]!.sent[3]!.request as { subtype: string }).subtype).toBe("interrupt");
  });
});

describe("a stopped chat closes its sockets (E-12)", () => {
  it("after a stopped kill the socket is closed, nothing is spawned for a late frame, and a reconnect gets a fresh snapshot", async () => { // @covers FR-01.86
    const s = await boot();
    const a = opened(await connect(s.port, "t1", s.origin));
    a.ws.send(JSON.stringify({ type: "send", text: "go" }));
    await until(() => s.h.children[0]?.sent.length === 1);
    const closed = new Promise<number>((r) => a.ws.once("close", (code) => r(code)));
    s.manager.endTask("t1", "stopped");
    expect(await closed).toBe(1000);
    expect(s.h.children).toHaveLength(1);
    const b = opened(await connect(s.port, "t1", s.origin));
    await until(() => b.frames.length >= 1);
    expect(b.frames[0]).toMatchObject({ type: "snapshot", items: [] });
    b.ws.send(JSON.stringify({ type: "send", text: "again" }));
    await until(() => s.h.children.length === 2);
  });
});

describe("paste-image (AC-13, E-20)", () => {
  const form = () => { const f = new FormData(); f.set("image", new File([PNG], "x.png", { type: "image/png" })); return f; };
  const headers = (origin: string) => ({ origin, "sec-fetch-site": "same-origin" });

  it("stores an image through the shared helper, returns its path and starts no process", async () => { // @covers FR-01.86
    const s = await boot();
    const res = await fetch(`${s.origin}/api/chat/t1/paste-image`, { method: "POST", body: form(), headers: headers(s.origin) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { path: string; kind: string };
    expect(body.kind).toBe("png");
    expect(existsSync(body.path)).toBe(true);
    expect(body.path.replace(/\\/g, "/")).toContain(".shipwright-webui/pastes/");
    expect(s.h.children).toHaveLength(0);
    expect(s.h.pty.has.size).toBe(0);
  });

  it("refuses a non-image, an unknown task, and a request from another site", async () => { // @covers FR-01.86
    const s = await boot();
    const bad = new FormData();
    bad.set("image", new File([new Uint8Array([1, 2, 3, 4])], "x.png"));
    expect((await fetch(`${s.origin}/api/chat/t1/paste-image`, { method: "POST", body: bad, headers: headers(s.origin) })).status).toBe(400);
    expect((await fetch(`${s.origin}/api/chat/zzz/paste-image`, { method: "POST", body: form(), headers: headers(s.origin) })).status).toBe(404);
    expect((await fetch(`${s.origin}/api/chat/t1/paste-image`, { method: "POST", body: form(), headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });

  it("with the setting off the paste route is closed as well", async () => { // @covers FR-01.86
    const s = await boot({ view: "terminal" });
    expect((await fetch(`${s.origin}/api/chat/t1/paste-image`, { method: "POST", body: form(), headers: headers(s.origin) })).status).toBe(403);
  });
});
