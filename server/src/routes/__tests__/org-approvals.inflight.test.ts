/*
 * org-approvals.inflight.test.ts — one decision per item at a time (assistant-sessions WU 7, from the 14D review).
 * The CLI call is not aborted when a client drops, so a reconnect, a second tab or a second device could send a
 * second `item approve` while the first still runs; the server answers 409 `decision_in_progress` instead of a second
 * CLI call. The operator CLI is a hand-driven promise; every test writes into its own temp leadsRoot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerApprovalRoutes } from "../org-approvals.js";
import type { LeadwrightCliOutcome, LeadwrightCliReply, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const AT = "2026-12-02T10:00:00Z";
const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test browser" };

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-approvals-inflight-"));
  writeLeadwrightState(leadsRoot, {
    ...leadwrightStateDoc({ planner: makeAssistant("planner", { name: "Content planner", stage: "proposes" }) }),
    outputs: { "out-1": { rev: 2, assistant: "planner", name: "Content plan", ref: "plan.md", status: "proposed", at: AT } },
    items: {
      "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" },
      "item-2": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" },
    },
  });
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

const approved = (id: string): LeadwrightCliOutcome => ({
  kind: "ok",
  reply: { contractVersion: 2, ok: true, command: "item approve", id, kind: "output_approval", item: { state: "approved" }, output: { status: "approved" }, result: "approved", event: null } as LeadwrightCliReply,
});

/** A CLI whose calls finish only when the test says so. */
function handDriven() {
  const pending: Array<(o: LeadwrightCliOutcome) => void> = [];
  const run = vi.fn(
    () =>
      new Promise<LeadwrightCliOutcome>((resolve) => {
        pending.push(resolve);
      }),
  );
  return { run: run as unknown as typeof runLeadwrightOperatorCli, calls: run, finish: (i: number, o: LeadwrightCliOutcome) => pending[i](o) };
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
/** The item revision the Inbox sends with a decision (WU 5): added to every item approve/decline body unless a test sets its own. */
const withRev = (route: string, body: unknown): unknown => (/\/items\/[^/]+\/(approve|decline)$/.test(route) && typeof body === "object" && body !== null && !("rev" in body) ? { rev: 1, ...(body as object) } : body);
const post = (hono: Hono, route: string, body: unknown = {}) => hono.request(route, { method: "POST", headers: BROWSER, body: JSON.stringify(withRev(route, body)) });
const tick = () => new Promise((r) => setTimeout(r, 60));

describe("one decision per item at a time", () => {
  // @covers FR-01.71
  it("a second approve of the same item while the first runs is 409 decision_in_progress and runs no second CLI call; afterwards the item can be decided again", async () => {
    const cli = handDriven();
    const hono = app(cli.run);
    const first = post(hono, "/api/org/items/item-1/approve");
    await tick();
    const second = await post(hono, "/api/org/items/item-1/approve");
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "decision_in_progress", retryable: true });
    expect(cli.calls).toHaveBeenCalledTimes(1);
    cli.finish(0, approved("item-1"));
    expect((await first).status).toBe(200);
    const again = post(hono, "/api/org/items/item-1/approve");
    await tick();
    expect(cli.calls).toHaveBeenCalledTimes(2);
    cli.finish(1, approved("item-1"));
    expect((await again).status).toBe(200);
  });

  // @covers FR-01.71
  it("an approve and a decline of the same item share the guard; another item is not held", async () => {
    const cli = handDriven();
    const hono = app(cli.run);
    const first = post(hono, "/api/org/items/item-1/approve");
    await tick();
    expect((await post(hono, "/api/org/items/item-1/decline", { reason: "no" })).status).toBe(409);
    const other = post(hono, "/api/org/items/item-2/approve");
    await tick();
    expect(cli.calls).toHaveBeenCalledTimes(2);
    cli.finish(0, approved("item-1"));
    cli.finish(1, approved("item-2"));
    expect((await first).status).toBe(200);
    expect((await other).status).toBe(200);
  });

  // @covers FR-01.71
  it("a refused or failing call releases the item (a failed decision never locks it)", async () => {
    const cli = handDriven();
    const hono = app(cli.run);
    const first = post(hono, "/api/org/items/item-1/approve");
    await tick();
    cli.finish(0, { kind: "not_configured" });
    expect((await first).status).toBeGreaterThanOrEqual(400);
    const retry = post(hono, "/api/org/items/item-1/approve");
    await tick();
    expect(cli.calls).toHaveBeenCalledTimes(2);
    cli.finish(1, approved("item-1"));
    expect((await retry).status).toBe(200);
  });

  // @covers FR-01.71
  it("regression guard: an unfinished first request keeps the item held (a 409 for the second) until the CLI call ends", async () => {
    const cli = handDriven();
    const hono = app(cli.run);
    const controller = new AbortController();
    const first = hono.request("/api/org/items/item-1/approve", { method: "POST", headers: BROWSER, body: JSON.stringify({ rev: 1 }), signal: controller.signal }).catch(() => null);
    await tick();
    controller.abort();
    await tick();
    expect((await post(hono, "/api/org/items/item-1/approve")).status).toBe(409);
    cli.finish(0, approved("item-1"));
    await first;
    const after = post(hono, "/api/org/items/item-1/approve");
    await tick();
    cli.finish(1, approved("item-1"));
    expect((await after).status).toBe(200);
  });
});
