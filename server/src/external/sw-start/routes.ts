/*
 * external/sw-start/routes.ts — POST /api/external/projects/:id/sw-changes:
 * "New change" of a Shipwright 2.0 project. One start per change at a time.
 * The change that was started is read on its own and put into the project's
 * snapshot, so its card and task page exist when the answer arrives.
 * With `draftTaskId` the change is a saved draft, which goes once it exists.
 * POST .../sw-changes/preview gives the command as text; it runs nothing.
 * POST .../sw-changes/:changeId/continue is "Resume" on its task page,
 * POST .../sw-changes/:changeId/stop its "Stop run".
 */
import { Hono, type Context } from "hono";

import { getConfig } from "../../config.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject, SW_MISSING_REASON } from "../../core/sw-board.js";
import { getSharedSwBoardStore, readSwBoardFields, swBoardFieldsRefusal, type SwBoardStore } from "../../core/sw-board-store.js";
import { defaultCliChildSpawn } from "../../core/cli-child-spawn.js";
import { getSharedSwChangeReader, parseSwChange, type SwChangeDetail, type SwChangeReader } from "../../core/sw-change-reader.js";
import { continueSwChange, SwNotContinued, SwResumeUnknown } from "../../core/sw-continue.js";
import { sharedSwFindingLinks, SW_FINDING_ID_RE, type SwFindingLinks } from "../../core/sw-finding-links.js";
import { sharedSwStopRequests, stopSwRun, SwNotStopped, type SwStopRequests } from "../../core/sw-stop.js";
import { swRunFolder, swNewestRun } from "../../core/sw-last-run.js";
import { isSwDraft } from "../../core/sw-draft.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { parseSwStartRequest, startSwChange, swChangeId, swStartPreview, SwRunFailed, SwStartUnknown, type SwStartDeps } from "../../core/sw-start.js";
import { checkSwStatus } from "../../core/sw-status-parse.js";
import { getSharedSwStatusReader, runSw, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS, type SwChange, type SwStatusAdder, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { checkClaimHolderGate } from "../launch/claim-holder-gate.js";

export interface SwStartRouterDeps extends SwStartDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  adder?: SwStatusAdder;
  refresher?: Pick<SwStatusRefresher, "refresh">;
  stops?: SwStopRequests;
  changes?: Pick<SwChangeReader, "expire" | "replace">;
  dataDir?: string;
  hasEntry?: (projectPath: string) => boolean;
  links?: Pick<SwFindingLinks, "link">;
  /** A new change that could not be read at once. */
  unread?: (projectId: string, changeId: string) => void;
  /** The saved drafts: read one, and delete it the way a task is deleted. */
  drafts?: { get(taskId: string): ExternalTask | undefined | Promise<ExternalTask | undefined>; remove(taskId: string): Promise<void> };
  board?: Pick<SwBoardStore, "save">;
}

