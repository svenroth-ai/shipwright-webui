/*
 * external/sw-start/routes.ts — POST /api/external/projects/:id/sw-changes:
 * "New change" of a Shipwright 2.0 project. One start per change at a time.
 * The change that was started is read on its own and put into the project's
 * snapshot, so its card and task page exist when the answer arrives.
 */
import { Hono } from "hono";

import { getConfig } from "../../config.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject, SW_MISSING_REASON } from "../../core/sw-board.js";
import { defaultCliChildSpawn } from "../../core/cli-child-spawn.js";
import { parseSwChange } from "../../core/sw-change-reader.js";
import { swRunFolder } from "../../core/sw-last-run.js";
import { parseSwStartRequest, startSwChange, swChangeId, SwRunFailed, SwStartUnknown, type SwStartDeps } from "../../core/sw-start.js";
import { checkSwStatus } from "../../core/sw-status-parse.js";
import { getSharedSwStatusReader, runSw, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS, type SwStatusAdder } from "../../core/sw-status-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

export interface SwStartRouterDeps extends SwStartDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  adder?: SwStatusAdder;
  dataDir?: string;
  hasEntry?: (projectPath: string) => boolean;
}

export function createSwStartRouter(deps: SwStartRouterDeps): Hono {
  const app = new Hono();
  const running = new Set<string>();

  app.post("/api/external/projects/:id/sw-changes", async (c) => {
    const project = deps.getProjectById?.(c.req.param("id"));
    if (!project?.path || !isSwProject(project)) return c.json({ error: "Not a Shipwright 2.0 project" }, 404);
    if (!(deps.hasEntry ?? hasSwEntry)(project.path)) return c.json({ error: SW_MISSING_REASON }, 409);
    const request = parseSwStartRequest(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: "Give a title, and keep title and description short." }, 400);
    const changeId = swChangeId(request.title);
    if (!changeId) return c.json({ error: "Give the change a title with letters or digits." }, 400);

    const key = `${project.id}\n${changeId}`;
    if (running.has(key)) return c.json({ error: "This change is already being started." }, 409);
    running.add(key);
    try {
      const data = deps.dataDir ?? getConfig().registryDir;
      let failure: string | null = null;
      try {
        await startSwChange(project.path, swRunFolder(data, project.id, changeId), changeId, request, deps);
      } catch (err) {
        const error = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
        if (!(err instanceof SwRunFailed || err instanceof SwStartUnknown)) return c.json({ error }, 409);
        failure = error;
      }
      // The change exists from here on (or may, after a cut-off start), whatever its run does.
      try {
        const spawn = deps.spawn ?? defaultCliChildSpawn;
        const stdout = await runSw(project.path, ["-m", "sw", "status", changeId, "--json"], "status command", spawn, SW_STATUS_TIMEOUT_MS);
        // The single change passes the same field checks as the list before it enters the snapshot.
        const status = checkSwStatus({ schema_version: SW_STATUS_SCHEMA_VERSION, changes: [parseSwChange(stdout, changeId)] });
        (deps.adder ?? getSharedSwStatusReader()).add(project.path, status.changes[0]);
      } catch {
        // The next full read shows it.
      }
      if (failure) return c.json({ error: failure, changeId }, 409);
      return c.json({ changeId, taskId: `sw:${project.id}:${changeId}` }, 201);
    } finally {
      running.delete(key);
    }
  });
  return app;
}
