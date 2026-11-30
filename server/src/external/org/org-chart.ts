/*
 * external/org/org-chart.ts — GET /api/external/org/org-chart.
 *
 * The org chart, projected from Leadwright's state file
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU B1). Until B1 this
 * read `org-chart.json`; Leadwright no longer reads that file (LW 0A2), and
 * there is no migration (brief 2b.2).
 *
 * The file is read and validated once per change by
 * `core/leadwright-state-reader.ts` (vendored schema, mtime cache);
 * `assistants-view.ts` owns the projection and the error mapping.
 *
 * Status codes:
 *   403 symlink_forbidden — final path component is a symlink
 *   404 leadwright_absent — no leadwright.json: Leadwright is not set up
 *   502 leadwright_state_invalid / leadwright_state_unsupported_version
 *   500 leadwright_state_read_failed
 */

import type { Hono } from "hono";
import type { openSync } from "node:fs";

import { readLeadwrightState } from "../../core/leadwright-state-reader.js";
import { stateFailureResponse, toOrgChartView } from "./assistants-view.js";
import type { OrgChartView } from "../../types/org.js";

export type { OrgChartLeadView, OrgChartView } from "../../types/org.js";

export interface OrgChartRouteDeps {
  leadsRoot: string;
  /** Test seam for the state reader's O_NOFOLLOW open. */
  openSync?: typeof openSync;
}

export type OrgChartCoreResult =
  | { status: 200; body: OrgChartView }
  | { status: 403 | 404 | 500 | 502; body: { error: string; detail?: string } };

/**
 * Pure core — shared by the secret-gated `/api/external/org/org-chart`
 * route and the browser-facing `/api/org/*` proxy (`routes/org.ts`).
 */
export function orgChartCore(deps: OrgChartRouteDeps): OrgChartCoreResult {
  const read = readLeadwrightState(deps.leadsRoot, { openSync: deps.openSync });
  if (!read.ok) return stateFailureResponse(read);
  return { status: 200, body: toOrgChartView(read.state) };
}

export function registerOrgChartRoute(app: Hono, deps: OrgChartRouteDeps): void {
  app.get("/api/external/org/org-chart", async (c) => {
    const result = orgChartCore(deps);
    return c.json(result.body, result.status);
  });
}
