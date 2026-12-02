/*
 * operator-route-guard.test.ts — the guard in front of every route acting
 * with Leadwright's operator secret (assistant-sessions WU B2, brief 5c).
 * The route behind it stands in for an operator CLI call: a refused request
 * must never reach it.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import { createOperatorRouteGuard, fileOperatorRouteAudit, type OperatorRouteAuditEntry } from "./operator-route-guard.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

const UA = "Mozilla/5.0 (test browser)";

function harness(policy: TrustedOriginPolicy) {
  const audit: OperatorRouteAuditEntry[] = [];
  const cli = vi.fn(() => ({ ok: true }));
  const app = new Hono();
  app.use("/api/operator/*", createOperatorRouteGuard({ policy, audit: (e) => audit.push(e), now: () => new Date("2026-11-30T12:00:00Z") }));
  app.post("/api/operator/approve", (c) => c.json(cli()));
  const post = (headers: Record<string, string>) =>
    app.request("/api/operator/approve", { method: "POST", headers: { "user-agent": UA, ...headers } });
  return { cli, audit, post };
}

const loopback = resolveTrustedOrigins({});
const tailscale = resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, vi.fn(() => "100.64.0.1\n"));

describe("operator-route guard (WU B2)", () => {
  // @covers FR-01.71
  it("passes a same-origin request from a trusted origin and audits its User-Agent", async () => {
    const { cli, audit, post } = harness(loopback);
    const res = await post({ "sec-fetch-site": "same-origin", origin: "http://localhost:5173" });
    expect(res.status).toBe(200);
    expect(cli).toHaveBeenCalledTimes(1);
    expect(audit).toEqual([
      {
        at: "2026-11-30T12:00:00.000Z",
        method: "POST",
        path: "/api/operator/approve",
        outcome: "passed",
        origin: "http://localhost:5173",
        secFetchSite: "same-origin",
        userAgent: UA,
      },
    ]);
  });

  // @covers FR-01.71
  it.each([
    ["Sec-Fetch-Site: same-site", { "sec-fetch-site": "same-site", origin: "http://localhost:5173" }, "sec_fetch_site_not_same_origin"],
    ["Sec-Fetch-Site: cross-site", { "sec-fetch-site": "cross-site", origin: "http://localhost:5173" }, "sec_fetch_site_not_same_origin"],
    ["Sec-Fetch-Site: none", { "sec-fetch-site": "none", origin: "http://localhost:5173" }, "sec_fetch_site_not_same_origin"],
    ["no Origin", { "sec-fetch-site": "same-origin" }, "origin_missing"],
    ["no Origin and no Sec-Fetch-Site (plain curl)", {}, "origin_missing"],
    ["no Sec-Fetch-Site and an untrusted Origin", { origin: "http://evil.example" }, "origin_untrusted"],
    ["an untrusted Origin", { "sec-fetch-site": "same-origin", origin: "http://evil.example" }, "origin_untrusted"],
    ["a *.ts.net Origin under the default (loopback) policy", { "sec-fetch-site": "same-origin", origin: "https://box.tail1234.ts.net:5173" }, "origin_untrusted"],
  ])("refuses %s with 403 and never calls the CLI; the refusal is audited", async (_name, headers, reason) => {
    const { cli, audit, post } = harness(loopback);
    const res = await post(headers as Record<string, string>);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "operator_route_refused", reason });
    expect(cli).not.toHaveBeenCalled();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason, userAgent: UA });
  });

  // @covers FR-01.71
  it("under the tailscale profile accepts a phone over HTTPS MagicDNS (a secure origin, so the browser sends Sec-Fetch-Site)", async () => {
    const { cli, post } = harness(tailscale);
    const res = await post({ "sec-fetch-site": "same-origin", origin: "https://box.tail1234.ts.net:5173" });
    expect(res.status).toBe(200);
    expect(cli).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it.each(["http://box.tail1234.ts.net:5173", "http://100.64.0.1:5173"])(
    "under the tailscale profile, Origin %s with Sec-Fetch-Site: same-origin passes",
    async (origin) => {
      const { cli, post } = harness(tailscale);
      const res = await post({ "sec-fetch-site": "same-origin", origin });
      expect(res.status).toBe(200);
      expect(cli).toHaveBeenCalledTimes(1);
    },
  );

  // Operator decision 2026-12-01: a browser on plain http over Tailscale sends no Sec-Fetch-Site, only its Origin.
  // @covers FR-01.71
  it.each(["http://box.tail1234.ts.net:5173", "http://100.64.0.1:5173"])(
    "under the tailscale profile accepts what a real phone browser sends over plain http from %s: a trusted Origin and no Sec-Fetch-Site",
    async (origin) => {
      const { cli, audit, post } = harness(tailscale);
      const res = await post({ origin, host: new URL(origin).host });
      expect(res.status).toBe(200);
      expect(cli).toHaveBeenCalledTimes(1);
      expect(audit[0]).toMatchObject({ outcome: "passed", origin, secFetchSite: null, userAgent: UA });
    },
  );

  // @covers FR-01.71
  it.each([
    ["another tailnet host's page", "http://x.othertailnet.ts.net:5173", "box.tail1234.ts.net:5173"],
    ["the right host on another port", "http://box.tail1234.ts.net:9999", "box.tail1234.ts.net:5173"],
    ["a request with no Host", "http://box.tail1234.ts.net:5173", undefined],
  ])("with no Sec-Fetch-Site, %s is refused: the Origin must name the host the request arrived on", async (_name, origin, host) => {
    const { cli, audit, post } = harness(tailscale);
    const res = await post({ origin, ...(host === undefined ? {} : { host }) });
    expect(res.status).toBe(403);
    expect(cli).not.toHaveBeenCalled();
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_host_mismatch" });
  });

  // @covers FR-01.71
  it("a request with no Origin and no Sec-Fetch-Site (plain curl to localhost) is refused with 403, the CLI is not called, and the audit records the User-Agent", async () => {
    const { cli, audit, post } = harness(loopback);
    const res = await post({ "user-agent": "curl/8.5.0" });
    expect(res.status).toBe(403);
    expect(cli).not.toHaveBeenCalled();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_missing", origin: null, secFetchSite: null, userAgent: "curl/8.5.0" });
  });

  // @covers FR-01.71
  it.each([
    ["the opaque Origin 'null' (sandboxed frame, file page)", "null"],
    ["another site's Origin, with no Sec-Fetch-Site", "http://evil.example"],
  ])("refuses %s under the default policy: the CLI is not called", async (_name, origin) => {
    const { cli, audit, post } = harness(loopback);
    const res = await post({ origin });
    expect(res.status).toBe(403);
    expect(cli).not.toHaveBeenCalled();
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_untrusted" });
  });

  // @covers FR-01.70
  it("an explicit WEBUI_TRUSTED_ORIGINS list is the policy when set (no second list)", async () => {
    const { post } = harness(resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "https://cc.example:8443" }));
    expect((await post({ "sec-fetch-site": "same-origin", origin: "https://cc.example:8443" })).status).toBe(200);
    expect((await post({ "sec-fetch-site": "same-origin", origin: "http://localhost:5173" })).status).toBe(403);
  });

  // @covers FR-01.70
  it("clips an oversized User-Agent in the audit", async () => {
    const { audit, post } = harness(loopback);
    await post({ "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "x".repeat(5000) });
    expect(audit[0].userAgent).toHaveLength(300);
  });

  // @covers FR-01.70
  it("fails closed when the audit line cannot be written: a passing call gets 503 and never reaches the CLI; a refusal stays 403", async () => {
    const cli = vi.fn(() => ({ ok: true }));
    const app = new Hono();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    app.use("/api/operator/*", createOperatorRouteGuard({ policy: loopback, audit: () => { throw new Error("ENOSPC"); } }));
    app.post("/api/operator/approve", (c) => c.json(cli()));
    const ok = await app.request("/api/operator/approve", { method: "POST", headers: { "sec-fetch-site": "same-origin", origin: "http://localhost:5173" } });
    expect(ok.status).toBe(503);
    expect(await ok.json()).toEqual({ error: "operator_route_audit_unavailable" });
    const refused = await app.request("/api/operator/approve", { method: "POST", headers: { "sec-fetch-site": "cross-site", origin: "http://localhost:5173" } });
    expect(refused.status).toBe(403);
    expect(cli).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  // @covers FR-01.70
  it("the file sink appends one JSON line per call in the given data folder", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wu-b2-operator-audit-"));
    try {
      const sink = fileOperatorRouteAudit(path.join(dir, "data"));
      const entry: OperatorRouteAuditEntry = {
        at: "2026-11-30T12:00:00.000Z",
        method: "POST",
        path: "/api/operator/approve",
        outcome: "refused",
        reason: "origin_missing",
        origin: null,
        secFetchSite: "same-origin",
        userAgent: UA,
      };
      sink(entry);
      sink({ ...entry, outcome: "passed", reason: undefined });
      const lines = readFileSync(path.join(dir, "data", "operator-route-audit.jsonl"), "utf8").trim().split("\n");
      expect(lines.map((l) => JSON.parse(l).outcome)).toEqual(["refused", "passed"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
