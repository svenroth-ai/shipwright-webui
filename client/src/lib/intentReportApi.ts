/*
 * intentReportApi.ts — fetch wrapper for the Ship's-Log Intent view (intent
 * pyramid U9a): the project's intent report (capabilities, key scenarios, the
 * grade line) as published in `.shipwright/compliance/intent-report.json`.
 *
 * SoT for the wire shape: server/src/core/intent-report-types.ts. Verbatim
 * mirror per ADR-080 — DO NOT add a cross-package import. Drift guard:
 * server/src/test/intent-report-mirror-sync.test.ts.
 */

import { EXTERNAL_API, httpJson } from "./externalApi";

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

export type IntentReportResponse =
  | { status: "ok"; report: IntentReport }
  | { status: "not_applicable" }
  | { status: "newer"; reportVersion: number }
  | { status: "invalid"; reason: string };

export async function getIntentReport(projectId: string): Promise<IntentReportResponse> {
  return await httpJson<IntentReportResponse>(
    `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/intent-report`,
  );
}