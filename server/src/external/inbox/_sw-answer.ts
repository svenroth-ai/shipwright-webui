/*
 * POST /api/external/inbox/sw/:projectId/:changeId — the operator confirms or
 * answers a question of a Shipwright 2.0 change (core/sw-decide.ts). It records
 * an owner decision, so it sits behind the operator-route guard and is refused
 * when no guard is wired.
 */
import { Hono, type MiddlewareHandler } from "hono";

import { isSwProject, type SwProject } from "../../core/sw-board.js";
import {
  createSwRunCommands,
  parseSwAnswerRequest,
  SW_CHANGE_ID,
  swAnswerCommands,
  type SwRunCommands,
} from "../../core/sw-decide.js";
import { getSharedSwStatusReader, type SwStatusReader, type SwStatusRefresher } from "../../core/sw-status-reader.js";

/** How long the answer waits for the status to be read again; the read itself goes on. */
export const SW_REFRESH_WAIT_MS = 60_000;

export interface SwAnswerRouterDeps {
  getProjectById?: (id: string) => object | undefined;
  operatorGuard?: MiddlewareHandler;
  swReader?: SwStatusReader & Partial<SwStatusRefresher>;
  swRunCommands?: SwRunCommands;
}

export function createSwAnswerRouter(deps: SwAnswerRouterDeps): Hono {
  const app = new Hono();
  const run = deps.swRunCommands ?? createSwRunCommands();
  const running = new Set<string>();
  const guard: MiddlewareHandler = async (c, next) =>
    deps.operatorGuard ? deps.operatorGuard(c, next) : c.json({ error: "operator_route_unavailable" }, 503);

  app.post("/api/external/inbox/sw/:projectId/:changeId", guard, async (c) => {
    const { projectId, changeId } = c.req.param();
    const project = deps.getProjectById?.(projectId) as SwProject | undefined;
    if (!project || !isSwProject(project)) return c.json({ error: "No Shipwright 2.0 project with this id." }, 404);
    const request = parseSwAnswerRequest(await c.req.json().catch(() => null));
    if (!SW_CHANGE_ID.test(changeId) || !request) return c.json({ error: "The answer is incomplete or too long." }, 400);

    const key = `${project.path}\0${changeId}`;
    if (running.has(key)) return c.json({ error: "An answer for this change is being recorded." }, 409);
    running.add(key);
    try {
      const reader = deps.swReader ?? getSharedSwStatusReader();
      const plan = swAnswerCommands(reader.read(project.path).status, changeId, request);
      if ("refused" in plan) return c.json({ error: plan.refused }, 409);
      try {
        await run(project.path, changeId, plan.commands);
      } catch (err) {
        void reader.refresh?.(project.path); // the refusal may follow a partial change, e.g. a recorded decision
        return c.json({ error: (err instanceof Error ? err.message : String(err)).slice(0, 2000) }, 409);
      }
      // Inbox, Board and task page read the same snapshot: answer once it shows the new state.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        reader.refresh?.(project.path),
        new Promise((resolve) => (timer = setTimeout(resolve, SW_REFRESH_WAIT_MS))),
      ]);
      clearTimeout(timer);
      return c.json({ ok: true });
    } finally {
      running.delete(key);
    }
  });
  return app;
}
