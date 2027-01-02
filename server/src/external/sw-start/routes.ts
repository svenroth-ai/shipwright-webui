/*
 * external/sw-start/routes.ts — POST /api/external/projects/:id/sw-changes:
 * "New change" of a Shipwright 2.0 project. One start per change at a time.
 * The change that was started is read on its own and put into the project's
 * snapshot, so its card and task page exist when the answer arrives.
 * With `draftTaskId` the change is a saved draft, which goes once it exists.
 * POST .../sw-changes/preview gives the command as text; it runs nothing.
 * POST .../sw-changes/:changeId/continue is "Resume" on its task page,
 * POST .../sw-changes/:changeId/stop its "Stop run",
 * POST .../sw-changes/:changeId/read its "Read again": starts or joins one `sw status` of the change.
 * "Start campaign" is registered here too (campaign-start.ts).
 * Start, continue and stop sit behind the operator-route guard and are refused when no
 * guard is wired.
 */
import { Hono, type Context, type MiddlewareHandler } from "hono";

import { getConfig } from "../../config.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject, SW_MISSING_REASON } from "../../core/sw-board.js";
import { getSharedSwBoardStore, readSwBoardFields, swBoardFieldsRefusal, type SwBoardStore } from "../../core/sw-board-store.js";
import { sharedSwFindingLinks, SW_FINDING_ID_RE, type SwFindingLinks } from "../../core/sw-finding-links.js";
import { sharedSwStopRequests, stopSwRun } from "../../core/sw-stop.js";
import { swRunFolder, swNewestRun } from "../../core/sw-last-run.js";
import { isSwDraft } from "../../core/sw-draft.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { parseSwStartRequest, startSwChange, swChangeId, swStartPreview, SwRunFailed, SwStartUnknown } from "../../core/sw-start.js";
import { getSharedSwStatusReader } from "../../core/sw-status-reader.js";
import { getSharedSwChangeReader } from "../../core/sw-change-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { swStopIdOf } from "../../core/sw-stop-id.js";
import { checkClaimHolderGate } from "../launch/claim-holder-gate.js";
import { registerSwCampaignStart, type SwCampaignStartDeps } from "./campaign-start.js";
import { createSwContinue, swBusy, swBusyKey, swReasonOf, type SwContinued, type SwContinueDeps } from "./continue-change.js";

export interface SwStartRouterDeps extends SwContinueDeps, Pick<SwCampaignStartDeps, "campaigns" | "settings"> {
  operatorGuard?: MiddlewareHandler;
  /** The changes being written to; shared with the Inbox answer route. */
  busy?: Set<string>;
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  hasEntry?: (projectPath: string) => boolean;
  links?: Pick<SwFindingLinks, "link">;
  /** A new change that could not be read at once. */
  unread?: (projectId: string, changeId: string) => void;
  /** The saved drafts: read one, and delete it the way a task is deleted. */
  drafts?: { get(taskId: string): ExternalTask | undefined | Promise<ExternalTask | undefined>; remove(taskId: string): Promise<void> };
  board?: Pick<SwBoardStore, "save" | "saveColumn">;
}

