/* The delivered changes of a 2.0 project as 1.0 log rows: named fields only, the rest empty. */
import { describe, expect, it } from "vitest";

import { swRunBundle } from "./sw-runs.js";
import type { SwStatus } from "./sw-status-reader.js";

const change = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  intent: `Intent of ${id}`,
  next_step: "Delivered",
  reason: null,
  stop: null,
  open_decisions: [],
  delivery: { status: "delivered", date: "2026-12-20T10:00:00Z", revision: "abc1234def" },
  unavailable: null,
  ...over,
});
const bundle = (...changes: unknown[]) => swRunBundle({ schema_version: 1, changes } as unknown as SwStatus);

describe("swRunBundle", () => {
  // @covers FR-01.60
  it("maps what the export names", () => {
    const [run] = bundle(
      change("a-fix", {
        title: "A fix",
        fix: true,
        observed_impact: ["FR-01.15/AC344", "FR-01.15/AC345", "FR-01.02/AC1"],
        evidence: { revision: "r", result: "verified", passed: 9, failed: 0 },
      }),
    ).runs;
    expect(run).toMatchObject({
      runId: "a-fix",
      ts: "2026-12-20T10:00:00Z",
      intent: "bug",
      summary: "A fix",
      description: "Intent of a-fix",
      commit: "abc1234def",
      affectedFrs: ["FR-01.15", "FR-01.02"],
      tests: { passed: 9, total: 9, skipped: null },
      gates: { derived: true, test: "pass", review: "unknown", security: "unknown" },
    });
  });

  // @covers FR-01.60
  it("leaves empty what the export does not say", () => {
    const [run] = bundle(change("bare", { title: null, fix: false })).runs;
    expect(run).toMatchObject({ intent: null, summary: null, affectedFrs: [], tests: null, gates: null });
  });

  // @covers FR-01.59
  it("lists delivered changes only, newest delivery first", () => {
    const at = (date: string) => ({ delivery: { status: "delivered", date, revision: null } });
    const result = bundle(
      change("older", at("2026-12-01T00:00:00Z")),
      change("open", { delivery: { status: "not delivered", date: null, revision: null } }),
      change("newer", at("2026-12-02T00:00:00Z")),
    );
    expect(result.runs.map((r) => r.runId)).toEqual(["newer", "older"]);
    expect(result.runCount).toBe(2);
  });

  // @covers FR-01.60
  it.each([
    ["a failed result", "fail", { result: "failed", passed: 1, failed: 2 }],
    ["a failed result without counts", "fail", { result: "failed" }],
    ["a counted failure", "fail", { result: "verified", passed: 3, failed: 1 }],
    ["verified, tests ran", "pass", { result: "verified", passed: 3, failed: 0 }],
    ["verified, no test ran", "unknown", { result: "verified", passed: 0, failed: 0 }],
    ["verified, no counts", "unknown", { result: "verified" }],
    ["an unrecognised result", "unknown", { result: "other", passed: 3, failed: 0 }],
    ["no result", "unknown", { passed: 3, failed: 0 }],
  ])("sets the Tests lamp: %s is %s", (_name, lamp, evidence) => {
    const [run] = bundle(change("c", { evidence })).runs;
    expect(run.gates?.test).toBe(lamp);
  });

  const evidence = { revision: "r", result: "verified", passed: 3, failed: 0 };
  const verdicts = (...list: string[]) => list.map((verdict, i) => ({ step: i ? "review-doubt" : "review-code", verdict }));

  // @covers FR-01.60
  it.each([
    ["all approved", "pass", verdicts("approved", "approved")],
    ["one rejected", "fail", verdicts("approved", "rejected")],
    ["an unrecognised verdict", "unknown", verdicts("approved", "other")],
    ["none recorded", "unknown", []],
    ["not determinable", "unknown", null],
    ["a malformed list", "unknown", [{ step: "review-code" }]],
  ])("sets the Review lamp: %s is %s", (_name, lamp, reviews) => {
    const [run] = bundle(change("c", { evidence, reviews })).runs;
    expect(run.gates?.review).toBe(lamp);
    expect(run.gates?.test).toBe("pass");
  });

  // @covers FR-01.60
  it("carries the verdicts with the step the WebUI knows, and shows them without test evidence too", () => {
    const reviews = [
      { step: "review-code", verdict: "approved" },
      { step: "review-later", verdict: "approved" },
    ];
    const [run] = bundle(change("c", { reviews })).runs;
    expect(run.gates).toEqual({
      derived: true,
      test: "unknown",
      review: "pass",
      security: "unknown",
      reviews: [
        { step: "review-code", reviewType: "code", verdict: "approved" },
        { step: "review-later", reviewType: null, verdict: "approved" },
      ],
    });
  });

  // @covers FR-01.60
  it("keeps the recorded empty list apart from none determinable and from an older core", () => {
    expect(bundle(change("c", { evidence, reviews: [] })).runs[0].gates?.reviews).toEqual([]);
    expect(bundle(change("c", { evidence, reviews: null })).runs[0].gates).not.toHaveProperty("reviews");
    expect(bundle(change("c", { evidence })).runs[0].gates).toEqual({ derived: true, test: "pass", review: "unknown", security: "unknown" });
    for (const reviews of [null, []]) expect(bundle(change("c", { reviews })).runs[0].gates).toBeNull();
  });

  // @covers FR-01.60
  it("takes a bare requirement identifier too", () => {
    const [run] = bundle(change("c", { observed_impact: ["FR-01.07", "FR-01.07/AC2", "FR-01.08/AC1", "other"] })).runs;
    expect(run.affectedFrs).toEqual(["FR-01.07", "FR-01.08"]);
  });
});
