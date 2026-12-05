/*
 * org-approvals.rev.test.ts — the Inbox's decisions carry the item revision as `--if-match <rev>` and the in-flight key of
 * a decision is released only when the CLI child is really gone (wake-session WU 5, FR-01.79; carry-over of the WU 12
 * close-out: "the in-flight decision key is released before the tree kill; a retry can start a second `item approve`").
 * The operator CLI is a stub that reports a scripted outcome and the child's real end by hand; every test writes into
 * its own temp leadsRoot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerApprovalRoutes } from "../org-approvals.js";
import { EXCLUSIVE_HOLD_CAP_MS } from "../org-exclusive.js";
import type { LeadwrightCliOutcome, LeadwrightCliReply, RunLeadwrightCliOptions, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const AT = "2026-12-02T10:00:00Z";
const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-approvals-rev-"));
  writeLeadwrightState(leadsRoot, {
    ...leadwrightStateDoc({ planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }) }),
    items: { "item-1": { rev: 4, kind: "task_proposal", assistant: "planner", at: AT, state: "open", reason: "task proposal 'x': y" } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(leadsRoot, { recursive: true, force: true });
});

const approved = (id: string): LeadwrightCliOutcome => ({
  kind: "ok",
  reply: { contractVersion: 2, ok: true, command: "item approve", id, kind: "task_proposal", item: { state: "approved" }, event: null } as LeadwrightCliReply,
});
const killedAtDeadline: LeadwrightCliOutcome = { kind: "transport_failed", code: "not_run", reason: "leadwright item approve item-1 timed out after 45000ms", outcomeUnknown: true };

interface Call {
  args: string[];
  /** The child's real end, as the process layer reports it. */
  closed: () => void;
}

/** A CLI that answers each call with the next scripted outcome at once; the child "ends" only when the test calls `closed`. */
function scripted(outcomes: LeadwrightCliOutcome[]) {
  const calls: Call[] = [];
  const run = vi.fn(async (_checkout: string | undefined, args: string[], options: RunLeadwrightCliOptions = {}) => {
    calls.push({ args, closed: () => options.onClosed?.() });
    return outcomes[calls.length - 1] ?? approved("item-1");
  });
  return { run: run as unknown as typeof runLeadwrightOperatorCli, calls };
}

function app(run: typeof runLeadwrightOperatorCli) {
  const hono = new Hono();
  registerApprovalRoutes(hono, {
    leadsRoot,
    honoHost: "127.0.0.1",
    leadwrightCheckoutRoot: CHECKOUT,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    runOperatorCli: run,
  });
  return hono;
}
const post = (hono: Hono, route: string, body: unknown) => hono.request(route, { method: "POST", headers: BROWSER, body: JSON.stringify(body) });

describe("an Inbox decision carries the revision it saw", () => {
  // @covers FR-01.79
  it("Approve and Decline send --if-match <rev> to the CLI", async () => {
    const cli = scripted([approved("item-1"), { kind: "ok", reply: { contractVersion: 2, ok: true, command: "item decline", id: "item-1", kind: "task_proposal", item: { state: "declined" }, event: null } as LeadwrightCliReply }]);
    const hono = app(cli.run);
    expect((await post(hono, "/api/org/items/item-1/approve", { rev: 4 })).status).toBe(200);
    cli.calls[0].closed();
    expect((await post(hono, "/api/org/items/item-1/decline", { rev: 4, reason: "not now" })).status).toBe(200);
    expect(cli.calls.map((c) => c.args)).toEqual([
      ["item", "approve", "item-1", "--if-match", "4"],
      ["item", "decline", "item-1", "--reason=not now", "--if-match", "4"],
    ]);
  });

  // @covers FR-01.79
  it.each([[undefined], [0], [-1], [1.5], ["4"], [null], [Number.MAX_SAFE_INTEGER + 1]])("a decision without a usable rev (%s) is 400 rev_required and starts no CLI", async (rev) => {
    const cli = scripted([]);
    const hono = app(cli.run);
    const res = await post(hono, "/api/org/items/item-1/approve", rev === undefined ? {} : { rev });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "rev_required" });
    expect((await post(hono, "/api/org/items/item-1/decline", rev === undefined ? { reason: "x" } : { rev, reason: "x" })).status).toBe(400);
    expect(cli.calls).toHaveLength(0);
  });

  // @covers FR-01.79
  it("a stale revision comes back as conflict, nothing is approved, and Leadwright's current record stays on the server", async () => {
    const conflict: LeadwrightCliOutcome = {
      kind: "refused",
      exit: "conflict",
      reply: { contractVersion: 2, ok: false, command: "item approve", error: { code: "conflict", message: "the item changed since revision 3", current: { rev: 4, state: "open", reason: "C:/leads/secret" } } } as LeadwrightCliReply,
    };
    const cli = scripted([conflict]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post(app(cli.run), "/api/org/items/item-1/approve", { rev: 3 });
    expect(res.status).toBe(412);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ error: "conflict", message: "the item changed since revision 3" });
    expect(text).not.toContain("C:/leads");
    expect(cli.calls[0].args).toContain("3");
  });
});

describe("the in-flight key follows the child, not the promise (a timeout is not an end)", () => {
  // @covers FR-01.79
  it("an Approve whose call timed out keeps the key: a second click starts no second `item approve` while the child lives, and works once it is gone", async () => {
    const cli = scripted([killedAtDeadline, approved("item-1")]);
    const hono = app(cli.run);
    const first = await post(hono, "/api/org/items/item-1/approve", { rev: 4 });
    expect(first.status).toBeGreaterThanOrEqual(500); // the outcome is unknown: the buttons re-read before they come back
    expect((await first.json()) as { outcomeUnknown?: boolean }).toMatchObject({ outcomeUnknown: true });
    const during = await post(hono, "/api/org/items/item-1/approve", { rev: 4 });
    expect(during.status).toBe(409);
    expect(await during.json()).toEqual({ error: "decision_in_progress", retryable: true });
    expect(cli.calls).toHaveLength(1);
    cli.calls[0].closed(); // the tree kill ended the child
    expect((await post(hono, "/api/org/items/item-1/approve", { rev: 4 })).status).toBe(200);
    expect(cli.calls).toHaveLength(2);
  });

  // @covers FR-01.79
  it("a child that never reports its end frees the key at the hold cap at the latest", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const cli = scripted([killedAtDeadline, approved("item-1")]);
    const hono = app(cli.run);
    await post(hono, "/api/org/items/item-1/approve", { rev: 4 });
    expect((await post(hono, "/api/org/items/item-1/decline", { rev: 4, reason: "no" })).status).toBe(409); // approve and decline share the key
    await vi.advanceTimersByTimeAsync(EXCLUSIVE_HOLD_CAP_MS - 1);
    expect((await post(hono, "/api/org/items/item-1/approve", { rev: 4 })).status).toBe(409);
    await vi.advanceTimersByTimeAsync(2);
    expect((await post(hono, "/api/org/items/item-1/approve", { rev: 4 })).status).toBe(200);
    expect(cli.calls).toHaveLength(2);
  });
});
