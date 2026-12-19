/*
 * chat-guard.test.ts — the request guard of the chat routes (FR-01.86, E-8, AC-1, AC-9):
 * cross-site, missing Origin and "trusts any origin" are refused; the setting gates both routes.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { OperatorRouteAuditEntry } from "../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { createChatGuard } from "./chat-guard.js";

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
