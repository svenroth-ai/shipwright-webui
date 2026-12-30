/*
 * The open findings of a Shipwright 2.0 status export in the existing Triage
 * list and counts. Invented findings only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { triageApp, withSwCounts } from "../routes/triage-sw-gate.js";
import type { SwSnapshot } from "./sw-status-reader.js";
import { swTriageList } from "./sw-triage.js";

const entry = (over: Record<string, unknown>) => ({
  id: "F-1", state: "open", title: "Finding", location: "a.py", source: "local", owner: null,
  needs_decision: false, rule: "R-1", first_seen: "2026-12-01T00:00:00+00:00", return_date: null, due: false,
  ...over,
});

const snapshot = (findings: unknown[], error: string | null = null): SwSnapshot => ({
  status: { schema_version: 1, changes: [], open_findings: findings, findings_evaluated_on: "2026-12-29" },
  error,
});

describe("Shipwright 2.0 findings in Triage", () => {
  // @covers FR-01.30
  it("maps open, parked and claimed findings, without severity or kind", () => {
    const rows = swTriageList(
      snapshot([
        entry({ needs_decision: true }),
        entry({ id: "F-2", state: "deferred", return_date: "2026-12-29", due: true }),
        entry({ id: "F-4", state: "deferred", return_date: "2027-01-31" }),
        entry({ id: "F-3", state: "in_work", owner: "some-change", first_seen: undefined }),
      ]),
    );
    expect(rows.map((r) => [r.id, r.status, r.severity, r.kind])).toEqual([
      ["F-1", "triage", "", ""],
      ["F-2", "triage", "", ""],
      ["F-4", "snoozed", "", ""],
      ["F-3", "triage", "", ""],
    ]);
    expect(rows[0].detail).toBe("Location: a.py\nRule: R-1\nNeeds a decision.");
    expect(rows[1]).toMatchObject({ revisitAt: "2026-12-29", revisitDue: true });
    expect(rows[2]).toMatchObject({ revisitAt: "2027-01-31", revisitDue: false });
    expect(rows[3].detail).toContain("In work: some-change");
    expect(rows[3].originalTs).toBe("2026-12-29T00:00:00Z");
  });

  // @covers FR-01.30
  it("shows an unreadable record as such", () => {
    const rows = swTriageList(snapshot([{ file: "F-9.json", unavailable: "not JSON" }, 7, entry({ state: "closed" })]));
    expect(rows.map((r) => [r.title, r.detail])).toEqual([
      ["Unreadable record: F-9.json", "not JSON"],
      ["Unreadable record: entry 2", "The record is not in the expected shape."],
      ["Unreadable record: F-1", "The record is not in the expected shape."],
    ]);
    expect(rows[0].originalTs).toBe("2026-12-29T00:00:00Z");
  });

  // @covers FR-01.30
  it("says that the status is being read or cannot be read", () => {
    expect(swTriageList({ status: null, error: null })[0].title).toContain("Reading");
    const failed = swTriageList(snapshot([entry({})], "boom"));
    expect(failed.map((r) => r.id)).toEqual(["sw:status", "F-1"]);
    expect(failed[0].detail).toBe("boom");
  });
});

describe("2.0 triage routes", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "sw-triage-"));
    writeFileSync(path.join(dir, "sw.py"), "");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // @covers FR-01.30
  it("lists and counts the findings from the shared reader", async () => {
    const project = { id: "p", path: dir, settings: { shipwrightVersion: "2.0" as const } };
    const deps = {
      getProjectById: () => project,
      getAllProjects: () => [project],
      swReader: { read: () => snapshot([entry({}), entry({ id: "F-2", state: "deferred" })]) },
    };
    const body = (await (await triageApp(deps).request("/api/triage/p")).json()) as { items: unknown[] };
    expect(body.items).toHaveLength(2);
    expect(withSwCounts(deps, { counts: {}, total: 3, deferredTotal: 0 })).toEqual({
      counts: { p: 1 }, total: 4, deferredTotal: 1,
    });
  });

  // @covers FR-01.30
  it("answers 409 to every triage write", async () => {
    const project = { id: "p", path: dir, settings: { shipwrightVersion: "2.0" as const } };
    const app = triageApp({ getProjectById: () => project, getAllProjects: () => [project] });
    for (const action of ["dismiss", "snooze", "amend", "promote"]) {
      const res = await app.request(`/api/triage/p/${action}`, { method: "POST", body: "{}" });
      expect([action, res.status]).toEqual([action, 409]);
    }
  });
});
