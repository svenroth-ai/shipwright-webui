/*
 * org-approvals.test.ts — the operator's approvals through Leadwright's CLI
 * and the list of what waits for the operator (assistant-sessions WU 6; AS-15,
 * AS-19, decision 8). The CLI is WU B2's real client over a scripted spawn
 * (it records argv, env and stdin); every test writes into its own temp
 * leadsRoot, never a real ~/.claude/leads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerApprovalRoutes, registerAssistantItemsRoute } from "../org-approvals.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, SECRET, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts", approver: "planner" }),
  old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active" }),
};

const AT = "2026-12-02T10:00:00Z";
const output = (over: Record<string, unknown> = {}) => ({ rev: 2, assistant: "planner", name: "Content plan", ref: "plans/week-49.md", status: "proposed", at: AT, ...over });
const item = (over: Record<string, unknown> = {}) => ({ rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open", ...over });

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-approvals-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function write(extra: Record<string, unknown> = {}) {
  writeLeadwrightState(leadsRoot, { ...leadwrightStateDoc(ASSISTANTS), outputs: { "out-1": output() }, items: { "item-1": item() }, ...extra });
}

function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runOperatorCli, calls };
}

const JSON_HEADERS = { "content-type": "application/json" };
const BROWSER = { ...JSON_HEADERS, "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

function app(runOperatorCli?: typeof runLeadwrightOperatorCli, policy: TrustedOriginPolicy = resolveTrustedOrigins({}), honoHost = "127.0.0.1") {
  const audit: OperatorRouteAuditEntry[] = [];
  const hono = new Hono();
  registerApprovalRoutes(hono, {
    leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy, audit: (e) => audit.push(e) }),
    runOperatorCli,
  });
  return { hono, audit };
}

/** The item revision the Inbox sends with a decision (WU 5): added to every item approve/decline body unless a test sets its own. */
const withRev = (route: string, body: unknown): unknown => (/\/items\/[^/]+\/(approve|decline)$/.test(route) && typeof body === "object" && body !== null && !("rev" in body) ? { rev: 1, ...(body as object) } : body);
const post = (hono: Hono, route: string, body: unknown = {}, headers: Record<string, string> = BROWSER) =>
  hono.request(route, { method: "POST", headers, body: JSON.stringify(withRev(route, body)) });

const itemReply = (command: "item approve" | "item decline", over: Record<string, unknown> = {}) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "item-1",
  kind: "output_approval",
  item: { rev: 2, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: command === "item approve" ? "approved" : "declined", decidedBy: "you" },
  output: { rev: 3, assistant: "planner", name: "Content plan", status: command === "item approve" ? "approved" : "rejected", at: AT, path: "C:/leads/x" },
  result: command === "item approve" ? "approved" : "rejected",
  event: "ev-1",
  ...over,
});

const trustReply = (command: "state trust set" | "state trust clear", over: Record<string, unknown> = {}) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "writer",
  approver: "planner",
  trusted: command === "state trust set",
  changed: true,
  assistant: { rev: 5, name: "Content writer" },
  confirmedUnchanged: 3,
  ...over,
});

