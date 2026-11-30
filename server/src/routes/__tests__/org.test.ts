import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createOrgApiRouter } from "../org.js";
import { makeAssistant, writeAssistants, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

// The "file GET" / "charter PUT" / mount-collision (AC-9) groups live in the
// sibling org-charter-write.test.ts, and staleness + beat-register health
// (FR-04.06 / FR-04.41) live in org-leads-staleness-register.test.ts — both
// split out to keep every file under the 300-line convention.
const CHART = {
  "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead", wake: { event: { type: "triage_entry" } } }),
};

/** assistant-sessions WU B1 AC: two assistants, no org-chart.json anywhere. */
const TWO_ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Planner", stage: "proposes" }),
  writer: makeAssistant("writer", { name: "Writer", reports_to: "planner", stage: "acts", status: "inactive" }),
};

// @covers FR-01.71
describe("createOrgApiRouter — /api/org/* plain-surface proxy", () => {
  let leadsRoot: string;

  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "org-api-fixture-"));
  });

  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  describe("host allowlist", () => {
    it("GET /api/org/org-chart — disallowed host is 403 host_not_allowed", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "0.0.0.0" });
      const res = await app.request("/api/org/org-chart");
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe("host_not_allowed");
    });

    it("Tailscale-range host is allowed through the gate", async () => {
      const res = await createOrgApiRouter({
        leadsRoot,
        honoHost: "100.64.1.2",
      }).request("/api/org/org-chart");
      expect(res.status).toBe(404); // reaches the handler — no leadwright.json yet
    });
  });

  describe("GET /api/org/org-chart", () => {
    it("forwards leadwright_absent as 404 (the nav-gating signal)", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/org-chart");
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("leadwright_absent");
    });

    it("forwards leadwright_state_invalid as 502 (distinct from absent)", async () => {
      writeLeadwrightState(leadsRoot, "{not json");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/org-chart");
      expect(res.status).toBe(502);
      expect((await res.json()).error).toBe("leadwright_state_invalid");
    });

    it("returns both assistants with stage and status, with no org-chart.json on disk", async () => {
      writeAssistants(leadsRoot, TWO_ASSISTANTS);
      expect(existsSync(path.join(leadsRoot, "org-chart.json"))).toBe(false);
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/org-chart");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.leads.planner).toMatchObject({ stage: "proposes", status: "active", manages: ["writer"] });
      expect(body.leads.writer).toMatchObject({ stage: "acts", status: "inactive", reports_to: "planner" });
    });
  });

  describe("GET /api/org/leads", () => {
    it("forwards leadwright_absent when leadwright.json is missing", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("leadwright_absent");
    });

    it("returns both assistants with skill, stage and status, with no org-chart.json on disk", async () => {
      writeAssistants(leadsRoot, TWO_ASSISTANTS);
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(
        body.leads.map((l: { leadId: string; skill: string; stage: string; status: string }) => [
          l.leadId,
          l.skill,
          l.stage,
          l.status,
        ]),
      ).toEqual([
        ["planner", "planner", "proposes", "active"],
        ["writer", "writer", "acts", "inactive"],
      ]);
      expect(body.leads[0].cadence).toEqual({ measured: true, text: "every 1 hr", cron: "0 * * * *" });
    });

    it("returns one composite roster entry per lead, degrading unmeasured figures honestly", async () => {
      writeAssistants(leadsRoot, CHART);
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.leads).toHaveLength(1);
      const entry = body.leads[0];
      expect(entry.leadId).toBe("acme-lead");
      expect(entry.domain).toBe("acme-lead");
      // No beat-register.json is the steady "clear" state (mirrors leadwright's
      // own readRegisterUnlocked), and no last-run.json is `measured: false`.
      expect(entry.now).toEqual({ state: "resting", lastRun: { measured: false } });
      expect(entry.cadence).toEqual({ measured: false }); // event wake: no cadence
      expect(entry.usage).toEqual({ leadId: "acme-lead", measured: false });
    });

    it("states the role from the record's skill and output — a charter.md on disk is no longer read", async () => {
      writeAssistants(leadsRoot, CHART);
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "charter.md"), "# Acme\n\nOld charter prose.\n", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      const body = await res.json();
      expect(body.leads[0].role).toEqual({ measured: true, text: "Skill acme-lead; hands on: acme-lead output." });
    });

    it("reports usage figures with a non-7 windowDays (regression fence — never hardcode 7)", async () => {
      writeAssistants(leadsRoot, CHART);
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(
        path.join(leadsRoot, "acme-lead", "usage.json"),
        JSON.stringify({ costUsd: 12.5, runCount: 4, windowDays: 30, asOf: "2026-08-01T00:00:00Z" }),
        "utf8",
      );
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      const body = await res.json();
      expect(body.leads[0].usage).toEqual({
        leadId: "acme-lead",
        measured: true,
        costUsd: 12.5,
        runCount: 4,
        windowDays: 30,
        asOf: "2026-08-01T00:00:00Z",
      });
    });

    it("surfaces unpricedCallsTotal and anyNotMeasured through the composite roster read (code-review fix — was untested end-to-end)", async () => {
      writeAssistants(leadsRoot, CHART);
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(
        path.join(leadsRoot, "acme-lead", "usage.json"),
        JSON.stringify({
          costUsd: 5,
          runCount: 2,
          windowDays: 7,
          asOf: "2026-08-01T00:00:00Z",
          unpricedCallsTotal: 3,
          anyNotMeasured: true,
        }),
        "utf8",
      );
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads");
      const body = await res.json();
      expect(body.leads[0].usage).toEqual({
        leadId: "acme-lead",
        measured: true,
        costUsd: 5,
        runCount: 2,
        windowDays: 7,
        asOf: "2026-08-01T00:00:00Z",
        unpricedCallsTotal: 3,
        anyNotMeasured: true,
      });
    });

    // Staleness + beat-register health (FR-04.06 / FR-04.41) now live in the
    // sibling org-leads-staleness-register.test.ts — split out to keep both
    // files under the 300-line convention.
  });
});
