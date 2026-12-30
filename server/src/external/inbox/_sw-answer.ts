/*
 * POST /api/external/inbox/sw/:projectId/:changeId — the operator confirms or
 * answers a question of a Shipwright 2.0 change (core/sw-decide.ts). It records
 * an owner decision, so it sits behind the operator-route guard and is refused
 * when no guard is wired.
 */
import { Hono, type MiddlewareHandler } from "hono";

import { isSwProject, readSwSnapshot, SW_MISSING_REASON, type SwProject } from "../../core/sw-board.js";
import {
  createSwRunCommands,
  parseSwAnswerRequest,
  SW_CHANGE_ID,
  swAnswerCommands,
  SwResumeFailed,
  type SwRunCommands,
} from "../../core/sw-decide.js";
import {
  getSharedSwStatusReader,
  type SwSnapshot,
  type SwStatusReader,
  type SwStatusRefresher,
} from "../../core/sw-status-reader.js";

/** How long the answer waits for a status read; the read itself goes on. */
export const SW_REFRESH_WAIT_MS = 60_000;

export interface SwAnswerRouterDeps {
  getProjectById?: (id: string) => object | undefined;
  operatorGuard?: MiddlewareHandler;
  swReader?: SwStatusReader & Partial<SwStatusRefresher>;
  swRunCommands?: SwRunCommands;
}

/** Reads the status again and waits for it, at most `SW_REFRESH_WAIT_MS`; false: it did not finish. */
async function readAgain(path: string, reader: SwAnswerRouterDeps["swReader"]): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = await Promise.race([
    Promise.resolve(reader?.refresh?.(path)).then(() => true),
    new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), SW_REFRESH_WAIT_MS))),
  ]);
  clearTimeout(timer);
  return done;
}

export function createSwAnswerRouter(deps: SwAnswerRouterDeps): Hono {
  const app = new Hono();
  const run = deps.swRunCommands ?? createSwRunCommands();
  const running = new Set<string>();
  /** Changes whose decision is recorded while `resume` failed: the answered question. */
  const recorded = new Map<string, string>();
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
      // Without sw.py nothing is run, not even a status read.
      let snapshot: SwSnapshot = readSwSnapshot(project, reader);
      if (snapshot.error === SW_MISSING_REASON) return c.json({ error: SW_MISSING_REASON }, 409);
      // Checked against the state now, not the one the Inbox last read: `sw` itself does not check which stop an answer is for.
      if (!(await readAgain(project.path, reader))) return c.json({ error: "The status could not be read in time. Try again." }, 409);
      snapshot = readSwSnapshot(project, reader);
      if (!snapshot.status || snapshot.error) {
        return c.json({ error: snapshot.error ?? "The status is not read yet. Try again." }, 409);
      }
      const plan = swAnswerCommands(snapshot.status, changeId, request);
      if ("refused" in plan) return c.json({ error: plan.refused }, 409);
      if (request.type === "answer" && recorded.get(key) === request.question) {
        const error = `The decision for this question is already recorded. Resume the change with: python -m sw resume ${changeId}`;
        return c.json({ error, recorded: true }, 409);
      }
      try {
        await run(project.path, changeId, plan.commands);
      } catch (err) {
        const half = err instanceof SwResumeFailed && request.type === "answer";
        if (half) recorded.set(key, request.question);
        await readAgain(project.path, reader); // the refusal may follow a partial change
        const error = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
        return c.json({ error, ...(half ? { recorded: true } : {}) }, 409);
      }
      recorded.delete(key);
      // Inbox, Board and task page read the same snapshot: answer once it shows the new state.
      await readAgain(project.path, reader);
      return c.json({ ok: true });
    } finally {
      running.delete(key);
    }
  });
  return app;
}