describe("POST /api/org/items/:itemId/approve|decline — `leadwright item approve|decline`", () => {
  // @covers FR-01.71
  it("Approve on an open output_approval item calls the CLI once with the secret on stdin; the output reads approved", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: itemReply("item approve"), code: 0 }]);
    const { hono, audit } = app(runOperatorCli);
    const res = await post(hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ id: "item-1", kind: "output_approval", state: "approved", result: "approved", outputStatus: "approved" });
    // The write is ONE call (the other is the read-only contract check); the secret is on stdin only.
    expect(calls.map((c) => c.args.slice(1))).toEqual([["contract"], ["item", "approve", "item-1", "--if-match", "1", "--stdin"]]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
    expect(JSON.stringify(calls[1].options.env)).not.toContain(SECRET);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("C:/leads"); // the reply's host path is never forwarded
    expect((calls[1].options.env as Record<string, string>).LEADWRIGHT_LEADS_ROOT).toBe(leadsRoot);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ outcome: "passed", path: "/api/org/items/item-1/approve", userAgent: "test browser" });
  });

  // @covers FR-01.71
  it("Approve with a reason passes it as --reason=<text>, so a reason that starts with -- is a value, not an option", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: itemReply("item approve"), code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/items/item-1/approve", { reason: "--looks good\nship it" });
    expect(res.status).toBe(200);
    expect(calls[1].args.slice(1)).toEqual(["item", "approve", "item-1", "--reason=--looks good\nship it", "--if-match", "1", "--stdin"]);
  });

  // @covers FR-01.71
  it("Decline needs a reason (400, no CLI call) and then rejects the output", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: itemReply("item decline"), code: 0 }]);
    const { hono } = app(runOperatorCli);
    for (const body of [{}, { reason: "   " }]) {
      const res = await post(hono, "/api/org/items/item-1/decline", body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "reason_required" });
    }
    expect(calls).toHaveLength(0);
    const ok = await post(hono, "/api/org/items/item-1/decline", { reason: "Too long for the channel" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ id: "item-1", kind: "output_approval", state: "declined", result: "rejected", outputStatus: "rejected" });
    expect(calls[1].args.slice(1)).toEqual(["item", "decline", "item-1", "--reason=Too long for the channel", "--if-match", "1", "--stdin"]);
  });

  // @covers FR-01.71
  it.each([
    ["denied", 5, 403],
    ["validation", 3, 422],
    ["not-found", 6, 404],
    ["conflict", 4, 412],
    ["invalid-state", 7, 409],
  ])("when the CLI refuses (%s), the route returns the CLI's reason with its status and nothing else is called", async (code, exit, status) => {
    write();
    const refused = { ...refusal(code), command: "item approve", error: { code, message: `item item-1 is not open (${code})` } };
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: refused, code: exit }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.message).toBe(`item item-1 is not open (${code})`);
    expect(calls).toHaveLength(2);
  });

  // @covers FR-01.71
  it("a 502 with outcomeUnknown when the CLI gives no usable reply: the write may have run", async () => {
    write();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { runOperatorCli } = scripted([contractReply(), { stdout: "not json", code: 1 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_transport_failed", outcomeUnknown: true });
    warn.mockRestore();
  });

  // @covers FR-01.71
  it("a success reply for another item or without the decided state is 502 leadwright_reply_invalid", async () => {
    write();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bad of [itemReply("item approve", { id: "item-9" }), itemReply("item approve", { item: { state: "open" } })]) {
      const { runOperatorCli } = scripted([contractReply(), { stdout: bad, code: 0 }]);
      const res = await post(app(runOperatorCli).hono, "/api/org/items/item-1/approve");
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
    }
    warn.mockRestore();
  });

  // @covers FR-01.71
  it.each([
    ["an id that reads as an option", "/api/org/items/-x/approve", {}],
    ["an id with a path separator", "/api/org/items/a%2Fb/approve", {}],
    ["a reason with a control character", "/api/org/items/item-1/approve", { reason: "bad\u0007" }],
    ["a bidi override in the reason", "/api/org/items/item-1/approve", { reason: "a\u202Eb" }],
    ["a reason over 2000 characters", "/api/org/items/item-1/approve", { reason: "x".repeat(2001) }],
    ["a reason that is not text", "/api/org/items/item-1/approve", { reason: 7 }],
  ])("refuses %s with 400 before the CLI runs", async (_name, route, body) => {
    write();
    const { runOperatorCli, calls } = scripted([]);
    const res = await post(app(runOperatorCli).hono, route, body);
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("without leadwright.json the route answers 404 leadwright_absent and never starts the CLI; a damaged one is an error, not absent", async () => {
    const { runOperatorCli, calls } = scripted([]);
    const { hono } = app(runOperatorCli);
    const absent = await post(hono, "/api/org/items/item-1/approve");
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "leadwright_absent" });
    writeLeadwrightState(leadsRoot, "{ not json");
    const broken = await post(hono, "/api/org/items/item-1/approve");
    expect(broken.status).toBe(502);
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("an unset Leadwright checkout fails closed with 503 and no secret is read", async () => {
    write();
    const hono = new Hono();
    registerApprovalRoutes(hono, { leadsRoot, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined, operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }) });
    const res = await post(hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_not_configured" });
  });
});

describe("POST /api/org/outputs/:outputId/confirm — `leadwright output confirm`", () => {
  // @covers FR-01.71
  it("confirms an assistant's approval: `output confirm <id>` with the secret on stdin; the output reads approved", async () => {
    write();
    const reply = { contractVersion: 2, ok: true, command: "output confirm", id: "out-1", output: { status: "approved", path: "C:/x" }, result: "approved", item: null, event: "ev-2" };
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: reply, code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/outputs/out-1/confirm", { reason: "Reads fine" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "out-1", result: "approved", outputStatus: "approved" });
    expect(calls[1].args.slice(1)).toEqual(["output", "confirm", "out-1", "--reason=Reads fine", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
  });
});

describe("POST /api/org/leads/:leadId/trust — `leadwright state trust set|clear`", () => {
  // @covers FR-01.71
  it("switches trust on with fewer than 10 confirmed approvals: the warning is passed on and the call still succeeds", async () => {
    write();
    const warning = "only 3 approval(s) by 'planner' of 'writer' were confirmed unchanged (fewer than 10); trust is on anyway";
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust set", { warning }), code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "writer", approver: "planner", trusted: true, changed: true, confirmedUnchanged: 3, warning });
    expect(calls[1].args.slice(1)).toEqual(["state", "trust", "set", "writer", "--approver", "planner", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
  });

  // @covers FR-01.71
  it("switches trust off: `state trust clear`, no warning", async () => {
    write();
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: trustReply("state trust clear"), code: 0 }]);
    const res = await post(app(runOperatorCli).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "writer", approver: "planner", trusted: false, changed: true, confirmedUnchanged: 3, warning: null });
    expect(calls[1].args.slice(1, 4)).toEqual(["state", "trust", "clear"]);
  });

  // @covers FR-01.71
  it("passes Leadwright's refusal on (the approver is not the assistant's approver) and refuses a malformed request or an unknown assistant before the CLI", async () => {
    write();
    const refused = { ...refusal("validation"), command: "state trust set", error: { code: "validation", message: "the approver of 'writer' is 'planner', not 'boss'" } };
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: refused, code: 3 }]);
    const { hono } = app(runOperatorCli);
    const res = await post(hono, "/api/org/leads/writer/trust", { approver: "boss", trusted: true });
    expect(res.status).toBe(422);
    expect((await res.json()).message).toContain("not 'boss'");
    const before = calls.length;
    for (const body of [{}, { approver: "you", trusted: true }, { approver: "../x", trusted: true }, { approver: "planner", trusted: "yes" }]) {
      expect((await post(hono, "/api/org/leads/writer/trust", body)).status).toBe(400);
    }
    expect((await post(hono, "/api/org/leads/ghost/trust", { approver: "planner", trusted: true })).status).toBe(403);
    expect((await post(hono, "/api/org/leads/old/trust", { approver: "planner", trusted: true })).status).toBe(403);
    expect(calls).toHaveLength(before);
  });
});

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

