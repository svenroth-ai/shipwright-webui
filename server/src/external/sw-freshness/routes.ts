/*
 * GET /api/external/sw-freshness — the 2.0 projects whose pages show a result
 * that no run of this server has confirmed (kept from before the start, or older
 * than a run that failed):
 *   200 { status, documents, catalogue, grade: string[] }  (project ids)
 * `documents`: any document result, the grade and catalogue included. A project
 * leaves a list when that read has succeeded. Read-only.
 */

import { Hono } from "hono";

import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject } from "../../core/sw-board.js";
import { getSharedSwDocuments, type SwDocuments } from "../../core/sw-documents.js";
import { getSharedSwStatusReader, type SwStatusFreshness } from "../../core/sw-status-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

export interface SwFreshnessRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  getKnownProjectIds?: () => Set<string>;
  status?: SwStatusFreshness;
  documents?: Pick<SwDocuments, "kept" | "keptParts">;
  hasEntry?: (projectPath: string) => boolean;
}

export function createSwFreshnessRouter(deps: SwFreshnessRouterDeps): Hono {
  const app = new Hono();
  const hasEntry = deps.hasEntry ?? hasSwEntry;

  app.get("/api/external/sw-freshness", (c) => {
    const status: string[] = [];
    const documents: string[] = [];
    const catalogue: string[] = [];
    const grade: string[] = [];
    for (const id of deps.getKnownProjectIds?.() ?? []) {
      const project = deps.getProjectById?.(id);
      if (!project?.path || !isSwProject(project) || !hasEntry(project.path)) continue;
      if ((deps.status ?? getSharedSwStatusReader()).kept(project.path)) status.push(id);
      const reader = deps.documents ?? getSharedSwDocuments();
      if (reader.kept(project.path)) documents.push(id);
      const parts = reader.keptParts(project.path);
      if (parts.catalogue) catalogue.push(id);
      if (parts.grade) grade.push(id);
    }
    return c.json({ status, documents, catalogue, grade });
  });

  return app;
}
