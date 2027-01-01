/*
 * external/runs/routes.ts — read-only observer of a project's per-run facts,
 * joined from the tracked event log (`<project.path>/shipwright_events.jsonl`).
 * A02, campaign webui-wow-usability-2026-07-10 (consumes A01's reader).
 *
 * Owns:
 *   GET /api/external/projects/:projectId/runs         (logbook list + pipeline agg)
 *   GET /api/external/projects/:projectId/runs/:runId   (Record-rail detail)
 *   GET /api/external/projects/:projectId/grade-trend   (grade_snapshot series)
 *
 * WebUI never writes the event log (CLAUDE.md rule 1 / rule 12 spirit). No
 * POST/PATCH/PUT/DELETE handler exists; Hono 404s an undeclared method.
 *
 * Response shapes:
 *   /runs        200 { status:"ok", runs, runCount, gradeTrend, pipelinePhaseDurations, skippedLines }
 *   /runs/:runId 200 { status:"ok", run: RunDataJoin | null }
 *                    — an UNKNOWN runId is a graceful `run: null` (200), NOT a
 *                      404: the join degrades, never throws (spec AC1/AC2).
 *   /grade-trend 200 { status:"ok", gradeTrend }
 *   404 { error:"project_not_found", projectId } · 400 { error:"project_path_unavailable", projectId }
 *
 * An absent/unreadable log yields an ok payload with empty runs/[] (graceful).
 *
 * A Shipwright 2.0 project's /runs lists its delivered changes, from the kept
 * `sw status` snapshot (core/sw-runs.ts), and never waits for the command:
 * before the first read ends it says `swPending`; 503 when no read succeeded.
 * Without `sw.py` in the folder the list is empty.
 * Sourced by core/run-data-join.ts (path-guarded, tolerant JSONL parse).
 */

import { Hono, type Context } from "hono";

import {
  readRunData,
  type RunDataBundle,
} from "../../core/run-data-join.js";
import { isSwProject, readSwSnapshot, SW_MISSING_REASON } from "../../core/sw-board.js";
import { swRunBundle } from "../../core/sw-runs.js";
import { getSharedSwStatusReader, type SwStatusReader } from "../../core/sw-status-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

export interface RunsRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  /**
   * Reads + joins a project's event log into the run-data bundle. Defaults to
   * the real reader; tests inject a stub so they don't touch the filesystem
   * (the join's own semantics are covered in core/run-data-join.test.ts).
   */
  readRunData?: (
    projectRoot: string,
    opts?: { runId?: string },
  ) => RunDataBundle;
  swReader?: SwStatusReader;
}

export function createRunsRouter(deps: RunsRouterDeps): Hono {
  const app = new Hono();
  const { getProjectById } = deps;
  const reader =
    deps.readRunData ??
    ((projectRoot: string, opts?: { runId?: string }) =>
      readRunData(projectRoot, opts));

  /** Resolve the project or return the matching error Response. */
  const resolve = (c: Context): (ExternalRouteProjectView & { sw: boolean }) | Response => {
    const projectId = c.req.param("projectId") ?? "";
    const project = getProjectById?.(projectId);
    if (!project) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!project.path) {
      return c.json({ error: "project_path_unavailable", projectId }, 400);
    }
    return { ...project, sw: isSwProject(project) };
  };

  // A 2.0 project has no 1.0 run log; one left in the folder is stale.
  const read = (r: { path: string; sw: boolean }, opts?: { runId?: string }): RunDataBundle =>
    r.sw ? { runs: [], runCount: 0, gradeTrend: [], pipelinePhaseDurations: [], skippedLines: 0 } : reader(r.path, opts);

  app.get("/api/external/projects/:projectId/runs", (c) => {
    const r = resolve(c);
    if (r instanceof Response) return r;
    if (!r.sw) return c.json({ status: "ok", ...read(r) });
    const { status, error } = readSwSnapshot(r, deps.swReader ?? getSharedSwStatusReader());
    if (status) return c.json({ status: "ok", ...swRunBundle(status) });
    if (error && error !== SW_MISSING_REASON) return c.json({ error: "sw_status_unavailable", reason: error }, 503);
    return c.json({ status: "ok", ...read(r), swPending: !error });
  });

  app.get("/api/external/projects/:projectId/runs/:runId", (c) => {
    const r = resolve(c);
    if (r instanceof Response) return r;
    const runId = c.req.param("runId");
    const bundle = read(r, { runId });
    const run = bundle.runs.length > 0 ? bundle.runs[0] : null;
    return c.json({ status: "ok", run });
  });

  app.get("/api/external/projects/:projectId/grade-trend", (c) => {
    const r = resolve(c);
    if (r instanceof Response) return r;
    const bundle = read(r);
    return c.json({ status: "ok", gradeTrend: bundle.gradeTrend });
  });

  return app;
}
