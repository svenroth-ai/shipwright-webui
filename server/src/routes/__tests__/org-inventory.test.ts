/*
 * org-inventory.test.ts — GET /api/org/inventory
 * (iterate-2026-09-08-lead-inventory-page). Same fixture pattern
 * (`leadwright.json` in a temp `leadsRoot`) as `org-threads.test.ts` — the
 * window/ordering/degrade logic itself is covered by
 * `org-inventory-composite.test.ts`; this file proves the route is wired
 * and returns the composite shape end to end.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createOrgApiRouter } from "../org.js";
import { AUTHORITY_RETIRED } from "../org-inventory-composite.js";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";

const VALID_BEAT_ID = "9f1c9e2a-2b1e-4a1e-9c1e-1a2b3c4d5e6f";

const CHART = { "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead" }) };

describe("GET /api/org/inventory", () => {
  let leadsRoot: string;

  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "org-inventory-route-fixture-"));
  });

  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  function writeChart() {
    writeAssistants(leadsRoot, CHART);
  }

  // @covers FR-01.71
  it("forwards leadwright_absent when leadwright.json is missing", async () => {
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/inventory");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("leadwright_absent");
  });

  // @covers FR-01.71
  it("returns a zero-beat entry for a lead with no register file — the steady state, not an error", async () => {
    writeChart();
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/inventory");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body["acme-lead"].totalBeatsInRegister).toBe(0);
    expect(body["acme-lead"].beats).toEqual([]);
    expect(body["acme-lead"].authority).toEqual(AUTHORITY_RETIRED);
  });

  // @covers FR-01.71
  it("renders a CLOSED beat's steps in file order (2 entries) and band chips (AC-1)", async () => {
    writeChart();
    mkdirSync(path.join(leadsRoot, "acme-lead", "beats", VALID_BEAT_ID), { recursive: true });
    const startedAt = new Date().toISOString();
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "beat-register.json"),
      JSON.stringify({
        version: 1,
        entries: [
          {
            sessionId: "s1",
            beatId: VALID_BEAT_ID,
            leadId: "acme-lead",
            pid: 123,
            startedAt,
            closedAt: startedAt,
          },
        ],
      }),
      "utf8",
    );
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "beats", VALID_BEAT_ID, "steps.jsonl"),
      [
        JSON.stringify({ at: startedAt, band: "bugfix", summary: "fixed a typo", effect: { kind: "none" } }),
        JSON.stringify({ at: startedAt, band: "feature", summary: "added a flag", effect: { kind: "none" } }),
      ].join("\n") + "\n",
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/inventory");
    expect(res.status).toBe(200);
    const body = await res.json();
    const lead = body["acme-lead"];
    expect(lead.beats).toHaveLength(1);
    expect(lead.beats[0].closedAt).toBe(startedAt);
    expect(lead.beats[0].steps).toEqual({
      status: "ok",
      steps: [
        { at: startedAt, band: "bugfix", summary: "fixed a typo", effect: { kind: "none" } },
        { at: startedAt, band: "feature", summary: "added a flag", effect: { kind: "none" } },
      ],
      unreadableLines: 0,
    });
    // File order, not sorted or reversed — the exact AC-1 guarantee.
    expect(lead.beats[0].steps.steps.map((s: { band: string }) => s.band)).toEqual(["bugfix", "feature"]);
    expect(lead.beats[0].unclaimedEffect).toEqual({ status: "clear" });
  });

  it("renders a visible unclaimed-effect warning on the matching beat (AC-2a)", async () => {
    writeChart();
    mkdirSync(path.join(leadsRoot, "acme-lead", "beats", VALID_BEAT_ID), { recursive: true });
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "beat-register.json"),
      JSON.stringify({
        version: 1,
        entries: [
          {
            sessionId: "s1",
            beatId: VALID_BEAT_ID,
            leadId: "acme-lead",
            pid: 123,
            startedAt: new Date().toISOString(),
            closedAt: new Date().toISOString(),
          },
        ],
      }),
      "utf8",
    );
    writeFileSync(
      path.join(leadsRoot, "acme-lead", "audit.jsonl"),
      `${JSON.stringify({ ts: new Date().toISOString(), kind: "beat_effect_not_claimed", lead_id: "acme-lead", beat_id: VALID_BEAT_ID })}\n`,
      "utf8",
    );
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const res = await app.request("/api/org/inventory");
    const body = await res.json();
    expect(body["acme-lead"].beats[0].unclaimedEffect).toEqual({ status: "found" });
  });

  // @covers FR-01.71
  it("a charter.md left on disk is no longer read: the authority panel stays retired", async () => {
    writeChart();
    mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
    writeFileSync(path.join(leadsRoot, "acme-lead", "charter.md"), "## Bugfix/bekannter Defekt\nFix.\n", "utf8");
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const body = await (await app.request("/api/org/inventory")).json();
    expect(body["acme-lead"].authority).toEqual(AUTHORITY_RETIRED);
  });
});
