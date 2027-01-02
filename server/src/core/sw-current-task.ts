/*
 * sw-current-task.ts — the task page's card from the single change export, which
 * the feed reads too. The project snapshot the board shows can be minutes older.
 */
import { swTaskCards, type SwTaskCard } from "./sw-board.js";
import type { SwChangeSnapshot } from "./sw-change-reader.js";
import { swOfferedActions } from "./sw-continue.js";
import type { SwReopenFields } from "./sw-reopen.js";
import { checkSwStatus, SW_STATUS_SCHEMA_VERSION } from "./sw-status-parse.js";
import type { ExternalRouteProjectView } from "../external/_shared/helpers.js";

/** `swResume`/`swStop`: the page offers Resume or "Stop run"; `swStopId`: the stop that Resume is for. `swPending`: the change is not read yet; ask again soon. */
export type SwPageTask = SwTaskCard & SwReopenFields & { swResume?: boolean; swStop?: boolean; swStopId?: string; swPending?: boolean };

export function swCurrentTask(
  bound: { project: ExternalRouteProjectView; task: SwTaskCard },
  { change, error }: SwChangeSnapshot,
  dataDir?: string,
): SwPageTask {
  // The project is not read yet: its waiting card stays until it is.
  if ((bound.task as SwPageTask).swPending) return bound.task;
  if (!change) return error ? bound.task : { ...bound.task, swPending: true };
  try {
    const status = checkSwStatus({ schema_version: SW_STATUS_SCHEMA_VERSION, changes: [change] });
    const project = { ...bound.project, path: bound.project.path ?? "" };
    const card = swTaskCards(project, { status, error: null }, undefined, dataDir).find((c) => c.taskId === bound.task.taskId);
    if (!card) return bound.task;
    // One change alone cannot name the one it re-opens; the board's card can.
    const { swReopensTitle } = bound.task as SwPageTask;
    return { ...card, ...(card.swReopens && swReopensTitle ? { swReopensTitle } : {}), ...swOfferedActions(change) };
  } catch {
    return bound.task; // not in the board's shape: keep what the board shows
  }
}
