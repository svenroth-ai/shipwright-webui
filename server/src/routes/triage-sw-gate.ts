/*
 * A project set to Shipwright 2.0 has no 1.0 triage log: its list comes from the
 * status export and nothing is written. 1.0 projects pass straight through.
 */
import { Hono, type Context, type Next } from "hono";

import { isSwProject as isSw, readSwSnapshot, type SwProject } from "../core/sw-board.js";
import { sharedSwFindingLinks, type SwFindingLinks } from "../core/sw-finding-links.js";
import { getSharedSwStatusReader, type SwStatusReader } from "../core/sw-status-reader.js";
import { SW_READ_ONLY_REASON, swFindings, swTriageList } from "../core/sw-triage.js";

type Meta = { id: string; path: string; synthesized?: boolean; settings?: SwProject["settings"] };

export const isSwProject = (project: { settings?: SwProject["settings"] }) => isSw(project as SwProject);

export type { SwStatusReader };

interface Deps {
  getProjectById: (id: string) => Meta | undefined;
  getAllProjects: () => Meta[];
  swReader?: SwStatusReader;
  swLinks?: SwFindingLinks;
}

const snapshot = (deps: Deps, project: Meta) =>
  readSwSnapshot(project as unknown as SwProject, deps.swReader ?? getSharedSwStatusReader());

/** The Hono app of the triage routes, with the 2.0 gate registered first. */
export function triageApp(deps: Deps): Hono {
  const app = new Hono();
  const gate = async (c: Context, next: Next) => {
    const projectId = c.req.param("projectId") ?? "";
    const project = deps.getProjectById(projectId);
    const links = deps.swLinks ?? sharedSwFindingLinks;
    if (!project || !isSwProject(project)) {
      if (project && c.req.method === "GET") links.reconcile(projectId, false);
      return next();
    }
    if (c.req.method !== "GET") return c.json({ error: "shipwright_2_project", projectId }, 409);
    const read = snapshot(deps, project);
    links.reconcile(projectId, true, read);
    const items = swTriageList(read);
    // The existing "writing unavailable" state disables the actions; "checking" makes the client ask again soon.
    const write = { available: false, checking: !read.status && !read.error, reason: SW_READ_ONLY_REASON };
    return c.json({ items, origin: { available: false, behind: null, write } });
  };
  app.use("/api/triage/:projectId", async (c, next) => (c.req.param("projectId") === "counts" ? next() : gate(c, next)));
  app.use("/api/triage/:projectId/*", gate);
  return app;
}

interface Counts {
  counts: Record<string, number>;
  total: number;
  deferredTotal: number;
}

/** Adds the 2.0 projects to the counts of the 1.0 logs. */
export function withSwCounts(deps: Deps, base: Counts): Counts {
  for (const project of deps.getAllProjects().filter((p) => !p.synthesized && isSwProject(p))) {
    const rows = swFindings(snapshot(deps, project));
    const open = rows.filter((r) => r.status === "triage").length;
    base.counts[project.id] = open;
    base.total += open;
    base.deferredTotal += rows.length - open;
  }
  return base;
}
