import type { IntentReport } from "../../lib/intentReportApi";

export function intentReportFixture(): IntentReport {
  return {
    reportVersion: 1,
    generated: "2026-12-01T10:00:00Z",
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
    capabilities: [
      { id: "CAP-01", name: "Plan work", declaredStatus: "confirmed", frsTotal: 4, frsTested: 3, scenariosTotal: 2, scenariosProven: 1, openGaps: 2 },
      { id: "CAP-02", name: "Ship work", declaredStatus: "assumption", frsTotal: 1, frsTested: 1, scenariosTotal: 1, scenariosProven: 1, openGaps: 0 },
    ],
    scenarios: [
      { id: "SCN-01", text: "A user plans a change.", declaredStatus: "assumption", frs: ["FR-01.01", "FR-01.04"], capabilities: ["CAP-01"], proven: false, blocking: ["FR-01.04"] },
      { id: "SCN-02", text: "A user ships a change.", declaredStatus: "confirmed", frs: ["FR-01.01", "FR-02.01"], capabilities: ["CAP-01", "CAP-02"], proven: true, blocking: [] },
    ],
    unassigned: { frsTotal: 2, frsTested: 1, frs: ["FR-09.01"] },
    summary: { capabilities: 2, capabilitiesClear: 0, scenarios: 2, scenariosProven: 1, scenariosWithoutPath: 0, frs: 7, frsTested: 5 },
  };
}