/*
 * swBoard.ts — the board's side of Shipwright 2.0 projects. The server answers
 * their changes as read-only cards (`?changes=only`, mirror of
 * `server/src/core/sw-board.ts`): no session stands behind them, so they offer
 * no menu, no launch, no drag and no task page.
 */
import { EXTERNAL_API, httpJson, type ExternalTask } from "./externalApi";

type MaybeReadOnly = { readOnly?: boolean; readOnlyNote?: string };

export function isReadOnlyTask(task: ExternalTask): boolean {
  return (task as ExternalTask & MaybeReadOnly).readOnly === true;
}

/** What the next step is about, shown as the card's tooltip. */
export function readOnlyNote(task: ExternalTask): string | undefined {
  return (task as ExternalTask & MaybeReadOnly).readOnlyNote;
}

export async function listSwCards(): Promise<ExternalTask[]> {
  const json = await httpJson<{ tasks: ExternalTask[] }>(`${EXTERNAL_API}/tasks?changes=only`);
  return json.tasks;
}
