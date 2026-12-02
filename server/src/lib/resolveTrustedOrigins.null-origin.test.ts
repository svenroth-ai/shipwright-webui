/*
 * resolveTrustedOrigins.null-origin.test.ts — the literal opaque origin `null` is trusted in NO mode
 * (assistant-sessions WU 7, from the 14D review). A sandboxed design page, a data: URL and some redirects send
 * `Origin: null`; `any` mode (HONO_HOST / the open profile) used to accept every non-empty Origin, so the CORS echo,
 * the terminal WebSocket and the org writes were open to such a page. One test per mode, then two consumers
 * of the policy: the CORS echo shape and the org write guard (the terminal WebSocket gate and the operator-route
 * guard call the same wrapped function).
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { cors } from "hono/cors";

import { resolveTrustedOrigins } from "./resolveTrustedOrigins.js";
import { createOperatorRouteGuard } from "./operator-route-guard.js";
import { orgWriteGuard } from "../routes/org-write-guard.js";

const exec = (ip = "100.64.0.1") => vi.fn(() => `${ip}\n`);

const MODES: Array<{ name: string; policy: () => ReturnType<typeof resolveTrustedOrigins>; sample: string }> = [
  { name: "loopback (default)", policy: () => resolveTrustedOrigins({}), sample: "http://localhost:5173" },
  { name: "allowlist", policy: () => resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "http://localhost:5173" }), sample: "http://localhost:5173" },
  { name: "allowlist that names null", policy: () => resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "null,http://localhost:5173" }), sample: "http://localhost:5173" },
  { name: "any (HONO_HOST)", policy: () => resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }), sample: "http://192.168.1.5:5173" },
  { name: "any (open profile)", policy: () => resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "open" }, exec()), sample: "http://192.168.1.5:5173" },
  { name: "tailscale profile", policy: () => resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, exec()), sample: "http://100.64.0.1:5173" },
];

describe("the null origin is refused in every trusted-origin mode", () => {
  // @covers FR-01.71
  it.each(MODES)("$name: isAllowed and isOwnOrigin refuse null (any case, padded), and an ordinary origin still reads as before", ({ policy, sample }) => {
    const p = policy();
    for (const origin of ["null", "NULL", " null ", "Null"]) {
      expect(p.isAllowed(origin), origin).toBe(false);
      expect(p.isOwnOrigin(origin), origin).toBe(false);
    }
    expect(p.isAllowed(sample)).toBe(true);
    expect(p.isAllowed(null)).toBe(false);
  });

  // @covers FR-01.71
  it.each(MODES)("$name: the CORS echo built on the policy never answers null (the page's preflight is not allowed)", async ({ policy, sample }) => {
    const p = policy();
    const app = new Hono();
    app.use("*", cors({ origin: (origin) => (origin && p.isAllowed(origin) ? origin : null) }));
    app.post("/x", (c) => c.json({ ok: true }));
    const preflight = (origin: string) =>
      app.request("/x", { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
    expect((await preflight("null")).headers.get("access-control-allow-origin")).toBeNull();
    expect((await preflight(sample)).headers.get("access-control-allow-origin")).toBe(sample);
  });

  // @covers FR-01.71
  it.each(MODES)("$name: the operator-route guard refuses an Origin: null write, with or without fetch metadata", async ({ policy }) => {
    const audit: Array<{ outcome: string; reason?: string }> = [];
    const app = new Hono();
    app.post("/w", createOperatorRouteGuard({ policy: policy(), audit: (e) => audit.push(e) }), (c) => c.json({ ok: true }));
    for (const headers of [{ origin: "null" }, { origin: "null", "sec-fetch-site": "same-origin" }]) {
      const res = await app.request("/w", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
    expect(audit.every((e) => e.outcome === "refused")).toBe(true);
  });
});

describe("orgWriteGuard refuses Origin: null before anything else, whatever the mode", () => {
  const app = () => {
    const hono = new Hono();
    hono.post("/api/org/decisions/countersign", orgWriteGuard, (c) => c.json({ ok: true }));
    hono.post("/api/org/decisions/reject", orgWriteGuard, (c) => c.json({ ok: true }));
    hono.get("/api/org/leads", orgWriteGuard, (c) => c.json({ ok: true }));
    return hono;
  };

  // @covers FR-01.71
  it.each(["/api/org/decisions/countersign", "/api/org/decisions/reject"])("%s: a plain-http preflighted POST from a sandboxed page (Origin null, JSON, no fetch metadata) is 403 origin_null_refused", async (route) => {
    const res = await app().request(route, { method: "POST", headers: { origin: "null", "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "origin_null_refused" });
    const own = await app().request(route, { method: "POST", headers: { origin: "http://localhost:5173", "content-type": "application/json" }, body: "{}" });
    expect(own.status).toBe(200);
    const noOrigin = await app().request(route, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(noOrigin.status).toBe(200);
  });

  // @covers FR-01.71
  it("a read is not touched", async () => {
    expect((await app().request("/api/org/leads", { headers: { origin: "null" } })).status).toBe(200);
  });
});
