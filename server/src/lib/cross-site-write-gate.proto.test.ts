/*
 * FR-01.31: the Origin-equals-Host comparison is scheme-aware. The scheme the browser used for that host is
 * X-Forwarded-Proto (first value; ws = http, wss = https; anything else is no match) and http when it is absent.
 * Without it a page at http://<name> (another app on port 80) would pass for the WebUI behind https://<name>.
 */
import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";

import { createTerminalUpgradeOriginCheck, mountCrossSiteGates } from "./cross-site-write-gate.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "./resolveTrustedOrigins.js";
import { requestLogger } from "../middleware/logger.js";

interface Case {
  mode: string;
  name: string;
  policy: (viteDev: boolean) => TrustedOriginPolicy;
  /** https://<name> (port-less) is an own origin of the policy, so the host comparison is not what decides. */
  httpsIsOwn: boolean;
  httpIsOwn: boolean;
}
const exec = () => vi.fn(() => "100.64.0.1\n");
const CASES: Case[] = [
  { mode: "loopback", name: "localhost", policy: (v) => resolveTrustedOrigins({}, undefined, { viteDev: v }), httpsIsOwn: false, httpIsOwn: false },
  { mode: "allowlist", name: "n.example", policy: (v) => resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "https://n.example,http://n.example" }, undefined, { viteDev: v }), httpsIsOwn: true, httpIsOwn: true },
  { mode: "profile-tailscale", name: "n.tail1.ts.net", policy: (v) => resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, exec(), { viteDev: v }), httpsIsOwn: false, httpIsOwn: false },
  { mode: "any", name: "n.tail1.ts.net", policy: (v) => resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }, undefined, { viteDev: v }), httpsIsOwn: false, httpIsOwn: false },
];

const appOf = (policy: TrustedOriginPolicy, viteDev: boolean) => {
  const app = new Hono();
  mountCrossSiteGates(app, policy, { viteDev, requestLogger });
  app.post("/api/thing", (c) => c.json({ ok: true }));
  return app;
};
/** true = the request AND the terminal upgrade pass, false = both refused; throws when they disagree. */
async function passes(policy: TrustedOriginPolicy, viteDev: boolean, h: Record<string, string>): Promise<boolean> {
  const req = (await appOf(policy, viteDev).request("http://127.0.0.1:3847/api/thing", { method: "POST", headers: h })).status === 200;
  const ws = createTerminalUpgradeOriginCheck(policy, viteDev)(h.origin ?? null, { req: { header: (n: string) => h[n.toLowerCase()] } } as never);
  if (req !== ws) throw new Error(`request ${req} and upgrade ${ws} disagree for ${JSON.stringify(h)}`);
  return req;
}

for (const c of CASES) {
  // @covers FR-01.31
  describe(`scheme-aware host comparison - ${c.mode}`, () => {
    const p = () => c.policy(false);
    it("http page, https front (X-Forwarded-Proto https): refused (unless the http origin is an own one)", async () => {
      expect(await passes(p(), false, { origin: `http://${c.name}`, host: c.name, "x-forwarded-proto": "https" })).toBe(c.httpIsOwn);
    });
    it("https page, https front: passes", async () => {
      expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name, "x-forwarded-proto": "https" })).toBe(true);
      expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name, "x-forwarded-proto": "wss" })).toBe(true);
    });
    it("https page with no X-Forwarded-Proto and a port-less Host: refused (unless it is an own origin)", async () => {
      expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name })).toBe(c.httpsIsOwn);
    });
    it("http page, plain http (no X-Forwarded-Proto), same host: passes", async () => {
      if (c.mode === "loopback") return; // an http://localhost page on port 80 is not the server on 3847; covered by the production case
      expect(await passes(p(), false, { origin: `http://${c.name}`, host: c.name })).toBe(true);
    });
    it("an unknown or empty X-Forwarded-Proto is no match, a comma list uses the first value", async () => {
      if (c.httpsIsOwn) return;
      for (const proto of ["gopher", "", "javascript"]) {
        expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name, "x-forwarded-proto": proto }), proto).toBe(false);
      }
      expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name, "x-forwarded-proto": "https, http" })).toBe(true);
      expect(await passes(p(), false, { origin: `https://${c.name}`, host: c.name, "x-forwarded-proto": "http,https" })).toBe(false);
    });
    it("dev proxy: the proto values Vite sends (http on a request, ws on an upgrade) keep it working; X-Forwarded-Host is scheme-checked too", async () => {
      const host = c.mode === "allowlist" ? "n.example:5173" : `${c.name}:5173`;
      if (c.mode === "allowlist") return; // allowlist entries here are port-less; the dev proxy shapes of the allowlist are in the shapes test
      for (const proto of ["http", "ws"]) {
        expect(await passes(c.policy(true), true, { origin: `http://${host}`, host: "127.0.0.1:3847", "x-forwarded-host": host, "x-forwarded-proto": proto }), proto).toBe(true);
      }
      expect(await passes(c.policy(true), true, { origin: `https://${host}`, host: "127.0.0.1:3847", "x-forwarded-host": host, "x-forwarded-proto": "http" })).toBe(false);
    });
  });
}

// @covers FR-01.31
describe("production shape stays", () => {
  it("http://localhost:3847 with Host localhost:3847 and no forwarded headers passes", async () => {
    expect(await passes(resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }), false, { origin: "http://localhost:3847", host: "localhost:3847" })).toBe(true);
  });
});
