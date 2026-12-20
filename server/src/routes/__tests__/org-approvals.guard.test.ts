/*
 * org-approvals.guard.test.ts - guard cases of org-approvals.test (split out to keep each file under 300 lines; pure move).
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { contractReply } from "../../core/leadwright-cli-client.test-fixtures.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { output, item, write, scripted, JSON_HEADERS, BROWSER, app, post, itemReply, trustReply } from "./org-approvals.fixtures.js";

describe("the operator guard in front of every approval route (decision 5c, plain-http Tailscale 2026-12-01)", () => {
  const ROUTES: Array<[string, unknown]> = [
    ["/api/org/items/item-1/approve", {}],
    ["/api/org/items/item-1/decline", { reason: "no" }],
    ["/api/org/outputs/out-1/confirm", {}],
    ["/api/org/leads/writer/trust", { approver: "planner", trusted: true }],
  ];

  // @covers FR-01.71
  it.each(ROUTES)("%s: curl with no content type and no browser headers is still an audited 403, not an unaudited 415", async (route, body) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const { hono, audit } = app(runOperatorCli);
    const res = await hono.request(route, { method: "POST", headers: { "user-agent": "curl/8.5.0" }, body: JSON.stringify(body) });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_missing", userAgent: "curl/8.5.0" });
  });

  // @covers FR-01.71
  it.each(ROUTES)("%s: plain curl (no Origin, no Sec-Fetch-Site) answers 403, the CLI is not called, and the audit records the User-Agent", async (route, body) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const { hono, audit } = app(runOperatorCli);
    const res = await post(hono, route, body, { ...JSON_HEADERS, "user-agent": "curl/8.5.0" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
    expect(calls).toHaveLength(0);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_missing", path: route, userAgent: "curl/8.5.0" });
  });

  // @covers FR-01.71
  it.each(ROUTES)("%s: a cross-site page, an untrusted Origin and a form post never reach the CLI", async (route, body) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const { hono } = app(runOperatorCli);
    expect((await post(hono, route, body, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(hono, route, body, { ...BROWSER, origin: "https://evil.example" })).status).toBe(403);
    expect((await post(hono, route, body, { ...BROWSER, "content-type": "text/plain" })).status).toBe(415);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("a host bound beyond loopback/Tailscale refuses before the guard", async () => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const res = await post(app(runOperatorCli, resolveTrustedOrigins({}), "0.0.0.0").hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "host_not_allowed" });
    expect(calls).toHaveLength(0);
  });

  // `tailscale ip -4` answers the IP, `tailscale status --json` this machine's MagicDNS name. Dev mode
  // (`--vite-dev`, passed by npm run dev): the phone loads the client from Vite on 5173.
  const tailscale = resolveTrustedOrigins(
    { SHIPWRIGHT_NETWORK_PROFILE: "tailscale" },
    vi.fn((cmd: string) => (cmd.includes("status") ? JSON.stringify({ Self: { DNSName: "box.tail1234.ts.net." } }) : "100.64.0.1\n")),
    { viteDev: true },
  );

  // WU 6 final doubt review, binding for the 4A3 merge: under an any-origin policy (HONO_HOST, open profile) an
  // Origin without Sec-Fetch-Site proves nothing. A merge that took WU 6's side of the guard would pass these.
  // @covers FR-01.71
  it.each([
    ["item approve", "/api/org/items/item-1/approve", {}, "http://evil.example"],
    ["item approve", "/api/org/items/item-1/approve", {}, "null"],
    ["trust set", "/api/org/leads/writer/trust", { approver: "planner", trusted: true }, "http://evil.example"],
    ["trust set", "/api/org/leads/writer/trust", { approver: "planner", trusted: true }, "null"],
    ["trust clear", "/api/org/leads/writer/trust", { approver: "planner", trusted: false }, "http://evil.example"],
  ])("policy mode any (HONO_HOST): %s with no Sec-Fetch-Site and Origin %s is 403 operator_route_refused, the CLI never runs", async (_name, route, body, origin) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const any = resolveTrustedOrigins({ HONO_HOST: "100.64.0.1" });
    expect(any.mode).toBe("any");
    const { hono, audit } = app(runOperatorCli, any);
    const res = await post(hono, route, body, { ...JSON_HEADERS, origin });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "operator_route_refused", reason: "origin_untrusted" });
    expect(calls).toHaveLength(0);
    expect(audit[0]).toMatchObject({ outcome: "refused", reason: "origin_untrusted", origin });
  });

  // Operator decision 2026-12-02: trust set never rides on the Origin alone; item approve follows the exact-origin rule.
  // @covers FR-01.71
  it("no Sec-Fetch-Site with the exact own Origin: trust set is refused (sec_fetch_site_missing, audited, CLI not run), item approve and trust clear are accepted", async () => {
    write();
    const own = { ...JSON_HEADERS, origin: "http://box.tail1234.ts.net:5173", "user-agent": "Mozilla/5.0 (iPhone)" };
    const refusedCli = scripted([]);
    const refusedApp = app(refusedCli.runOperatorCli, tailscale);
    const set = await post(refusedApp.hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: true }, own);
    expect(set.status).toBe(403);
    expect(await set.json()).toEqual({ error: "operator_route_refused", reason: "sec_fetch_site_missing" });
    expect(refusedCli.calls).toHaveLength(0);
    expect(refusedApp.audit.map((e) => [e.outcome, e.reason])).toEqual([["passed", undefined], ["refused", "sec_fetch_site_missing"]]);

    const rejectTrust = scripted([]);
    const rejectApp = app(rejectTrust.runOperatorCli, tailscale);
    const deniedRejectionTrust = await post(rejectApp.hono, "/api/org/leads/writer/trust-rejections", { approver: "planner", trusted: true, rev: 3 }, own);
    expect(deniedRejectionTrust.status).toBe(403);
    expect(await deniedRejectionTrust.json()).toEqual({ error: "operator_route_refused", reason: "sec_fetch_site_missing" });
    expect(rejectTrust.calls).toHaveLength(0);

    const approve = scripted([contractReply(), { stdout: itemReply("item approve"), code: 0 }]);
    expect((await post(app(approve.runOperatorCli, tailscale).hono, "/api/org/items/item-1/approve", {}, own)).status).toBe(200);
    expect(approve.calls).toHaveLength(2);

    const clear = scripted([contractReply(), { stdout: trustReply("state trust clear"), code: 0 }]);
    expect((await post(app(clear.runOperatorCli, tailscale).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: false }, own)).status).toBe(200);
    expect(clear.calls[1].args.slice(1, 4)).toEqual(["state", "trust", "clear"]);
  });

  // @covers FR-01.71
  it("trust set over the https tailnet front (Sec-Fetch-Site: same-origin, portless Origin) succeeds", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust set"), code: 0 }]);
    const res = await post(app(runOperatorCli, tailscale).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: true }, {
      ...JSON_HEADERS,
      "sec-fetch-site": "same-origin",
      origin: "https://box.tail1234.ts.net",
    });
    expect(res.status).toBe(200);
    expect(calls[1].args.slice(1, 4)).toEqual(["state", "trust", "set"]);
  });

  // @covers FR-01.71
  it.each([
    ["another port on the same host", "http://box.tail1234.ts.net:8080"],
    ["another tailnet host", "http://other.tail1234.ts.net:5173"],
  ])("no Sec-Fetch-Site from %s: item approve and output confirm are refused before the CLI", async (_name, origin) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const { hono } = app(runOperatorCli, tailscale);
    for (const route of ["/api/org/items/item-1/approve", "/api/org/outputs/out-1/confirm"]) {
      const res = await post(hono, route, {}, { ...JSON_HEADERS, origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "operator_route_refused", reason: "origin_untrusted" });
    }
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it.each([
    ["the phone over HTTPS MagicDNS (Sec-Fetch-Site: same-origin)", { "sec-fetch-site": "same-origin", origin: "https://box.tail1234.ts.net:5173" }],
    ["the phone over plain-http MagicDNS (no Sec-Fetch-Site: a browser sends none to an insecure origin)", { origin: "http://box.tail1234.ts.net:5173" }],
    ["the phone over plain-http by Tailscale IP", { origin: "http://100.64.0.1:5173" }],
  ])("under the tailscale profile an approve from %s succeeds", async (_name, extra) => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: itemReply("item approve"), code: 0 }]);
    const { hono, audit } = app(runOperatorCli, tailscale);
    const res = await post(hono, "/api/org/items/item-1/approve", {}, { ...JSON_HEADERS, "user-agent": "Mozilla/5.0 (iPhone)", ...extra });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(audit[0]).toMatchObject({ outcome: "passed", userAgent: "Mozilla/5.0 (iPhone)" });
  });

  // @covers FR-01.71
  it("under the default (loopback) policy a *.ts.net origin is untrusted", async () => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const res = await post(app(runOperatorCli).hono, "/api/org/items/item-1/approve", {}, { ...JSON_HEADERS, origin: "http://box.tail1234.ts.net:5173" });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});
