/*
 * chat-guard.test.ts — the request guard of the chat routes (FR-01.86, E-8, AC-1, AC-9):
 * cross-site, missing Origin and "trusts any origin" are refused; the setting gates both routes,
 * except for the chat of a Shipwright 2.0 change.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { OperatorRouteAuditEntry } from "../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import type { SwChangeDetail } from "../core/sw-change-reader.js";
import { createChatGuard } from "./chat-guard.js";
import { isSwChatOf2Project, swChatTask } from "./chat-sw.js";

const OWN = "http://localhost:3847";
const policy = (mode: TrustedOriginPolicy["mode"] = "loopback"): TrustedOriginPolicy => ({
  mode,
  isAllowed: (o) => mode === "any" || o === OWN,
  isOwnOrigin: (o) => o === OWN,
  describe: () => "test",
});

function appWith(view: "chat" | "terminal" | undefined, mode: TrustedOriginPolicy["mode"] = "loopback") {
  const audit: OperatorRouteAuditEntry[] = [];
  const app = new Hono();
  app.use("/api/chat/*", createChatGuard({ policy: policy(mode), audit: (e) => void audit.push(e), taskView: async () => view }));
  app.get("/api/chat/t1/ws", (c) => c.json({ ok: true }));
  app.post("/api/chat/t1/paste-image", (c) => c.json({ ok: true }));
  return { app, audit };
}
const get = (app: Hono, headers: Record<string, string>) => app.request("/api/chat/t1/ws", { headers });

describe("chat request guard", () => {
  it("passes a same-origin upgrade when the setting is chat", async () => { // @covers FR-01.86
    const { app } = appWith("chat");
    expect((await get(app, { origin: OWN, "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("refuses a cross-site upgrade and audits the refusal", async () => { // @covers FR-01.86
    const { app, audit } = appWith("chat");
    const res = await get(app, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "sec_fetch_site_not_same_origin" });
  });

  it("refuses an upgrade with no Origin and no fetch metadata", async () => { // @covers FR-01.86
    const { app } = appWith("chat");
    const res = await get(app, {});
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ reason: "origin_missing" });
  });

  it("refuses a foreign Origin without fetch metadata", async () => { // @covers FR-01.86
    const { app } = appWith("chat");
    expect((await get(app, { origin: "http://localhost:9999" })).status).toBe(403);
  });

  it("refuses everything while the policy trusts any origin, even a same-origin request", async () => { // @covers FR-01.86
    const { app } = appWith("chat", "any");
    expect((await get(app, { origin: OWN, "sec-fetch-site": "same-origin" })).status).toBe(403);
    expect((await get(app, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("is off by default: the setting absent or terminal answers chat_disabled on both routes (AC-1)", async () => { // @covers FR-01.86
    for (const view of [undefined, "terminal"] as const) {
      const { app } = appWith(view);
      const h = { origin: OWN, "sec-fetch-site": "same-origin" };
      const res = await get(app, h);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "chat_disabled" });
      expect((await app.request("/api/chat/t1/paste-image", { method: "POST", headers: h })).status).toBe(403);
    }
  });
});

describe("the chat of a 2.0 change in terminal view", () => {
  const projects: Record<string, { id: string; path: string; settings: { shipwrightVersion?: "2.0" } }> = {
    two: { id: "two", path: "/two", settings: { shipwrightVersion: "2.0" } },
    one: { id: "one", path: "/one", settings: {} },
  };
  const changes = { read: (_path: string, id: string) => ({ change: id === "gone" ? null : ({ id, client: "claude", session_id: "s", worktree: "/w" } as SwChangeDetail), error: null }) };
  const guarded = () => {
    const app = new Hono();
    app.use("/api/chat/*", createChatGuard({
      policy: policy(), audit: () => undefined, taskView: async () => "terminal",
      swChange: (id) => swChatTask(id, (p) => projects[p], changes, {}) !== undefined,
      swProjectChange: (id) => isSwChatOf2Project(id, (p) => projects[p]),
    }));
    app.all("/api/chat/:taskId/*", (c) => c.json({ id: c.req.param("taskId") }));
    return app;
  };
  const own = { origin: OWN, "sec-fetch-site": "same-origin" };
  const routes = (id: string): [string, string][] => [["GET", `${id}/ws`], ["POST", `${id}/paste-image`], ["POST", `${id}/older`], ["GET", `${id}/image/a.png`], ["GET", `${id}/picture/a.png`], ["GET", `${id}/remote`], ["POST", `${id}/remote`]];
  const all = (status: number) => routes("x").map(() => status);
  const statuses = async (id: string, headers: Record<string, string> = own) =>
    Promise.all(routes(encodeURIComponent(id)).map(async ([method, route]) => (await guarded().request(`/api/chat/${route}`, { method, headers })).status));

  it("passes every chat route of a change of a 2.0 project", async () => { // @covers FR-01.86
    expect(await statuses("sw:two:add-limit")).toEqual(all(200));
    expect(await (await guarded().request("/api/chat/sw%3Atwo%3Aadd-limit/ws", { headers: own })).json()).toEqual({ id: "sw:two:add-limit" });
  });

  it.each([
    ["a 1.0 task", "0f8e6f0a-1111-4222-8333-944445555666"],
    ["a plain session", "t1"],
    ["a change id in a 1.0 project", "sw:one:add-limit"],
    ["a project that is not there", "sw:nope:add-limit"],
  ])("still refuses %s", async (_what, id) => { // @covers FR-01.86
    expect(await statuses(id)).toEqual(all(403));
    expect(await (await guarded().request(`/api/chat/${encodeURIComponent(id)}/remote`, { headers: own })).json()).toEqual({ error: "chat_disabled" });
  });

  it("answers not found, not \"switched off\", for a change of a 2.0 project that cannot be read just now", async () => { // @covers FR-01.86
    expect(await statuses("sw:two:gone")).toEqual(all(404));
    expect(await (await guarded().request("/api/chat/sw%3Atwo%3Agone/ws", { headers: own })).json()).toEqual({ error: "task_not_found" });
  });

  it("keeps the origin checks for a change", async () => { // @covers FR-01.86
    const foreign = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
    expect(await statuses("sw:two:add-limit", foreign)).toEqual(all(403));
    expect(await statuses("sw:two:gone", foreign)).toEqual(all(403));
  });
});
