/*
 * org-approvals.hardening.test.ts — what WU 14D tightened on the operator's
 * approval routes before the Inbox and the assistant page put one-click
 * Approve / Decline buttons on them (assistant-sessions, AS-19; the carried
 * WU 6 review items):
 *
 *   - an approve whose item does not read `approved` (or a decline that does
 *     not read `declined`) and a trust switch that does not read as asked are
 *     502 `leadwright_reply_invalid` with `outcomeUnknown`, never a 200 the
 *     buttons would trust;
 *   - a refusal never forwards a conflict's `current` record or a
 *     validation's `problems` (Leadwright's raw state, may name host paths);
 *   - a body over 8 KB is 413 before the CLI runs;
 *   - the trust switch answers 404 `leadwright_absent` without leadwright.json.
 *
 * The CLI is WU B2's real client over a scripted spawn; every test writes into
 * its own temp leadsRoot, never a real ~/.claude/leads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerApprovalRoutes } from "../org-approvals.js";
import { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, contractReply, refusal, scriptedSpawn, secretDeps, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Content writer", stage: "acts", approver: "planner" }),
};
const AT = "2026-12-02T10:00:00Z";

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-approvals-hardening-"));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function write() {
  writeLeadwrightState(leadsRoot, {
    ...leadwrightStateDoc(ASSISTANTS),
    outputs: { "out-1": { rev: 2, assistant: "planner", name: "Content plan", ref: "plans/week-49.md", status: "proposed", at: AT } },
    items: { "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" } },
  });
}

function app(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  const hono = new Hono();
  registerApprovalRoutes(hono, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    runOperatorCli,
  });
  return { hono, calls };
}

const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };
/** The item revision the Inbox sends with a decision (WU 5): added to every item approve/decline body unless a test sets its own. */
const withRev = (route: string, body: unknown): unknown => (/\/items\/[^/]+\/(approve|decline)$/.test(route) && typeof body === "object" && body !== null && !("rev" in body) ? { rev: 1, ...(body as object) } : body);
const post = (hono: Hono, route: string, body: unknown = {}) => hono.request(route, { method: "POST", headers: BROWSER, body: typeof body === "string" ? body : JSON.stringify(withRev(route, body)) });

const decided = (command: "item approve" | "item decline", state: string) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "item-1",
  kind: "output_approval",
  item: { rev: 2, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state, decidedBy: "you" },
  output: { status: state === "approved" ? "approved" : "rejected" },
  result: state === "approved" ? "approved" : "rejected",
  event: "ev-1",
});

const trustReply = (command: "state trust set" | "state trust clear", trusted: boolean) => ({
  contractVersion: 2,
  ok: true,
  command,
  id: "writer",
  approver: "planner",
  trusted,
  changed: true,
  confirmedUnchanged: 3,
});

describe("WU 14D: an approval reply must read as the button asked", () => {
  // @covers FR-01.71
  it("an approve whose item reads declined, and a decline whose item reads approved, are 502 with outcomeUnknown", async () => {
    write();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const approve = app([contractReply(), { stdout: decided("item approve", "declined"), code: 0 }]);
    const a = await post(approve.hono, "/api/org/items/item-1/approve");
    expect(a.status).toBe(502);
    expect(await a.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
    const decline = app([contractReply(), { stdout: decided("item decline", "approved"), code: 0 }]);
    const d = await post(decline.hono, "/api/org/items/item-1/decline", { reason: "Not this week" });
    expect(d.status).toBe(502);
    expect(await d.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.71
  it("the matching state is a 200 with exactly the projected fields", async () => {
    write();
    const { hono } = app([contractReply(), { stdout: decided("item approve", "approved"), code: 0 }]);
    const res = await post(hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "item-1", kind: "output_approval", state: "approved", result: "approved", outputStatus: "approved" });
  });

  // @covers FR-01.71
  it("a trust set answered trusted:false, or a clear answered trusted:true, is 502 with outcomeUnknown", async () => {
    write();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const set = await post(app([contractReply(), { stdout: trustReply("state trust set", false), code: 0 }]).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: true });
    expect(set.status).toBe(502);
    expect(await set.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
    const clear = await post(app([contractReply(), { stdout: trustReply("state trust clear", true), code: 0 }]).hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: false });
    expect(clear.status).toBe(502);
  });
});

describe("WU 14D: refusals reach the browser without Leadwright's raw state", () => {
  // @covers FR-01.71
  it.each([
    ["conflict", 4, 412, { current: { rev: 9, ref: "C:/leads/planner/work/plan.md" } }],
    ["validation", 3, 422, { problems: [{ path: "C:/leads/leadwright.json", message: "bad" }] }],
  ])("a %s refusal keeps its status and message but drops current / problems", async (code, exit, status, extra) => {
    write();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const refused = { ...refusal(code), command: "item approve", error: { code, message: "the item changed", ...extra } };
    const { hono } = app([contractReply(), { stdout: refused, code: exit }]);
    const res = await post(hono, "/api/org/items/item-1/approve");
    expect(res.status).toBe(status);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ error: code, message: "the item changed" });
    expect(JSON.parse(text)).not.toHaveProperty("current");
    expect(JSON.parse(text)).not.toHaveProperty("problems");
    expect(text).not.toContain("C:/leads");
  });
});

describe("WU 14D: body limit and presence gating", () => {
  // @covers FR-01.71
  it.each(["/api/org/items/item-1/approve", "/api/org/items/item-1/decline", "/api/org/outputs/out-1/confirm", "/api/org/leads/writer/trust"])(
    "%s: a body over 8 KB is 413 body_too_large and the CLI never runs",
    async (route) => {
      write();
      const { hono, calls } = app([]);
      const res = await post(hono, route, JSON.stringify({ reason: "x".repeat(9000) }));
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "body_too_large" });
      expect(calls).toHaveLength(0);
    },
  );

  // @covers FR-01.71
  it("the trust switch without leadwright.json is 404 leadwright_absent, like approve, and the CLI never runs", async () => {
    const { hono, calls } = app([]);
    const res = await post(hono, "/api/org/leads/writer/trust", { approver: "planner", trusted: false });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "leadwright_absent" });
    expect(calls).toHaveLength(0);
  });
});

describe("WU 14D: a design artifact cannot approve (the WU 4A3 self-approval path)", () => {
  // A design page is served into an opaque origin (`design-review/serve.ts`, CSP sandbox without allow-same-origin),
  // so its fetch carries `Origin: null`; a browser sends Sec-Fetch-Site cross-site for it, and even a forged
  // same-origin does not make "null" a trusted origin.
  // @covers FR-01.71
  it.each([
    ["/api/org/items/item-1/approve", {}],
    ["/api/org/items/item-1/decline", { reason: "not this one" }],
    ["/api/org/outputs/out-1/confirm", {}],
    ["/api/org/leads/writer/trust", { approver: "planner", trusted: true }],
  ])("%s from an opaque-origin design page is refused before the CLI", async (route, body) => {
    write();
    const { hono, calls } = app([]);
    for (const site of ["cross-site", "same-origin"]) {
      const res = await hono.request(route, { method: "POST", headers: { ...BROWSER, origin: "null", "sec-fetch-site": site }, body: JSON.stringify(body) });
      expect(res.status).toBe(403);
    }
    // Plain http (no fetch metadata at all): "null" must still not count as an own or allowed origin.
    const res = await hono.request(route, { method: "POST", headers: { "content-type": "application/json", "user-agent": "test browser", origin: "null" }, body: JSON.stringify(body) });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});
