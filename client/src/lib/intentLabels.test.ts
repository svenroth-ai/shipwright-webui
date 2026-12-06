/*
 * intentLabels (intent pyramid U9a) — which CAPs and SCNs a run's entry touched,
 * from the requirements the run listed and the scenario paths in the report.
 */

import { describe, it, expect } from "vitest";

import { intentLabelsForRun, NO_INTENT_LABELS } from "./intentLabels";
import { intentReportFixture } from "../components/shipslog/intentReportFixture";

// @covers FR-01.43
describe("intentLabelsForRun", () => {
  const report = intentReportFixture();

  it("a scenario spanning several capabilities labels the scenario only, never a guessed capability", () => {
    expect(intentLabelsForRun(report, ["FR-02.01"])).toEqual({ caps: [], scns: ["SCN-02"] });
  });

  it("a run touching a shared requirement gets every scenario through it", () => {
    expect(intentLabelsForRun(report, ["FR-01.01"])).toEqual({ caps: ["CAP-01"], scns: ["SCN-01", "SCN-02"] });
  });

  it("no capability label when the only touched requirement belongs to no capability", () => {
    const r = intentReportFixture();
    r.scenarios = [{ ...r.scenarios[0]!, frs: ["FR-01.01", "FR-09.01"], capabilities: ["CAP-01"] }];
    r.unassigned = { frsTotal: 1, frsTested: 0, frs: ["FR-09.01"] };
    expect(intentLabelsForRun(r, ["FR-09.01"])).toEqual({ caps: [], scns: ["SCN-01"] });
    expect(intentLabelsForRun(r, ["FR-01.01"])).toEqual({ caps: ["CAP-01"], scns: ["SCN-01"] });
  });

  it("nothing when the report does not know the run: no report, no requirements, no overlap", () => {
    expect(intentLabelsForRun(null, ["FR-01.01"])).toBe(NO_INTENT_LABELS);
    expect(intentLabelsForRun(undefined, ["FR-01.01"])).toBe(NO_INTENT_LABELS);
    expect(intentLabelsForRun(report, [])).toBe(NO_INTENT_LABELS);
    expect(intentLabelsForRun(report, ["FR-77.01"])).toBe(NO_INTENT_LABELS);
  });
});