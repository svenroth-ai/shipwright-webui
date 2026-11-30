import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, lstatSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createOrgApiRouter } from "../org.js";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";

/*
 * GET /api/org/leads — staleness + beat-register health
 * (iterate-2026-09-06-org-lead-staleness-register, FR-04.06 / FR-04.41).
 * Split out of org.test.ts to keep both files under the 300-line
 * convention (same precedent as org-charter-write.test.ts). The composite
 * roster read must surface the staleness verdict and the beat-register
 * health verbatim — never recomputed, never discarded, and a read failure
 * must never be silently reported as "clear" (see `types/org.ts`'s
 * `LeadRegisterView` doc comment).
 */
/** Event-woken: no cadence, so staleness cannot be resolved. */
const CHART = {
  "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead", wake: { event: { type: "task_done" } } }),
};

const CHART_WITH_CRON = {
  // every 5 min -> 15 min stale threshold
  "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead", wake: { schedule: "*/5 * * * *" } }),
};

describe("GET /api/org/leads — staleness + beat-register health (FR-04.06 / FR-04.41)", () => {
  let leadsRoot: string;

  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "org-api-fixture-"));
  });

  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  // @covers FR-01.71
  it("a last run well past 3x cadence reads staleness: 'stale', threaded through 'now'", async () => {
    writeAssistants(leadsRoot, CHART_WITH_CRON);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "last-run.json"),
      JSON.stringify({
        lastRunAt: new Date(Date.now() - 40 * 60_000).toISOString(),
        sessionId: "11111111-1111-1111-1111-111111111111",
      }),
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const now = body.leads[0].now;
    expect(now.state).toBe("resting");
    expect(now.lastRun.measured).toBe(true);
    expect(now.lastRun.staleness).toBe("stale");
    expect(now.lastRun.cadenceUnresolvedReason).toBeUndefined();
  });

  // @covers FR-01.71
  it("an event-woken assistant reads staleness: 'unknown' with reason not_scheduled, never fabricated as fresh", async () => {
    // An `{ event }` wake has no cron, so there is no cadence to measure
    // staleness against. `invalid_cron` is a DIFFERENT, narrower case: a
    // schedule present as a string but unparseable (below).
    writeAssistants(leadsRoot, CHART);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "last-run.json"),
      JSON.stringify({
        lastRunAt: new Date(Date.now() - 60_000).toISOString(),
        sessionId: "11111111-1111-1111-1111-111111111111",
      }),
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const now = body.leads[0].now;
    expect(now.lastRun.staleness).toBe("unknown");
    expect(now.lastRun.cadenceUnresolvedReason).toBe("not_scheduled");
  });

  // @covers FR-01.71
  it("an unparseable schedule string reads staleness: 'unknown' with reason 'invalid_cron'", async () => {
    const chartWithBadCron = {
      "acme-lead": makeAssistant("acme-lead", { wake: { schedule: "not a cron" } }),
    };
    writeAssistants(leadsRoot, chartWithBadCron);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "last-run.json"),
      JSON.stringify({
        lastRunAt: new Date(Date.now() - 60_000).toISOString(),
        sessionId: "11111111-1111-1111-1111-111111111111",
      }),
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const now = body.leads[0].now;
    expect(now.lastRun.staleness).toBe("unknown");
    expect(now.lastRun.cadenceUnresolvedReason).toBe("invalid_cron");
  });

  // @covers FR-01.71
  it("an open beat-register entry surfaces on 'register' AND keeps 'now.state' === 'running' (unchanged)", async () => {
    writeAssistants(leadsRoot, CHART);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    const entry = {
      sessionId: "22222222-2222-2222-2222-222222222222",
      beatId: "beat-1",
      leadId: "acme-lead",
      pid: 4242,
      startedAt: "2026-09-06T00:00:00Z",
      closedAt: null,
    };
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "beat-register.json"),
      JSON.stringify({ version: 1, entries: [entry] }),
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const leadEntry = body.leads[0];
    expect(leadEntry.now).toEqual({ state: "running" });
    expect(leadEntry.register).toEqual({ leadId: "acme-lead", status: "open", entry });
  });

  // @covers FR-01.71
  it("a clear register reads register.status === 'clear' (steady state, unchanged from before this field existed)", async () => {
    writeAssistants(leadsRoot, CHART);
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    expect(body.leads[0].register).toEqual({ leadId: "acme-lead", status: "clear" });
  });

  // @covers FR-01.71
  it("a symlinked beat-register.json degrades 'now' to not-measured AND 'register' to unknown — NEVER 'clear' (internal-plan-review fix, HIGH)", async () => {
    writeAssistants(leadsRoot, CHART);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    const app = createOrgApiRouter({
      leadsRoot,
      honoHost: "127.0.0.1",
      lstatSync: (p) =>
        path.basename(p) === "beat-register.json" ? { isSymbolicLink: () => true } : lstatSync(p),
    });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const leadEntry = body.leads[0];
    expect(leadEntry.now).toEqual({ state: "not-measured" });
    expect(leadEntry.register).toEqual({ leadId: "acme-lead", status: "unknown" });
  });

  // @covers FR-01.71
  it("a corrupt beat-register.json also degrades 'register' to unknown, not 'clear'", async () => {
    writeAssistants(leadsRoot, CHART);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    writeFileSync(path.join(leadsRoot, "acme-lead", "beat-register.json"), "{not json", "utf8");
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    expect(body.leads[0].now).toEqual({ state: "not-measured" });
    expect(body.leads[0].register).toEqual({ leadId: "acme-lead", status: "unknown" });
  });

  // @covers FR-01.71
  it("a duplicate-session-id fault surfaces on 'register' too (both fields see the SAME read, not two)", async () => {
    writeAssistants(leadsRoot, CHART);
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    const dup = [
      {
        sessionId: "33333333-3333-3333-3333-333333333333",
        beatId: "beat-a",
        leadId: "acme-lead",
        pid: 1,
        startedAt: "2026-09-06T00:00:00Z",
        closedAt: null,
      },
      {
        sessionId: "33333333-3333-3333-3333-333333333333",
        beatId: "beat-b",
        leadId: "acme-lead",
        pid: 2,
        startedAt: "2026-09-06T01:00:00Z",
        closedAt: null,
      },
    ];
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "beat-register.json"),
      JSON.stringify({ version: 1, entries: dup }),
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/leads");
    const body = await res.json();
    const leadEntry = body.leads[0];
    expect(leadEntry.now).toEqual({ state: "needs-attention", reason: "duplicate-session" });
    expect(leadEntry.register).toEqual({
      leadId: "acme-lead",
      status: "fault",
      reason: "duplicate-session-id",
      sessionId: "33333333-3333-3333-3333-333333333333",
      entries: dup,
    });
  });
});
