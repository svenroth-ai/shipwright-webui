/*
 * intent-report-reader (intent pyramid U9a) — the four honest states of reading
 * `.shipwright/compliance/intent-report.json`: ok, not_applicable (absent file
 * or `applicable: false`), newer (unknown report_version), invalid.
 */

import { describe, it, expect } from "vitest";

import { parseIntentReport, readIntentReport } from "./intent-report-reader.js";

function reportDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    report_version: 1,
    generated: "2026-12-01T10:00:00Z",
    run_id: "iterate-2026-12-01-x",
    applicable: true,
    reason: null,
    product: "Atlas",
    grade: {
      letter: "A",
      score: 92,
      gradeable: true,
      band: "A",
      verdict: "Under full control.",
      contradicts: true,
      issues: ["the cross-check is 121 days old and failed"],
      line: "Grade A (92/100), but the cross-check is 121 days old and failed.",
    },
    cross_check: { state: "checked", last_run: "2026-08-01", age_days: 121, verdict: "fail" },
    capabilities: [
      {
        id: "CAP-01",
        name: "Plan work",
        text: "Plan the work.",
        declared_status: "confirmed",
        frs_total: 4,
        frs_tested: 3,
        scenarios_total: 2,
        scenarios_proven: 1,
        open_gaps: 2,
        gaps: [{ kind: "fr", id: "FR-01.04", detail: "not tested" }],
      },
    ],
    scenarios: [
      {
        id: "SCN-01",
        text: "A user plans a change.",
        declared_status: "assumption",
        frs: ["FR-01.01", "FR-01.04"],
        capabilities: ["CAP-01"],
        proven: false,
        blocking: ["FR-01.04"],
      },
    ],
    unassigned: { frs_total: 2, frs_tested: 1, frs: ["FR-09.01"] },
    summary: {
      capabilities: 1,
      capabilities_clear: 0,
      scenarios: 1,
      scenarios_proven: 0,
      scenarios_without_path: 0,
      frs: 6,
      frs_tested: 4,
    },
    page_one: { max_lines: 60, lines: 40 },
    some_future_key: { anything: true },
    ...overrides,
  };
}

const json = (o: Record<string, unknown>) => JSON.stringify(o);

// @covers FR-01.59
describe("parseIntentReport", () => {
  it("returns the parsed report for a valid file, with the report's own numbers", () => {
    const r = parseIntentReport(json(reportDoc()));
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.report.grade.line).toBe("Grade A (92/100), but the cross-check is 121 days old and failed.");
    expect(r.report.grade.contradicts).toBe(true);
    expect(r.report.capabilities).toEqual([
      {
        id: "CAP-01",
        name: "Plan work",
        declaredStatus: "confirmed",
        frsTotal: 4,
        frsTested: 3,
        scenariosTotal: 2,
        scenariosProven: 1,
        openGaps: 2,
      },
    ]);
    expect(r.report.scenarios[0]?.frs).toEqual(["FR-01.01", "FR-01.04"]);
    expect(r.report.unassigned).toEqual({ frsTotal: 2, frsTested: 1, frs: ["FR-09.01"] });
    expect(r.report.summary.scenariosWithoutPath).toBe(0);
    // additive contract: an unknown key is ignored, never carried or fatal
    expect(JSON.stringify(r.report)).not.toContain("some_future_key");
  });

  it("applicable:false is not_applicable even when the rest is empty or odd", () => {
    expect(parseIntentReport(json({ report_version: 1, applicable: false, reason: "no intent.md" })).status).toBe(
      "not_applicable",
    );
  });

  it("applicable:false wins over a newer version: still not_applicable", () => {
    expect(parseIntentReport(json({ report_version: 2, applicable: false })).status).toBe("not_applicable");
  });

  it("a fractional report_version is invalid", () => {
    expect(parseIntentReport(json({ report_version: 1.5 })).status).toBe("invalid");
  });

  it("an unknown newer report_version is the named 'newer' state, not a crash", () => {
    const r = parseIntentReport(json({ report_version: 2, something: "else entirely" }));
    expect(r).toEqual({ status: "newer", reportVersion: 2 });
  });

  it("not JSON, not an object, no version, version 0 -> invalid with a reason", () => {
    for (const raw of ["{not json", "[]", "{}", json({ report_version: 0 })]) {
      const r = parseIntentReport(raw);
      expect(r.status).toBe("invalid");
    }
  });

  it("a report that does not match the published shape is invalid and names the problem", () => {
    const r = parseIntentReport(json(reportDoc({ capabilities: [{ id: "CAP-01", name: "x", frs_total: "4" }] })));
    expect(r.status).toBe("invalid");
    if (r.status === "invalid") expect(r.reason).toContain("CAP-01");
  });

  it("a null score (not gradeable) is accepted", () => {
    const doc = reportDoc();
    (doc.grade as Record<string, unknown>).score = null;
    (doc.grade as Record<string, unknown>).letter = "?";
    expect(parseIntentReport(json(doc)).status).toBe("ok");
  });
});

// @covers FR-01.59
describe("readIntentReport", () => {
  const enoent = Object.assign(new Error("nope"), { code: "ENOENT" });

  it("a missing file is not_applicable (a project without intent.md)", async () => {
    const r = await readIntentReport("/p", { readFile: async () => { throw enoent; } });
    expect(r).toEqual({ status: "not_applicable" });
  });

  it("reads the report from .shipwright/compliance/intent-report.json", async () => {
    let seen = "";
    const r = await readIntentReport("/p", {
      readFile: async (path) => {
        seen = path.replace(/\\/g, "/");
        return json(reportDoc());
      },
    });
    expect(seen.endsWith("/p/.shipwright/compliance/intent-report.json")).toBe(true);
    expect(r.status).toBe("ok");
  });

  it("retries once on a transient Windows fs code, then reads", async () => {
    let calls = 0;
    const r = await readIntentReport("/p", {
      readFile: async () => {
        calls++;
        if (calls === 1) throw Object.assign(new Error("busy"), { code: "EBUSY" });
        return json(reportDoc());
      },
    });
    expect(calls).toBe(2);
    expect(r.status).toBe("ok");
  });

  it("another read error is invalid, never a throw", async () => {
    const r = await readIntentReport("/p", {
      readFile: async () => { throw Object.assign(new Error("is a directory"), { code: "EISDIR" }); },
    });
    expect(r.status).toBe("invalid");
  });
});