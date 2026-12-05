/*
 * org-approvals.test.ts — the operator's approvals through Leadwright's CLI
 * and the list of what waits for the operator (assistant-sessions WU 6; AS-15,
 * AS-19, decision 8). The CLI is WU B2's real client over a scripted spawn
 * (it records argv, env and stdin); every test writes into its own temp
 * leadsRoot, never a real ~/.claude/leads.
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { Hono } from "hono";
import { registerApprovalRoutes } from "../org-approvals.js";
import { SECRET, contractReply, refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { output, item, leadsRoot, write, scripted, app, post, itemReply } from "./org-approvals.fixtures.js";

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