export function createSwStartRouter(deps: SwStartRouterDeps): Hono {
  const app = new Hono();
  const running = deps.busy ?? swBusy;
  const stops = deps.stops ?? sharedSwStopRequests;
  const { readChange, show, readAgain, continueChange, refusedNow, continueLater, forgetFailure } = createSwContinue(deps);
  const guard: MiddlewareHandler = async (c, next) =>
    deps.operatorGuard ? deps.operatorGuard(c, next) : c.json({ error: "operator_route_unavailable" }, 503);

  registerSwCampaignStart(app, guard, running, deps);

  app.post("/api/external/projects/:id/sw-changes/preview", async (c) => {
    const project = deps.getProjectById?.(c.req.param("id"));
    if (!project?.path || !isSwProject(project)) return c.json({ error: "Not a Shipwright 2.0 project" }, 404);
    return c.json({ command: swStartPreview(await c.req.json().catch(() => null)) });
  });
  app.post("/api/external/projects/:id/sw-changes", guard, async (c) => {
    const project = deps.getProjectById?.(c.req.param("id"));
    if (!project?.path || !isSwProject(project)) return c.json({ error: "Not a Shipwright 2.0 project" }, 404);
    if (!(deps.hasEntry ?? hasSwEntry)(project.path)) return c.json({ error: SW_MISSING_REASON }, 409);
    const body = (await c.req.json().catch(() => null)) as { draftTaskId?: unknown; board?: unknown; findingId?: unknown } | null;
    // A draft is started with what is saved, not with what the request says.
    const draftId = typeof body?.draftTaskId === "string" ? body.draftTaskId : null;
    const draft = draftId ? await deps.drafts?.get(draftId) : undefined;
    if (draftId && (!draft || draft.projectId !== project.id || !isSwDraft(draft, project))) {
      return c.json({ error: "This draft is no longer there." }, 404);
    }
    // The launch route's claim rule without its token: no 2.0 client holds one, and `sw loop` has no perimeter for a holder.
    if (draft && !checkClaimHolderGate(draft, undefined).allowed) {
      return c.json({ error: `This draft is claimed by ${draft.claimedBy ?? "someone else"}. It was not started.` }, 409);
    }
    const tooLarge = swBoardFieldsRefusal(draft ?? body?.board);
    if (tooLarge) return c.json({ error: tooLarge }, 400);
    const request = parseSwStartRequest(
      draft ? { title: draft.title, description: draft.description, client: draft.runtime, mode: draft.autonomy ?? "guided", fix: draft.swFix } : body,
    );
    if (!request) return c.json({ error: "Give a title, and keep title and description short." }, 400);
    const changeId = swChangeId(request.title);
    if (!changeId) return c.json({ error: "Give the change a title with letters or digits." }, 400);

    const key = swBusyKey(project.path, changeId);
    if (running.has(key)) return c.json({ error: "This change is already being started." }, 409);
    running.add(key);
    try {
      const data = deps.dataDir ?? getConfig().registryDir;
      let failure: string | null = null;
      let exists = true;
      try {
        await startSwChange(project.path, swRunFolder(data, project.id, changeId), changeId, request, deps);
      } catch (err) {
        const error = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
        if (!(err instanceof SwRunFailed || err instanceof SwStartUnknown)) return c.json({ error }, 409);
        failure = error;
        exists = err instanceof SwRunFailed;
      }
      // The change exists from here on (or may, after a cut-off start), whatever its run does.
      // "Fix now": the finding it was started from is remembered here, not in 2.0.
      const finding = body?.findingId;
      if (typeof finding === "string" && SW_FINDING_ID_RE.test(finding)) {
        (deps.links ?? sharedSwFindingLinks).link(project.id, finding, changeId);
      }
      try {
        show(project.path, await readChange(project.path, changeId));
        exists = true;
      } catch {
        // Its task page waits, and the status is read again at once.
        deps.unread?.(project.id, changeId);
        void (deps.refresher ?? getSharedSwStatusReader()).refresh(project.path).catch(() => undefined);
      }
      const taskId = `sw:${project.id}:${changeId}`;
      let replaced = false;
      let left = false;
      // Only a change that is known to exist takes over the draft's place and board fields.
      if (exists) {
        const board = deps.board ?? getSharedSwBoardStore();
        await board.save(project.path, changeId, readSwBoardFields(draft ?? body?.board));
        // A new change: its card stands where the user had moved the draft. What an earlier change of this id kept goes.
        const placed = draft?.boardColumn ? { column: draft.boardColumn, delivered: false } : null;
        await board.saveColumn(project.path, changeId, placed).catch((err: Error) =>
          console.warn(`[sw-start] board column of ${changeId} not saved: ${err.message}`),
        );
        if (draft) {
          try {
            await deps.drafts?.remove(draft.taskId);
            replaced = true;
          } catch (err) {
            left = true;
            console.warn(`[sw-start] draft ${draft.taskId} not removed after ${changeId} started: ${(err as Error).message}`);
          }
        }
      }
      // A draft that stays must be named, where it was launched from.
      if (left) {
        const kept = `The change ${changeId} started, but its draft could not be removed. Delete the draft by hand.`;
        return c.json({ error: failure ? `${failure} ${kept}` : kept, changeId }, 409);
      }
      if (failure) return c.json({ error: failure, changeId, ...(replaced ? { taskId } : {}) }, 409);
      return c.json({ changeId, taskId }, 201);
    } finally {
      running.delete(key);
    }
  });
  /** The change of a 2.0 project a request names; else the refusal. */
  const named = (c: Context) => {
    const project = deps.getProjectById?.(c.req.param("id") ?? "");
    const changeId = c.req.param("changeId") ?? "";
    if (!project?.path || !isSwProject(project) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(changeId)) {
      return { refused: c.json({ error: "Not a change of a Shipwright 2.0 project" }, 404) };
    }
    if (!(deps.hasEntry ?? hasSwEntry)(project.path)) return { refused: c.json({ error: SW_MISSING_REASON }, 409) };
    return { project: { id: project.id, path: project.path }, changeId };
  };
  app.post("/api/external/projects/:id/sw-changes/:changeId/continue", guard, async (c) => {
    const found = named(c);
    if ("refused" in found) return found.refused;
    const { project, changeId } = found;
    // The Inbox names the stop it showed; page and card send its identifier only, and no body without one.
    const body = (await c.req.json().catch(() => null)) as { question?: unknown; stopId?: unknown } | null;
    const question = typeof body?.question === "string" ? body.question : undefined;
    const stopId = swStopIdOf(body?.stopId);
    if (stopId === null) return c.json({ error: "The stop identifier is not valid." }, 400);
    const refused = ({ error, outcomeUnknown, stale }: SwContinued) =>
      c.json({ error, ...(outcomeUnknown ? { outcomeUnknown } : {}), ...(stale ? { stale } : {}) }, 409);

    const key = swBusyKey(project.path, changeId);
    if (running.has(key)) return c.json({ error: "This change is already being continued or stopped." }, 409);
    // Held until `sw` is through, so a second click or another tab starts nothing.
    running.add(key);
    let later = false;
    try {
      const now = refusedNow(project.path, changeId, question, stopId);
      if (now?.refused) {
        void readAgain(project.path, changeId).catch(() => undefined);
        return c.json({ error: now.refused }, 409);
      }
      if (now) {
        later = true;
        let beforeRun = (): void => undefined;
        const written = new Promise<void>((resolve) => (beforeRun = resolve));
        const done = continueLater(project, changeId, { question, stopId, beforeRun }).finally(() => running.delete(key));
        // With an identifier `sw` may refuse the resume: the answer waits for that one command, not for the run.
        const early = stopId ? await Promise.race([written, done]) : undefined;
        return early?.error ? refused(early) : c.json({ changeId });
      }
      // A new attempt: what the last one said is over.
      forgetFailure(project.id, changeId);
      const done = await continueChange(project, changeId, { question, stopId });
      return done.error ? refused(done) : c.json({ changeId });
    } finally {
      if (!later) running.delete(key);
    }
  });

  // Never waits for `sw`: the task page asks until the read is over. A write at the change reads it itself.
  app.post("/api/external/projects/:id/sw-changes/:changeId/read", guard, async (c) => {
    const found = named(c);
    if ("refused" in found) return found.refused;
    const { project, changeId } = found;
    if (!running.has(swBusyKey(project.path, changeId))) (deps.changes ?? getSharedSwChangeReader()).readNow?.(project.path, changeId);
    return c.json({ changeId }, 202);
  });

  app.post("/api/external/projects/:id/sw-changes/:changeId/stop", guard, async (c) => {
    const found = named(c);
    if ("refused" in found) return found.refused;
    const { project, changeId } = found;

    const key = swBusyKey(project.path, changeId);
    if (running.has(key)) return c.json({ error: "This change is already being continued or stopped." }, 409);
    running.add(key);
    try {
      const runs = swRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, changeId);
      const newestRun = swNewestRun(runs);
      let answer;
      try {
        answer = await stopSwRun(project.path, await readChange(project.path, changeId), deps.spawn);
      } catch (err) {
        // Also after a refusal: the card that offered the stop was older than this.
        await readAgain(project.path, changeId);
        return c.json({ error: swReasonOf(err) }, 409);
      }
      if (answer.requested) {
        answer.message ??= "The stop takes effect after the current step.";
        stops.remember(project.path, changeId, answer.message, newestRun);
      }
      await readAgain(project.path, changeId);
      return c.json({ message: answer.message });
    } finally {
      running.delete(key);
    }
  });
  return app;
}
