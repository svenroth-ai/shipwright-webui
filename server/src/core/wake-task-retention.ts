/*
 * wake-task-retention.ts — what happens to finished wake tasks (wake-session
 * WU 4, FR-01.78; brief 4: "up to 20 wake tasks per assistant per day can
 * accumulate; hide done ones and decide pruning").
 *
 * Decision (recorded in the iterate's ADR): done wake tasks are
 *   - HIDDEN at once from every task list (the client, `lib/wakeTasks.ts`);
 *   - PRUNED, oldest first, when a wake task of the same assistant is created
 *     and more than `WAKE_DONE_KEEP` done ones exist for that assistant. 60 is
 *     three days at the daily brake of 20 wakes: enough to look back at what a
 *     wake did, small enough that the task list never grows by the day.
 *     Pruning removes the task row only; Claude Code's own transcript file is
 *     not the WebUI's to delete (constitution: never write ~/.claude), and the
 *     terminal's scrollback is cleaned by the existing daily sweep.
 *
 * The assistant of a wake task is the middle part of its idempotency key
 * (`wake:<assistant>:<id>`), which is set at create and never changes; the
 * claim names the same assistant but a released claim is gone from the row.
 */

import { parseIdempotencyKey, type TaskIdempotencyFields } from "./task-idempotency.js";

/** Done wake tasks kept per assistant; the oldest beyond this are pruned. */
export const WAKE_DONE_KEEP = 60;

export interface WakeTaskRow extends TaskIdempotencyFields {
  taskId: string;
  state: string;
  createdAt: string;
  leadTaskKind?: string;
  claimedBy?: string;
}

/** The assistant a wake task belongs to, or null when neither its key nor its claim names one. */
export function wakeAssistantOf(task: WakeTaskRow): string | null {
  const parsed = parseIdempotencyKey(task.idempotencyKey);
  if (parsed !== null && parsed.kind === "wake") return parsed.assistant;
  return typeof task.claimedBy === "string" && task.claimedBy !== "" ? task.claimedBy : null;
}

/** The done wake tasks of `assistant` beyond the newest `keep`, oldest first. */
export function doneWakeTasksToPrune<T extends WakeTaskRow>(tasks: Iterable<T>, assistant: string, keep: number = WAKE_DONE_KEEP): T[] {
  const done: T[] = [];
  for (const task of tasks) {
    if (task.leadTaskKind === "wake" && task.state === "done" && wakeAssistantOf(task) === assistant) done.push(task);
  }
  done.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.taskId < b.taskId ? 1 : -1)); // newest first
  return done.slice(Math.max(0, keep)).reverse();
}
