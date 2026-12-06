/*
 * intent-report-types.ts — shape contract for the Intent view of the Ship's Log
 * (intent pyramid U9a): the trimmed, camelCase form of shipwright's
 * `.shipwright/compliance/intent-report.json` (report_version 1) that
 * core/intent-report-reader.ts hands to the client. Only the fields the view
 * reads are kept; the numbers are the report's own, never recomputed here.
 *
 * Verbatim-mirrored client-side in client/src/lib/intentReportApi.ts
 * (ADR-080 — no cross-package import). Drift guard:
 * server/src/test/intent-report-mirror-sync.test.ts.
 */

export interface IntentGrade {
  /** A to F, or ? when not gradeable. */
  letter: string;
  score: number | null;
  gradeable: boolean;
  band: string;
  verdict: string;
  /** True when the letter is A or B while something under it is not fine. */
  contradicts: boolean;
  issues: string[];
  /** The grade line exactly as the dashboard's page one prints it. */
  line: string;
}

export interface IntentCapability {
  id: string;
  name: string;
  declaredStatus: string;
  frsTotal: number;
  frsTested: number;
  scenariosTotal: number;
  scenariosProven: number;
  openGaps: number;
}

export interface IntentScenario {
  id: string;
  text: string;
  declaredStatus: string;
  /** Live requirements on the scenario's path. */
  frs: string[];
  /** Capabilities of those requirements. */
  capabilities: string[];
  proven: boolean;
  /** Requirements on the path that are not Tested. */
  blocking: string[];
}

export interface IntentUnassigned {
  frsTotal: number;
  frsTested: number;
  frs: string[];
}

export interface IntentSummary {
  capabilities: number;
  capabilitiesClear: number;
  scenarios: number;
  scenariosProven: number;
  scenariosWithoutPath: number | null;
  frs: number;
  frsTested: number;
}

export interface IntentReport {
  reportVersion: number;
  generated: string;
  product: string | null;
  grade: IntentGrade;
  capabilities: IntentCapability[];
  scenarios: IntentScenario[];
  unassigned: IntentUnassigned;
  summary: IntentSummary;
}
