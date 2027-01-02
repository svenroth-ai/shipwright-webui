/*
 * sw-draft.ts — "Save to Backlog" of a Shipwright 2.0 project: the draft is an
 * ordinary WebUI task with the iterate action that never started. Launching it
 * goes through `sw start` (external/sw-start); the 1.0 launch refuses it.
 */
import { isSwProject, type SwProject } from "./sw-board.js";
import { swBoardFieldsRefusal } from "./sw-board-store.js";
import { isSwChangeId } from "./sw-reopen.js";
import type { ExternalTask } from "./sdk-sessions-store.js";
import { isNeverStarted } from "./task-editability.js";

export type SwDraftProject = Pick<SwProject, "settings"> | undefined;

/** What every other way to start such a draft answers: only its Launch (`sw start`) begins it. */
export const SW_DRAFT_REFUSAL = "Launch this draft first.";

export function isSwDraft(task: ExternalTask, project: SwDraftProject): boolean {
  return task.actionId === "new-iterate" && isNeverStarted(task) && !!project && isSwProject(project as SwProject);
}

/** What a new 2.0 draft keeps beyond a 1.0 one: the chosen mode, "Bug fix" and the change it re-opens. Complexity steers the 1.0 run only. */
export function applySwDraftFields(task: ExternalTask, body: { autonomy?: unknown; swFix?: unknown; swReopens?: unknown }, project: SwDraftProject): void {
  if (!isSwDraft(task, project)) return;
  if (body.autonomy === "guided" || body.autonomy === "autonomous") task.autonomy = body.autonomy;
  if (body.swFix === true) task.swFix = true;
  if (isSwChangeId(body.swReopens)) task.swReopens = body.swReopens;
  delete task.complexityHint;
}

/** Why tags, area or "blocked by" sent for a task of a 2.0 project are refused; a 1.0 task keeps today's rules. */
export function swBoardRefusalFor(project: SwDraftProject, source: unknown): string | null {
  return project && isSwProject(project as SwProject) ? swBoardFieldsRefusal(source) : null;
}
