/*
 * The legacy triage files belong to Shipwright 1.0. For a project set to 2.0
 * the list is empty and nothing is written; 1.0 projects pass straight through.
 */
import { Hono, type Context, type Next } from "hono";

import { isSwProject as isSw, type SwProject } from "../core/sw-board.js";

export const isSwProject = (project: Pick<SwProject, "settings">) => isSw(project as SwProject);

type Lookup = (id: string) => Pick<SwProject, "settings"> | undefined;

/** The Hono app of the triage routes, with the 2.0 gate registered first. */
export function triageApp(getProjectById: Lookup): Hono {
  const app = new Hono();
  const gate = async (c: Context, next: Next) => {
    const projectId = c.req.param("projectId") ?? "";
    const project = getProjectById(projectId);
    if (!project || !isSwProject(project)) return next();
    if (c.req.method === "GET") return c.json({ items: [] });
    return c.json({ error: "shipwright_2_project", projectId }, 409);
  };
  app.use("/api/triage/:projectId", gate);
  app.use("/api/triage/:projectId/*", gate);
  return app;
}
