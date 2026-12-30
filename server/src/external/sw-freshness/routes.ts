/*
 * GET /api/external/sw-freshness — the 2.0 projects whose pages still show what
 * was kept before the server started:
 *   200 { status: string[], documents: string[] }  (project ids)
 * A project leaves a list when its first read has ended. Read-only.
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
  documents?: Pick<SwDocuments, "kept">;
  hasEntry?: (projectPath: string) => boolean;
}

export function createSwFreshnessRouter(deps: SwFreshnessRouterDeps): Hono {
  const app = new Hono();
  const hasEntry = deps.hasEntry ?? hasSwEntry;

  app.get("/api/external/sw-freshness", (c) => {
    const status: string[] = [];
    const documents: string[] = [];
    for (const id of deps.getKnownProjectIds?.() ?? []) {
      const project = deps.getProjectById?.(id);
      if (!project?.path || !isSwProject(project) || !hasEntry(project.path)) continue;
      if ((deps.status ?? getSharedSwStatusReader()).kept(project.path)) status.push(id);
      if ((deps.documents ?? getSharedSwDocuments()).kept(project.path)) documents.push(id);
    }
    return c.json({ status, documents });
  });

  return app;
}