describe("GET /api/org/assistant-items — what waits for the operator", () => {
  function items() {
    const hono = new Hono();
    registerAssistantItemsRoute(hono, { leadsRoot });
    return hono;
  }

  // @covers FR-01.71
  it("lists an open item with its assistant and output; learning_fold, decided and gone items are left out", async () => {
    write({
      items: {
        "item-1": item(),
        "item-2": item({ kind: "assistant_approval", assistant: "writer", ref: "out-1", at: "2026-12-02T09:00:00Z", sessionTaskId: "task-9" }),
        "item-3": item({ kind: "learning_fold", ref: undefined }),
        "item-4": item({ state: "approved", decidedBy: "you" }),
        "item-5": item({ state: "gone" }),
        "item-6": item({ kind: "brake", assistant: "ghost", ref: undefined, reason: "3 rounds", at: "2026-12-02T11:00:00Z" }),
        "item-7": item({ kind: "card_proposal", ref: "card-1", at: "2026-12-02T12:00:00Z" }),
      },
    });
    const res = await items().request("/api/org/assistant-items");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items.map((i: { itemId: string }) => i.itemId)).toEqual(["item-2", "item-1", "item-6", "item-7"]);
    expect(body.items[1]).toEqual({
      itemId: "item-1",
      kind: "output_approval",
      assistantId: "planner",
      assistantName: "Content planner",
      at: AT,
      reason: null,
      outputName: "Content plan",
      sessionTaskId: null,
      messageText: null,
      messageToName: null,
      watcher: null,
      rev: 1,
      decidedBy: null,
      consentText: null,
    });
    expect(JSON.stringify(body)).not.toContain("plans/week-49.md"); // WU 14D: the output's ref (maybe a host path) stays on the server
    expect(body.items[0]).toMatchObject({ assistantId: "writer", sessionTaskId: "task-9", kind: "assistant_approval" });
    // An unknown assistant shows its id; a kind without an output names none.
    expect(body.items[2]).toMatchObject({ assistantName: "ghost", outputName: null, reason: "3 rounds" });
  });

  // @covers FR-01.71
  it("no state file is 404 leadwright_absent (no Leadwright surface), a damaged items subtree is 502, never an empty list", async () => {
    const hono = items();
    const absent = await hono.request("/api/org/assistant-items");
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ error: "leadwright_absent" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    write({ items: { "item-1": { rev: 1, kind: "nonsense" } } });
    const broken = await hono.request("/api/org/assistant-items");
    expect(broken.status).toBe(502);
    expect((await broken.json()).error).toBe("leadwright_state_invalid");
    warn.mockRestore();
  });
});
