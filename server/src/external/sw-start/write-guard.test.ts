/*
 * The write routes of a 2.0 project behind the operator-route guard: who is
 * refused, what the WebUI's own page sends, and the audit line. Invented values.
 */
import { describe, expect, it, vi } from "vitest";

import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { createSwStartRouter } from "./routes.js";

const tailnetExec = (cmd: string) => (cmd.includes("status") ? JSON.stringify({ Self: { DNSName: "machine.invented.ts.net." } }) : "100.64.0.1\n");

const WRITES = [
  "/api/external/projects/p1/sw-changes",
  "/api/external/projects/p1/sw-changes/a-button/continue",
  "/api/external/projects/p1/sw-changes/a-button/stop",
  "/api/external/projects/p1/sw-changes/a-button/message",
  "/api/external/projects/p1/sw-campaigns/first/start",
];

function setup(env: Record<string, string>) {
  const audit: OperatorRouteAuditEntry[] = [];
  const spawn = vi.fn(async () => ({ code: 1, stdout: "", stderr: "invented" }));
  const app = createSwStartRouter({
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    spawn, dataDir: "/data", hasEntry: () => true,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins(env, tailnetExec), audit: (e) => void audit.push(e) }),
  });
  const send = (url: string, headers: Record<string, string>) => app.request(url, { method: "POST", headers, body: "{}" });
  return { send, spawn, audit };
}

const own = { origin: "http://localhost:3847", "sec-fetch-site": "same-origin" };

// @covers FR-01.01
describe("a write to a Shipwright 2.0 project", () => {
  it.each(WRITES)("is refused without an Origin or from a foreign one, and audited: %s", async (url) => {
    const { send, spawn, audit } = setup({});
    for (const headers of [{}, { origin: "http://evil.invalid" }, { origin: "http://localhost:3847", "sec-fetch-site": "cross-site" }]) {
      expect((await send(url, headers as Record<string, string>)).status).toBe(403);
    }
    expect(spawn).not.toHaveBeenCalled();
    expect(audit.map((e) => e.outcome)).toEqual(["refused", "refused", "refused"]);
  });

  it.each(WRITES)("passes for the WebUI's own page: %s", async (url) => {
    const loopback = setup({});
    expect((await loopback.send(url, own)).status).not.toBe(403);
    expect(loopback.audit.map((e) => e.outcome)).toEqual(["passed"]);
    const tailnet = setup({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" });
    // A phone on plain http sends no Sec-Fetch-Site: the WebUI's own origin is all there is.
    expect((await tailnet.send(url, { origin: "http://machine.invented.ts.net:3847" })).status).not.toBe(403);
  });

  it("is refused under the open profile over plain http, and passes over a secure page", async () => {
    const open = setup({ SHIPWRIGHT_NETWORK_PROFILE: "open" });
    expect((await open.send(WRITES[0], { origin: "http://localhost:3847" })).status).toBe(403);
    expect((await open.send(WRITES[0], own)).status).not.toBe(403);
  });

  it("leaves the preview open: it runs nothing and writes no audit line", async () => {
    const { send, spawn, audit } = setup({});
    expect((await send("/api/external/projects/p1/sw-changes/preview", {})).status).not.toBe(403);
    expect(spawn).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it("is refused when no guard is wired", async () => {
    const app = createSwStartRouter({ getProjectById: () => undefined });
    expect((await app.request(WRITES[0], { method: "POST" })).status).toBe(503);
  });
});
