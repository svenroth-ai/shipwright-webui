/*
 * chat-remote-routes.test.ts — GET/POST /api/chat/:taskId/remote (FR-01.86, E-6, R-2, R-6).
 * Behind the real chat guard (same-origin check, the setting says chat); the CLI is the in-memory fake child.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { ChatManager } from "./chat-manager.js";
import { parseCliLine } from "./chat-protocol.js";
import { createChatGuard } from "./chat-guard.js";
import { mountRemoteRoutes } from "./chat-remote-routes.js";
import { harness, makeTask } from "./chat-test-deps.js";

const ORIGIN = "http://127.0.0.1:5555";
const HEAD = { origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json" };

function boot(view: "chat" | "terminal" | undefined = "chat", over: object = {}) {
  const h = harness(over);
  const manager = new ChatManager(h.deps);
  const policy: TrustedOriginPolicy = { mode: "loopback", isAllowed: (o) => o?.startsWith("http://127.0.0.1") ?? false, isOwnOrigin: (o) => o.startsWith("http://127.0.0.1"), describe: () => "t" };
  const app = new Hono();
  app.use("/api/chat/*", createChatGuard({ policy, audit: () => {}, taskView: async () => view }));
  mountRemoteRoutes(app, { remote: manager.remote, deps: h.deps, start: (id) => manager.startForRemote(id), canConnect: (id) => manager.canConnect(id), stopStarted: (id) => { manager.endRemoteOnlyStart(id); } });
  const get = (id = "t1", headers: Record<string, string> = HEAD) => app.request(`/api/chat/${id}/remote`, { headers });
  const post = (body: unknown, id = "t1", headers: Record<string, string> = HEAD, withLength = true) => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return app.request(`/api/chat/${id}/remote`, { method: "POST", headers: withLength ? { ...headers, "content-length": String(Buffer.byteLength(text)) } : headers, body: text });
  };
  return { h, manager, get, post, app };
}

describe("GET /api/chat/:taskId/remote", () => {
  it("answers state, on, pending, own and canSwitch, and no address, and creates no chat entry and reads no file", async () => { // @covers FR-01.86
    const { manager, get, h } = boot();
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "off", canSwitch: true, mayBeLive: false, on: false, pending: false, own: false, canConnect: false });
    expect(manager.sessionOf("t1")).toBeUndefined();
    expect(h.children).toHaveLength(0);
  });

  it("refuses like the socket: unknown task 404; terminal task, closed task, Codex task and an assistant's task 409", async () => { // @covers FR-01.86
    const { get, h } = boot();
    expect((await get("nope")).status).toBe(404);
    expect(await (await get("nope")).json()).toEqual({ error: "task_not_found" });
    h.tasks.set("tt", makeTask({ taskId: "tt", view: "terminal" }, h.cwd));
    h.tasks.set("td", makeTask({ taskId: "td", state: "done" }, h.cwd));
    h.tasks.set("tc", makeTask({ taskId: "tc", runtime: "codex" }, h.cwd));
    h.tasks.set("ta", makeTask({ taskId: "ta", claimToken: "x" }, h.cwd));
    const want: [string, string][] = [["tt", "task_view_terminal"], ["td", "task_done"], ["tc", "codex_task"], ["ta", "assistant_task"]];
    for (const [id, code] of want) {
      const res = await get(id);
      expect([id, res.status, (await res.json() as { error: string }).error]).toEqual([id, 409, code]);
    }
    h.state.verdict = "assistant"; // classified as an assistant's task
    expect((await get("t1")).status).toBe(409);
  });

  it("is behind the guard: the setting must say chat, and a foreign origin is refused", async () => { // @covers FR-01.86
    const off = boot("terminal");
    expect((await off.get()).status).toBe(403);
    expect((await off.post({ enabled: true })).status).toBe(403);
    const { get, post } = boot();
    const foreign = { origin: "https://evil.example", "sec-fetch-site": "cross-site", "content-type": "application/json" };
    expect((await get("t1", foreign)).status).toBe(403);
    expect((await post({ enabled: true }, "t1", foreign)).status).toBe(403);
    expect((await get("t1", {})).status).toBe(403);
  });
});

describe("POST /api/chat/:taskId/remote", () => {
  it("stores the wish without a process: waiting, then off again; no process is started", async () => { // @covers FR-01.86
    const { post, get, h, manager } = boot();
    const on = await post({ enabled: true });
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ state: "waiting", canSwitch: true, mayBeLive: false });
    expect(await (await get()).json()).toMatchObject({ state: "waiting" });
    expect(await (await post({ enabled: false })).json()).toMatchObject({ state: "off" });
    expect(h.children).toHaveLength(0);
    expect(manager.sessionOf("t1")).toBeUndefined();
  });

  it("with a process it writes the request and answers connecting", async () => { // @covers FR-01.86
    const { post, h, manager } = boot();
    manager.attach("t1", () => undefined);
    await manager.handle("t1", { type: "send", text: "hi" }, manager.sessionOf("t1")!);
    const res = await post({ enabled: true });
    expect(await res.json()).toMatchObject({ state: "connecting" });
    expect(h.children[0]?.sentAll.some((m) => (m.request as { subtype?: string } | undefined)?.subtype === "remote_control")).toBe(true);
  });

  it("enabled must be a boolean (400), a broken body is 400, an oversize body is 413", async () => { // @covers FR-01.86
    const { post } = boot();
    for (const body of [{ enabled: "yes" }, { enabled: 1 }, {}, [], null, "not json", "{"]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    expect((await post(`{"enabled":true,"pad":"${"x".repeat(2000)}"}`)).status).toBe(413);
  });

  it("a missing or invalid Content-Length is refused with 411 before the body is read (C-4)", async () => { // @covers FR-01.86
    const { post } = boot();
    expect((await post({ enabled: true }, "t1", HEAD, false)).status).toBe(411);
    expect((await post({ enabled: true }, "t1", { ...HEAD, "content-length": "abc" }, false)).status).toBe(411);
  });

  it("a task that is switched to the terminal while the body is read gets no wish stored (X-2)", async () => { // @covers FR-01.86
    const { h, manager, app } = boot();
    let release: () => void = () => undefined;
    const text = '{"enabled":true}';
    const body = new ReadableStream<Uint8Array>({ start(ctl) { release = () => { ctl.enqueue(new TextEncoder().encode(text)); ctl.close(); }; } });
    const pending = app.request("/api/chat/t1/remote", { method: "POST", headers: { ...HEAD, "content-length": String(text.length) }, body, duplex: "half" } as RequestInit);
    await new Promise((r) => setTimeout(r, 20));
    h.tasks.set("t1", { ...h.tasks.get("t1")!, view: "terminal" }); // the switch happens during the await
    release();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(manager.remote.view("t1").state).toBe("off");
  });
});

describe("the answer never carries the session address", () => {
  it("a connected chat fed with a synthetic CLI address answers the full shape and no field contains it", async () => { // @covers FR-01.86
    const { manager, get } = boot();
    const lines: string[] = [];
    manager.remote.attach("t1", (l) => void lines.push(l));
    manager.remote.set("t1", true);
    const id = (JSON.parse(lines[lines.length - 1]!) as { request_id: string }).request_id;
    manager.remote.handle("t1", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: { session_url: "https://claude.ai/code/session_SYNTHETIC", connect_url: "https://claude.ai/code?x=SYNTHETIC", bridge_epoch: 1 } } })));
    manager.remote.handle("t1", parseCliLine(JSON.stringify({ type: "system", subtype: "bridge_state", state: "connected", bridge_epoch: 1 })));
    const body = (await (await get()).json()) as Record<string, unknown>;
    expect(body).toEqual({ state: "connected", canSwitch: true, mayBeLive: false, on: true, pending: false, own: true, canConnect: false });
    expect(JSON.stringify(body)).not.toMatch(/SYNTHETIC|claude\.ai|session_/);
  });
});