export function createSwStartRouter(deps: SwStartRouterDeps): Hono {
  const app = new Hono();
  const running = new Set<string>();
  const stops = deps.stops ?? sharedSwStopRequests;

  /** Reads one change now and puts it into the project's snapshot; the single change passes the list's field checks. */
  const readChange = async (projectPath: string, changeId: string): Promise<SwChangeDetail> => {
    const spawn = deps.spawn ?? defaultCliChildSpawn;
    const stdout = await runSw(projectPath, ["-m", "sw", "status", changeId, "--json"], "status command", spawn, SW_STATUS_TIMEOUT_MS);
    const change = parseSwChange(stdout, changeId);
    checkSwStatus({ schema_version: SW_STATUS_SCHEMA_VERSION, changes: [change] });
    return change;
  };
  const show = (projectPath: string, change: SwChangeDetail): void => {
    (deps.adder ?? getSharedSwStatusReader()).add(projectPath, change as unknown as SwChange);
  };

  app.post("/api/external/projects/:id/sw-changes/preview", async (c) => {
    const project = deps.getProjectById?.(c.req.param("id"));
    if (!project?.path || !isSwProject(project)) return c.json({ error: "Not a Shipwright 2.0 project" }, 404);
    return c.json({ command: swStartPreview(await c.req.json().catch(() => null)) });
  });
  app.post("/api/external/projects/:id/sw-changes", async (c) => {
    const project = deps.getProjectById?.(c.req.param("id"));
    if (!project?.path || !isSwProject(project)) return c.json({ error: "Not a Shipwright 2.0 project" }, 404);
    if (!(deps.hasEntry ?? hasSwEntry)(project.path)) return c.json({ error: SW_MISSING_REASON }, 409);
    const body = (await c.req.json().catch(() => null)) as { draftTaskId?: unknown; board?: unknown; findingId?: unknown; claimToken?: unknown } | null;
    // A draft is started with what is saved, not with what the request says.
    const draftId = typeof body?.draftTaskId === "string" ? body.draftTaskId : null;
    const draft = draftId ? await deps.drafts?.get(draftId) : undefined;
    if (draftId && (!draft || draft.projectId !== project.id || !isSwDraft(draft, project))) {
      return c.json({ error: "This draft is no longer there." }, 404);
    }
    // The launch route's claim rule: a claimed draft is started by its claim holder only.
    if (draft && !checkClaimHolderGate(draft, typeof body?.claimToken === "string" ? body.claimToken : undefined).allowed) {
      return c.json({ error: `This draft is claimed by ${draft.claimedBy ?? "someone else"}. It was not started.` }, 409);
    }
    const tooLarge = swBoardFieldsRefusal(body?.board);
    if (tooLarge) return c.json({ error: tooLarge }, 400);
    const request = parseSwStartRequest(
      draft ? { title: draft.title, description: draft.description, client: draft.runtime, mode: draft.autonomy ?? "guided" } : body,
    );
    if (!request) return c.json({ error: "Give a title, and keep title and description short." }, 400);
    const changeId = swChangeId(request.title);
    if (!changeId) return c.json({ error: "Give the change a title with letters or digits." }, 400);

    const key = `${project.id}\n${changeId}`;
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
        await (deps.board ?? getSharedSwBoardStore()).save(project.path, changeId, readSwBoardFields(draft ?? body?.board));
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
  const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).slice(0, 2000);
  /** After a write: the task page and the board get a fresh read, else they read again. */
  const readAgain = async (projectPath: string, changeId: string): Promise<void> => {
    const changes = deps.changes ?? getSharedSwChangeReader();
    try {
      const current = await readChange(projectPath, changeId);
      changes.replace(projectPath, current);
      show(projectPath, current);
    } catch {
      changes.expire(projectPath, changeId);
    }
  };

  app.post("/api/external/projects/:id/sw-changes/:changeId/continue", async (c) => {
    const found = named(c);
    if ("refused" in found) return found.refused;
    const { project, changeId } = found;

    const key = `${project.id}\n${changeId}`;
    if (running.has(key)) return c.json({ error: "This change is already being continued or stopped." }, 409);
    running.add(key);
    try {
      const runs = swRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, changeId);
      let read: SwChangeDetail;
      try {
        read = await readChange(project.path, changeId);
      } catch (err) {
        return c.json({ error: reasonOf(err) }, 409);
      }
      let failure: string | null = null;
      let cutOff = false;
      try {
        await continueSwChange(project.path, runs, read, deps);
      } catch (err) {
        failure = reasonOf(err);
        // The Inbox holds its buttons after a write that may or may not have happened.
        cutOff = err instanceof SwResumeUnknown;
        // Nothing was written: the answer is the reason alone.
        if (err instanceof SwNotContinued) return c.json({ error: failure }, 409);
      }
      stops.forget(project.path, changeId);
      await readAgain(project.path, changeId);
      return failure ? c.json({ error: failure, ...(cutOff ? { outcomeUnknown: true } : {}) }, 409) : c.json({ changeId });
    } finally {
      running.delete(key);
    }
  });

  app.post("/api/external/projects/:id/sw-changes/:changeId/stop", async (c) => {
    const found = named(c);
    if ("refused" in found) return found.refused;
    const { project, changeId } = found;

    const key = `${project.id}\n${changeId}`;
    if (running.has(key)) return c.json({ error: "This change is already being continued or stopped." }, 409);
    running.add(key);
    try {
      const runs = swRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, changeId);
      const newestRun = swNewestRun(runs);
      let answer;
      try {
        answer = await stopSwRun(project.path, await readChange(project.path, changeId), deps.spawn);
      } catch (err) {
        if (!(err instanceof SwNotStopped)) await readAgain(project.path, changeId);
        return c.json({ error: reasonOf(err) }, 409);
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
