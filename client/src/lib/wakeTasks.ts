/*
 * wakeTasks.ts — the wake task on the client (wake-session WU 4, FR-01.78).
 *
 * A wake task is an internal task Leadwright's daemon makes when an assistant
 * wakes (`leadTaskKind: "wake"`). It is never a card on the board or a row in a
 * backlog: `hideWakeTasks` drops it from every task list the hooks serve. The
 * only place it shows is the assistant page's "Doing now" (`AssistantWakeNow`): a
 * running one with a link to its terminal, a stuck one as stuck.
 *
 * Stuck rule: a wake task that is not done and has no live terminal in the
 * server, once it is `WAKE_STUCK_AFTER_MS` old. The grace covers the moments
 * between the daemon creating the task and its start landing (the claim, the
 * launch-spec check, the spawn); past it, a task nobody is running and nobody
 * closed is one the daemon's idle close or a restart left behind.
 */

import { EXTERNAL_API, httpJson } from "./externalApi";

/** How long a wake task may exist without a live terminal before it reads as stuck (3 minutes). */
export const WAKE_STUCK_AFTER_MS = 3 * 60_000;

/** The wake tasks of every assistant (the server's task list leaves them out unless asked with `?kind=wake`). */
export async function listWakeTasks(): Promise<WakeTaskLike[]> {
  const json = await httpJson<{ tasks: WakeTaskLike[] }>(`${EXTERNAL_API}/tasks?kind=wake`);
  return json.tasks;
}

export interface WakeTaskLike {
  taskId: string;
  state: string;
  createdAt: string;
  leadTaskKind?: string;
  idempotencyKey?: string;
  claimedBy?: string;
  liveSession?: boolean;
}

export type WakeTaskStatus = "running" | "stuck" | "starting" | "done";

/** The task type of the client does not declare the kind (a grandfathered file), so it is read structurally. */
export const isWakeTask = (task: object): boolean => (task as { leadTaskKind?: string }).leadTaskKind === "wake";

/** Every list the board, backlog and inbox read: wake tasks are never in it. */
export function hideWakeTasks<T extends object>(tasks: T[]): T[] {
  return tasks.some(isWakeTask) ? tasks.filter((t) => !isWakeTask(t)) : tasks;
}

/** The assistant a wake task belongs to: the middle of its `wake:<assistant>:<id>` key, else its claimer. */
export function wakeAssistant(task: WakeTaskLike): string | null {
  const m = /^wake:([a-z0-9-]+):/.exec(task.idempotencyKey ?? "");
  if (m !== null) return m[1];
  return task.claimedBy ?? null;
}

export function wakeStatus(task: WakeTaskLike, now: number): WakeTaskStatus {
  if (task.state === "done") return "done";
  if (task.liveSession === true) return "running";
  const created = Date.parse(task.createdAt);
  return Number.isFinite(created) && now - created >= WAKE_STUCK_AFTER_MS ? "stuck" : "starting";
}

/** The wake tasks of one assistant that are not done, newest first, with their status. */
export function openWakeTasksOf<T extends WakeTaskLike>(tasks: T[], assistant: string, now: number): Array<{ task: T; status: WakeTaskStatus }> {
  return tasks
    .filter((t) => isWakeTask(t) && wakeAssistant(t) === assistant && t.state !== "done")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.taskId.localeCompare(a.taskId))
    .map((task) => ({ task, status: wakeStatus(task, now) }));
}
