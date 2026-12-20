/*
 * FR-01.31 E-11: the header shapes the real stacks send, for every policy mode, through the real mount function
 * (HTTP write) and the real terminal upgrade check (WebSocket). The development proxy (client/vite.config.ts) sets
 * X-Forwarded-Host to the browser's host on requests AND on upgrades and rewrites Host to the server.
 */
import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";

import { createTerminalUpgradeOriginCheck, mountCrossSiteGates } from "./cross-site-write-gate.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "./resolveTrustedOrigins.js";
import { requestLogger } from "../middleware/logger.js";

const tsExec = () => vi.fn(() => "100.64.0.1\n");

interface Stack {
  mode: string;
  policy: (viteDev: boolean) => TrustedOriginPolicy;
  /** The browser-facing host the user types, without the port. */
  host: string;
  /** The server's own port as the production shape sees it. */
  prodHost: string;
}

const STACKS: Stack[] = [
  { mode: "loopback", policy: (v) => resolveTrustedOrigins({}, undefined, { viteDev: v }), host: "127.0.0.1", prodHost: "127.0.0.1:3847" },
  { mode: "allowlist", policy: (v) => resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "http://ui.example:5173,http://ui.example:3847" }, undefined, { viteDev: v }), host: "ui.example", prodHost: "ui.example:3847" },
  { mode: "profile-tailscale", policy: (v) => resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tsExec(), { viteDev: v }), host: "100.64.0.1", prodHost: "100.64.0.1:3847" },
  { mode: "any", policy: (v) => resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }, undefined, { viteDev: v }), host: "192.168.1.5", prodHost: "192.168.1.5:3847" },
];

function appOf(policy: TrustedOriginPolicy, viteDev: boolean) {
  const app = new Hono();
  mountCrossSiteGates(app, policy, { viteDev, requestLogger });
  app.post("/api/thing", (c) => c.json({ ok: true }));
  return app;
}
const post = (app: Hono, headers: Record<string, string>) => app.request("http://127.0.0.1:3847/api/thing", { method: "POST", headers });
const ws = (policy: TrustedOriginPolicy, viteDev: boolean, headers: Record<string, string>) =>
  createTerminalUpgradeOriginCheck(policy, viteDev)(headers.origin ?? null, { req: { header: (n: string) => headers[n.toLowerCase()] } } as never);

for (const s of STACKS) {
  // @covers FR-01.31
  describe(`header shapes of the real stacks - ${s.mode}`, () => {
    it("mode is as intended", () => expect(s.policy(false).mode).toBe(s.mode));

    it("production: Origin equals Host, no forwarded host, viteDev false - request and upgrade pass", async () => {
      const h = { origin: `http://${s.prodHost}`, host: s.prodHost };
      expect((await post(appOf(s.policy(false), false), h)).status).toBe(200);
      expect(ws(s.policy(false), false, h)).toBe(true);
    });

    it("dev proxy: Origin <host>:5173, Host rewritten to the server, X-Forwarded-Host <host>:5173, viteDev true - request and upgrade pass", async () => {
      const h = { origin: `http://${s.host}:5173`, host: "127.0.0.1:3847", "x-forwarded-host": `${s.host}:5173` };
      expect((await post(appOf(s.policy(true), true), h)).status).toBe(200);
      expect(ws(s.policy(true), true, h)).toBe(true);
    });

    it("dev proxy, a page of ANOTHER host: its Origin does not equal the forwarded host - refused", async () => {
      const h = { origin: "http://evil.example:5173", host: "127.0.0.1:3847", "x-forwarded-host": `${s.host}:5173` };
      expect((await post(appOf(s.policy(true), true), h)).status).toBe(403);
      expect(ws(s.policy(true), true, h)).toBe(false);
    });
  });
}

// @covers FR-01.31
describe("the pre-fix dev shape is refused (documented)", () => {
  it("mode any, viteDev true, no X-Forwarded-Host (what the dev proxy sent on upgrades before it set the header): refused", async () => {
    const any = STACKS[3]!;
    const h = { origin: `http://${any.host}:5173`, host: "127.0.0.1:3847" };
    expect((await post(appOf(any.policy(true), true), h)).status).toBe(403);
    expect(ws(any.policy(true), true, h)).toBe(false);
  });
});
