/*
 * sw-current-task.ts — the task page's card from the single change export, which
 * the feed reads too. The project snapshot the board shows can be minutes older.
 */
import { swTaskCards, type SwTaskCard } from "./sw-board.js";
import type { SwChangeSnapshot } from "./sw-change-reader.js";
import { swWhyNotResumable } from "./sw-continue.js";
import { checkSwStatus, SW_STATUS_SCHEMA_VERSION } from "./sw-status-parse.js";
import type { ExternalRouteProjectView } from "../external/_shared/helpers.js";

/** `swResume`/`swStop`: the page offers Resume or "Stop run". `swPending`: the change is not read yet; ask again soon. */
export type SwPageTask = SwTaskCard & { swResume?: boolean; swStop?: boolean; swPending?: boolean };

export function swCurrentTask(
  bound: { project: ExternalRouteProjectView; task: SwTaskCard },
  { change, error }: SwChangeSnapshot,
): SwPageTask {
  // The project is not read yet: its waiting card stays until it is.
  if ((bound.task as SwPageTask).swPending) return bound.task;
  if (!change) return error ? bound.task : { ...bound.task, swPending: true };
  try {
    // `clarify` with no confirmation open has asked nothing: its turn is work like any other step, not a wait.
    const asked = change.confirmation?.question && !change.confirmation.answer;
    const shown = change.next_step === "clarify" && !asked ? { ...change, next_step: "plan" } : change;
    const status = checkSwStatus({ schema_version: SW_STATUS_SCHEMA_VERSION, changes: [shown] });
    const project = { ...bound.project, path: bound.project.path ?? "" };
    const card = swTaskCards(project, { status, error: null }).find((c) => c.taskId === bound.task.taskId);
    if (!card) return bound.task;
    const swStop = change.run_active === true && change.next_step !== "stop" && change.delivery?.status !== "delivered";
    return { ...card, swResume: change.run_active === false && swWhyNotResumable(change) === null, swStop };
  } catch {
    return bound.task; // not in the board's shape: keep what the board shows
  }
}
