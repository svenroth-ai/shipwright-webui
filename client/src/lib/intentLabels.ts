/*
 * intentLabels.ts — which capabilities (CAP) and key scenarios (SCN) a run's
 * log entry touched (intent pyramid U9a). Pure.
 *
 * The report names, per scenario, the requirements on its path and the
 * capabilities of those requirements. A run lists the requirements it touched
 * (`affectedFrs`). So: a scenario is touched when its path shares a requirement
 * with the run, and the capabilities touched are those of the touched
 * scenarios. The report carries no requirement-to-capability list beyond that,
 * so a run that touches requirements no scenario passes through gets no label
 * (nothing is guessed). No report, or no overlap: both lists are empty.
 */

import type { IntentReport } from "./intentReportApi";

export interface IntentLabels {
  caps: string[];
  scns: string[];
}

export const NO_INTENT_LABELS: IntentLabels = { caps: [], scns: [] };

export function intentLabelsForRun(report: IntentReport | null | undefined, affectedFrs: readonly string[]): IntentLabels {
  if (!report || affectedFrs.length === 0) return NO_INTENT_LABELS;
  const touched = new Set(affectedFrs);
  const scns = new Set<string>();
  const caps = new Set<string>();
  const unassigned = new Set(report.unassigned.frs);
  const declared = new Set(report.capabilities.map((c) => c.id));
  for (const s of report.scenarios) {
    if (!s.frs.some((fr) => touched.has(fr))) continue;
    scns.add(s.id);
    // A scenario spanning several capabilities says nothing about which of them
    // the run touched, so only an unambiguous (single-capability) path labels a CAP.
    // The producer drops requirements without a capability from the scenario's
    // list, so the touched requirement must itself be assigned, and the capability declared.
    const only = s.capabilities.length === 1 ? s.capabilities[0]! : null;
    if (only && declared.has(only) && s.frs.some((fr) => touched.has(fr) && !unassigned.has(fr))) caps.add(only);
  }
  if (scns.size === 0) return NO_INTENT_LABELS;
  return { caps: [...caps].sort(), scns: [...scns].sort() };
}
