/*
 * swBoard.ts — the board's side of Shipwright 2.0 projects. The server answers
 * their changes as read-only cards (`?changes=only`, mirror of
 * `server/src/core/sw-board.ts`): no session stands behind them, so they offer
 * no launch and their task page only shows. A change card has a menu (Open,
 * Resume, Stop run) and can be dragged; its column is the user's, its state is
 * the core's.
 */
import { EXTERNAL_API, httpJson, type ExternalTask } from "./externalApi";

/** The query of the 2.0 cards, kept apart from the stored tasks' (`useSwCards`). */
export const SW_CARDS_KEY = ["external-tasks-sw-cards"] as const;

type MaybeReadOnly = { readOnly?: boolean; readOnlyNote?: string };

/** A read-only change has a task page; a card that stands for the project (key ":...") has none. */
export function opensTaskPage(task: ExternalTask): boolean {
  return !isReadOnlyTask(task) || !task.taskId.includes("::");
}

/** The card of one change: it has a menu and can be dragged. */
export function isSwChangeCard(task: ExternalTask): boolean {
  return isReadOnlyTask(task) && opensTaskPage(task);
}

/** The task id alone says it: known before the task has loaded. */
export function isSwTaskId(taskId: string | null | undefined): boolean {
  return Boolean(taskId?.startsWith("sw:"));
}

/** The server says the change can be continued (`swResume`, its card and task page). */
export function swResumable(task: ExternalTask): boolean {
  return (task as ExternalTask & { swResume?: boolean }).swResume === true;
}

/** A delivered change whose core knows how to re-open it (`swReopen`). */
export function swReopenable(task: ExternalTask): boolean {
  return (task as ExternalTask & { swReopen?: boolean }).swReopen === true;
}

/** The earlier change this one re-opens: its id, and its name where the server could tell it. */
export function swReopens(task: ExternalTask): { id: string; title: string } | undefined {
  const { swReopens: id, swReopensTitle: title } = task as ExternalTask & { swReopens?: string; swReopensTitle?: string };
  return id ? { id, title: title ?? id } : undefined;
}

/** The stop this card or page was drawn from (`swStopId`), which its "Resume" sends back. */
export function swStopId(task: ExternalTask): string | undefined {
  return (task as ExternalTask & { swStopId?: string }).swStopId;
}

/** This card or page was drawn without a stop (`swNoStop`), which its "Resume" says. */
export function swNoStop(task: ExternalTask): boolean {
  return (task as ExternalTask & { swNoStop?: boolean }).swNoStop === true;
}

/** A run works on the change, so "Stop run" is offered (`swStop`, its card and task page). */
export function swStoppable(task: ExternalTask): boolean {
  return (task as ExternalTask & { swStop?: boolean }).swStop === true;
}

/** "Stop run" was asked and the change does not show the stop yet (server `external/sw-task/routes.ts`). */
export function swStopping(task: ExternalTask): boolean {
  return (task as ExternalTask & { swStopping?: boolean }).swStopping === true;
}

/** The requested stop ends the running step at once (the chat's Stop), not after it. */
export function swStoppingNow(task: ExternalTask): boolean {
  return (task as ExternalTask & { swStoppingNow?: boolean }).swStoppingNow === true;
}

/** Why `sw` could not read this change, if it could not. */
export function swUnavailable(task: ExternalTask): string | undefined {
  return (task as ExternalTask & { swUnavailable?: string }).swUnavailable;
}

export function isReadOnlyTask(task: ExternalTask): boolean {
  return (task as ExternalTask & MaybeReadOnly).readOnly === true;
}

/** What the next step is about, shown as the card's tooltip. */
export function readOnlyNote(task: ExternalTask): string | undefined {
  return (task as ExternalTask & MaybeReadOnly).readOnlyNote;
}

export async function listSwCards(): Promise<ExternalTask[]> {
  const json = await httpJson<{ tasks: ExternalTask[] }>(`${EXTERNAL_API}/tasks?changes=only`);
  // An older server ignores the parameter and returns every stored task.
  return json.tasks.filter(isReadOnlyTask);
}

/** The cards of the 2.0 changes that took up a finding, for the Triage rows. */
export async function listSwLinkedCards(): Promise<ExternalTask[]> {
  const json = await httpJson<{ tasks: ExternalTask[] }>(`${EXTERNAL_API}/tasks?changes=linked`);
  // An older server ignores the parameter and returns every stored task.
  return json.tasks.filter(isReadOnlyTask);
}

/** The card for a 2.0 project whose cards could not be fetched at all. */
export function swFetchFailedCard(projectId: string, reason: string): ExternalTask {
  const title = `Shipwright 2.0 status could not be read: ${reason}`;
  return {
    taskId: `sw:${projectId}::fetch`,
    sessionUuid: "",
    cwd: "",
    pluginDirs: [],
    projectId,
    title,
    state: "idle",
    taskStateId: "blocked",
    createdAt: "",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    readOnly: true,
    readOnlyNote: title,
  } as ExternalTask;
}

/** "Read again" was asked and `sw` is still reading; or why that read failed. */
export const swReading = (task: ExternalTask): boolean => Boolean((task as { swReading?: boolean }).swReading);
export const swReadError = (task: ExternalTask): string | undefined => (task as { swReadError?: string }).swReadError;
