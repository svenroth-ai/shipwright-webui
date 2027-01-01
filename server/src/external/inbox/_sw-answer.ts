/*
 * POST /api/external/inbox/sw/:projectId/:changeId — the operator confirms or
 * answers a question of a Shipwright 2.0 change (core/sw-decide.ts), and the
 * change then goes on the way "Resume" does. It records an owner decision, so it sits behind the operator-route guard and is refused
 * when no guard is wired.
 */
import { Hono, type MiddlewareHandler } from "hono";

import { isSwProject, SW_MISSING_REASON, type SwProject } from "../../core/sw-board.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import {
  createSwRunCommands,
  parseSwAnswerRequest,
  SW_CHANGE_ID,
  swAnswerCommands,
  SwOutcomeUnknown,
  SwQuestionGone,
  SwResumeFailed,
  type SwRunCommands,
} from "../../core/sw-decide.js";
import {
  getSharedSwStatusReader,
  SW_STATUS_TIMEOUT_MS,
  type SwStatusReader,
  type SwStatusRefresher,
} from "../../core/sw-status-reader.js";
import { getSharedSwChangeReader, type SwChangeReader } from "../../core/sw-change-reader.js";
import { createSwContinue, swBusy, swBusyKey } from "../sw-start/continue-change.js";

/** How long the answer waits for the status read after the write; the read itself goes on. */
export const SW_REFRESH_WAIT_MS = 60_000;
/** Before the write the read must finish, so its own time limit plus its place in the queue. */
export const SW_CHECK_WAIT_MS = SW_STATUS_TIMEOUT_MS + 60_000;

export interface SwAnswerRouterDeps {
  getProjectById?: (id: string) => object | undefined;
  operatorGuard?: MiddlewareHandler;
  swReader?: SwStatusReader & Partial<SwStatusRefresher>;
  swRunCommands?: SwRunCommands;
  swChanges?: Pick<SwChangeReader, "expire">;
  swContinue?: ReturnType<typeof createSwContinue>["continueChange"];
  swBusy?: Set<string>;
}

/** Reads the status again and waits for it, at most `waitMs`; false: it did not finish. */
async function readAgain(path: string, reader: SwAnswerRouterDeps["swReader"], waitMs = SW_REFRESH_WAIT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = await Promise.race([
    Promise.resolve(reader?.refresh?.(path)).then(() => true),
    new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), waitMs))),
  ]);
  clearTimeout(timer);
  return done;
}

export interface SwAnswerRouter {
  app: Hono;
  /** The Inbox rows just built: a recorded question that is gone no longer blocks a later one. */
  observe(rows: Array<{ projectId: string; refId: string; title: string }>): void;
}

export function createSwAnswerRouter(deps: SwAnswerRouterDeps): SwAnswerRouter {
  const app = new Hono();
  const run = deps.swRunCommands ?? createSwRunCommands();
  const running = deps.swBusy ?? swBusy;
  const goOn = deps.swContinue ?? createSwContinue({}).continueChange;
  /**
   * Answered questions that must not be recorded again. Without `unsureId` the decision is recorded
   * and only `resume` failed. With it the write did not finish: `sw` offers another decision id for
   * the question only once that id is taken, so a different id means it was recorded.
   */
  const recorded = new Map<string, { projectId: string; changeId: string; question: string; unsureId?: string }>();
  const guard: MiddlewareHandler = async (c, next) =>
    deps.operatorGuard ? deps.operatorGuard(c, next) : c.json({ error: "operator_route_unavailable" }, 503);

  app.post("/api/external/inbox/sw/:projectId/:changeId", guard, async (c) => {
    const { projectId, changeId } = c.req.param();
    const project = deps.getProjectById?.(projectId) as SwProject | undefined;
    if (!project || !isSwProject(project)) return c.json({ error: "No Shipwright 2.0 project with this id." }, 404);
    const request = parseSwAnswerRequest(await c.req.json().catch(() => null));
    if (!SW_CHANGE_ID.test(changeId) || !request) return c.json({ error: "The answer is incomplete or too long." }, 400);

    const key = swBusyKey(project.path, changeId);
    if (running.has(key)) return c.json({ error: "An answer for this change is being recorded." }, 409);
    running.add(key);
    try {
      const reader = deps.swReader ?? getSharedSwStatusReader();
      // Without sw.py nothing is run, not even a status read.
      if (!hasSwEntry(project.path)) return c.json({ error: SW_MISSING_REASON }, 409);
      // Checked against the state now, not the one the Inbox last read: `sw` itself does not check which stop an answer is for.
      if (!(await readAgain(project.path, reader, SW_CHECK_WAIT_MS))) {
        return c.json({ error: "The status could not be read in time. Try again." }, 409);
      }
      const snapshot = reader.read(project.path);
      if (!snapshot.status || snapshot.error) {
        return c.json({ error: snapshot.error ?? "The status is not read yet. Try again." }, 409);
      }
      const plan = swAnswerCommands(snapshot.status, changeId, request);
      if ("refused" in plan) return c.json({ error: plan.refused }, 409);
      const before = recorded.get(key);
      if (request.type === "answer" && before?.question === request.question && before.unsureId !== request.decisionId) {
        const what = before.unsureId ? "An earlier answer to this question was at least partly recorded. Check the change, then resume it" : "The decision for this question is already recorded. Resume the change";
        const error = `${what} with: python -m sw resume ${changeId}`;
        return c.json({ error, recorded: true }, 409);
      }
      const expireChange = () => (deps.swChanges ?? getSharedSwChangeReader()).expire(project.path, changeId);
      try {
        await run(project.path, changeId, plan.commands);
      } catch (err) {
        const half = err instanceof SwResumeFailed && request.type === "answer";
        if (half) recorded.set(key, { projectId, changeId, question: request.question });
        if (err instanceof SwOutcomeUnknown && request.type === "answer") {
          recorded.set(key, { projectId, changeId, question: request.question, unsureId: request.decisionId });
        }
        expireChange();
        await readAgain(project.path, reader); // the refusal may follow a partial change
        const said = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
        // The reviewed text moved on: the card shows the new one with a new Yes.
        const error = said.includes("Confirm the reviewed proposal against the current delta")
          ? "The proposal has changed. Read it again and confirm." : said;
        const unknown = err instanceof SwOutcomeUnknown ? { outcomeUnknown: true } : {};
        const stale = err instanceof SwQuestionGone ? { stale: true } : {};
        return c.json({ error, ...(half ? { recorded: true } : {}), ...unknown, ...stale }, 409);
      }
      recorded.delete(key);
      expireChange(); // the task page reads its change on its own
      // The answer is recorded whatever happens now: why no run started is a notice, not a failure.
      const { error: notice } = await goOn({ id: projectId, path: project.path }, changeId, { onlyIfReady: true });
      // Inbox and Board read the same snapshot: answer once it shows the new state.
      await readAgain(project.path, reader);
      return c.json({ ok: true, ...(notice ? { notice } : {}) });
    } finally {
      running.delete(key);
    }
  });
  return {
    app,
    observe(rows) {
      for (const [key, r] of recorded) {
        const listed = rows.some((row) => row.projectId === r.projectId && row.refId === r.changeId && row.title === r.question);
        if (!listed) recorded.delete(key);
      }
    },
  };
}
