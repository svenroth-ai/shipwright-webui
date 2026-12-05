/*
 * org-learnings.test.ts — fold an assistant's learnings and the Inbox's fold
 * reminder (assistant-sessions WU 10, AS-16, decision 10): the list through
 * `leadwright learning list`, the operator's fold through `leadwright
 * learning fold --if-match <listHash>` behind the operator-route guard, and
 * the open `learning_fold` items of Leadwright's state file. The CLI is WU
 * B2's real client over a scripted spawn; every test writes into its own temp
 * leadsRoot.
 */
import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { Hono } from "hono";
import { createOrgApiRouter } from "../org.js";
import { createCliReadLimiter } from "../org-cli-read-gate.js";
import { registerLearningRoutes } from "../org-learnings.js";
import { runLeadwrightCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, refusal } from "../../core/leadwright-cli-client.test-fixtures.js";
import { makeAssistant } from "../../test/leadwright-state-fixture.js";
import { ASSISTANTS, HASH, line, listReply, leadsRoot, write, scripted, JSON_HEADERS, BROWSER } from "./org-learnings.fixtures.js";

describe("POST /api/org/leads/:leadId/learnings/list — `leadwright learning list`", () => {
  function app(runCli?: typeof runLeadwrightCli, { configured = true } = {}) {
    const hono = new Hono();
    registerLearningRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: configured ? CHECKOUT : undefined, runCli });
    return hono;
  }

  // @covers FR-01.71
  it("runs `learning list <id>` with no secret and returns each line's folded flag, unfolded, listHash and remind, never the host path", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: listReply("learning list", false), code: 0 }]);
    const res = await app(runCli).request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      lines: listReply("learning list", false).lines.map(({ line: n, text, hash, valid, folded }) => ({ line: n, text, hash, valid, folded })),
      unfolded: 5,
      listHash: HASH,
      remind: true,
    });
    expect(JSON.stringify(body)).not.toContain("C:/leads");
    expect(calls[0].args.slice(1)).toEqual(["learning", "list", "planner"]);
    expect(calls[0].stdin).toBe("");
    expect((calls[0].options.env as Record<string, string>).LEADWRIGHT_LEADS_ROOT).toBe(leadsRoot);
  });

  // @covers FR-01.71
  it("refuses a reply without a usable list hash or with a malformed line (502), and an unset checkout (503)", async () => {
    write();
    const bad = scripted([{ stdout: { ...listReply("learning list", false), listHash: "nope" }, code: 0 }]);
    expect((await app(bad.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    const badLine = scripted([{ stdout: { ...listReply("learning list", false), lines: [{ line: 0, text: "x", hash: HASH, valid: true, folded: false }] }, code: 0 }]);
    expect((await app(badLine.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    // WU 14C: a line without its hash cannot be edited or removed, so the whole list is refused rather than shown half-usable.
    const noHash = scripted([{ stdout: { ...listReply("learning list", false), lines: [{ line: 1, text: "x", valid: true, folded: false }] }, code: 0 }]);
    expect((await app(noHash.runCli).request("/api/org/leads/planner/learnings/list", { method: "POST" })).status).toBe(502);
    const res = await app(undefined, { configured: false }).request("/api/org/leads/planner/learnings/list", { method: "POST" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_not_configured" });
  });

  // @covers FR-01.71
  it("runs the list through the shared read limiter: concurrent lists of one assistant share one process, and past the cap the answer is 429 (WU 14C)", async () => {
    write();
    const { runCli, calls } = scripted([{ stdout: listReply("learning list", false), code: 0 }]);
    const hono = new Hono();
    registerLearningRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli, cliReads: createCliReadLimiter(1) });
    const post = () => hono.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    const [a, b] = await Promise.all([post(), post()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(calls).toHaveLength(1);

    write({ assistants: { ...ASSISTANTS, other: makeAssistant("other") } });
    const slow = new Promise<never>(() => {});
    const busyRun = vi.fn(() => slow);
    const full = new Hono();
    const limiter = createCliReadLimiter(1);
    registerLearningRoutes(full, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli: busyRun as never, cliReads: limiter });
    void full.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    await new Promise((r) => setImmediate(r));
    const refused = await full.request("/api/org/leads/other/learnings/list", { method: "POST", headers: JSON_HEADERS, body: "{}" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "leadwright_busy", retryable: true });
    expect(busyRun).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("never runs the CLI for an archived, unknown or malformed assistant id", async () => {
    write();
    const runCli = vi.fn();
    expect((await app(runCli).request("/api/org/leads/old/learnings/list", { method: "POST" })).status).toBe(403);
    expect((await app(runCli).request("/api/org/leads/nobody/learnings/list", { method: "POST" })).status).toBe(403);
    expect((await app(runCli).request("/api/org/leads/-x/learnings/list", { method: "POST" })).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("is mounted on the /api/org router behind its write guard: a cross-site or non-JSON POST is refused before the CLI", async () => {
    write();
    const router = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const crossSite = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { ...JSON_HEADERS, "sec-fetch-site": "cross-site" } });
    expect(crossSite.status).toBe(403);
    const sameSite = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { ...JSON_HEADERS, "sec-fetch-site": "same-site" } });
    expect(sameSite.status).toBe(403);
    const plain = await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: { "content-type": "text/plain" } });
    expect(plain.status).toBe(415);
    // A same-origin JSON POST reaches the route (no checkout configured here: 503, not a guard refusal).
    expect((await router.request("/api/org/leads/planner/learnings/list", { method: "POST", headers: BROWSER, body: "{}" })).status).toBe(503);
  });
});
