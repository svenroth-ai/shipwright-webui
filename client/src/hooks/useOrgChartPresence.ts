/*
 * useOrgChartPresence — the SINGLE source of truth for "is Leadwright set
 * up", i.e. whether any Leadwright surface shows (iterate spec Design
 * Notes, "Nav presence"; assistant-sessions WU B1). Every consumer — the
 * sidebar and command-palette Org entries, the board lead/claim filters,
 * the New Issue Leadwright fields, and the /org, /org/new-lead and
 * /org/inventory pages — filters on THIS hook's signal; `navDestinations.ts`
 * itself stays a pure, synchronous, untouched module (A21/FR-01.65).
 *
 * The presence source is Leadwright's own state file: the server answers
 * `GET /api/org/org-chart` with 404 `leadwright_absent` when
 * `<leadsRoot>/leadwright.json` does not exist (before WU B1 this keyed on
 * org-chart.json, which Leadwright no longer writes).
 *
 * Four states, never a bare boolean — `"absent"` fires ONLY on that
 * confirmed 404 (never on a network error, a 403, while loading, or on a
 * 5xx) so a transient failure never wipes the entry the operator needs to
 * see the failure on (AC-7): those are `"broken"`, shown with their error.
 */

import { LeadwrightAbsentError } from "../lib/orgApi";
import { useOrgChart } from "./useOrgChart";

export type OrgChartPresence = "loading" | "present" | "absent" | "broken";

/**
 * Derives the 4-state gating signal from the SAME shared `useOrgChart()`
 * cache entry `OrgPage.tsx` reads for the chart body — one fetch, many
 * consumers, no duplicate `GET /api/org/org-chart` (code-review fix).
 */
export function useOrgChartPresence(read = true): OrgChartPresence {
  const query = useOrgChart(read);

  if (query.isPending) return "loading";
  if (query.isSuccess) return "present";
  return query.error instanceof LeadwrightAbsentError ? "absent" : "broken";
}
