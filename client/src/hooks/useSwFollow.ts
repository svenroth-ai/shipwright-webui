/*
 * useSwFollow - Stop, Resume or an answer was just given on the page of a Shipwright 2.0 change: what the page shows
 * of it is read again at once and then every second, instead of at the next ordinary poll. It ends by itself.
 */
import type { QueryClient } from "@tanstack/react-query";

export const SW_FOLLOW_POLL_MS = 1_000;
/** How long the page keeps up; the server gives up following a change after the same time. */
export const SW_FOLLOW_WINDOW_MS = 60_000;

const followKey = (taskId: string) => ["sw-follow", taskId] as const;

export function followSwChange(qc: QueryClient, taskId: string): void {
  qc.setQueryData(followKey(taskId), Date.now());
  // Every query of this page names the change in its key.
  void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "sw-follow" && query.queryKey.includes(taskId) });
}

export function swFollowing(qc: QueryClient, taskId: string): boolean {
  const since = qc.getQueryData<number>(followKey(taskId));
  return since !== undefined && Date.now() - since < SW_FOLLOW_WINDOW_MS;
}
