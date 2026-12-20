/*
 * routes.test.ts - POST /api/external/tasks/:id/view over HTTP (FR-01.86 unit 4, R-2, R-6, R-14).
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { endHandover } from "../../chat/handover-set.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { registerTaskView } from "./routes.js";
import type { HandoverChat } from "./handover.js";

const realGuard = createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => undefined });

function app(opts: { origin?: boolean; view?: "terminal"; chatLive?: boolean; guard?: boolean } = {}) {
  const row = { taskId: "t1", sessionUuid: "u", cwd: "/x", pluginDirs: [], state: "draft", title: "T", projectId: "p", ...(opts.view ? { view: opts.view } : {}) } as ExternalTask;
  let live = opts.chatLive ?? false;
  const store = { get: (id: string) => (id === "t1" ? row : undefined), patch: (_id: string, p: Partial<ExternalTask>) => Object.assign(row, p), persist: async () => undefined };
  const chat: HandoverChat = { isLive: () => live, endTask: () => { live = false; }, facts: async () => ({ settingChat: true, ineligible: null, answerOpen: false }) };
  const a = new Hono();
  registerTaskView(a, { store: store as never, ptyManager: { get: () => undefined }, chat, guard: opts.guard ? realGuard : async (_c, next) => next(), originAllows: async () => opts.origin ?? true, waitMs: 50, pollMs: 5 });
  const post = (body: unknown, id = "t1") => a.request(`/api/external/tasks/${id}/view`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const raw = (headers: Record<string, string>, body = JSON.stringify({ view: "terminal" })) => a.request("/api/external/tasks/t1/view", { method: "POST", headers, body });
  return { post, row, raw };
}

afterEach(() => endHandover("t1"));

describe("POST /api/external/tasks/:id/view", () => {
  // @covers FR-01.86
  it("rejects anything but chat or terminal with 400", async () => {
    const { post } = app();
    expect((await post({ view: "both" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
  });

  // @covers FR-01.86
  it.each([["null", "null"], ["an array", "[]"], ["a string", '"x"'], ["a number", "5"]])("a body that is %s is 400 invalid_view, not 500", async (_n, raw) => {
    const { raw: send } = app();
    const res = await send({ "content-type": "application/json" }, raw);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_view");
  });

  // @covers FR-01.86
  it("switches to the terminal and back, answering with the task", async () => {
    const { post, row } = app({ chatLive: true });
    const toTerminal = await post({ view: "terminal" });
    expect(toTerminal.status).toBe(200);
    expect(((await toTerminal.json()) as { task: ExternalTask }).task.view).toBe("terminal");
    const toChat = await post({ view: "chat" });
    expect(toChat.status).toBe(200);
    expect(row.view).toBeUndefined();
  });

  // @covers FR-01.86
  it("the way to the chat needs the chat origin verdict; the way to the terminal does not", async () => {
    const refused = app({ origin: false, view: "terminal" });
    const res = await refused.post({ view: "chat" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "origin_refused" });
    expect(refused.row.view).toBe("terminal");
    const out = app({ origin: false });
    expect((await out.post({ view: "terminal" })).status).toBe(200);
  });

  // @covers FR-01.86
  it("an unknown task is 404", async () => {
    expect((await app().post({ view: "terminal" }, "nope")).status).toBe(404);
  });

  // @covers FR-01.86
  it("R-6: both directions refuse a foreign Origin or a cross-site request, and a text/plain body is 415", async () => {
    const g = app({ guard: true, view: "terminal" });
    for (const view of ["terminal", "chat"]) {
      const body = JSON.stringify({ view });
      expect((await g.raw({ "content-type": "application/json", origin: "https://evil.example" }, body)).status).toBe(403);
      expect((await g.raw({ "content-type": "application/json", origin: "http://localhost:5173", "sec-fetch-site": "cross-site" }, body)).status).toBe(403);
      expect((await g.raw({ "content-type": "application/json" }, body)).status).toBe(403); // no Origin at all
    }
    expect(g.row.view).toBe("terminal");
    const plain = await g.raw({ "content-type": "text/plain", origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }, JSON.stringify({ view: "chat" }));
    expect(plain.status).toBe(415);
    expect(g.row.view).toBe("terminal");
  });

  // @covers FR-01.86
  it("R-6: a same-origin JSON request passes the guard in both directions", async () => {
    const g = app({ guard: true });
    const same = { "content-type": "application/json", origin: "http://localhost:5173", "sec-fetch-site": "same-origin" };
    expect((await g.raw(same, JSON.stringify({ view: "terminal" }))).status).toBe(200);
    expect((await g.raw(same, JSON.stringify({ view: "chat" }))).status).toBe(200);
  });

  // @covers FR-01.86
  it("without an installed chat engine and without a guard the route refuses (never unguarded)", async () => {
    const a = new Hono();
    registerTaskView(a, { store: { get: () => undefined } as never, ptyManager: { get: () => undefined } });
    const res = await a.request("/api/external/tasks/t1/view", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(503);
  });
});
