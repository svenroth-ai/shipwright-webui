/*
 * boardFilterModel — pure matching + counting for the board's new filter axes.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Three axes, all client-side over the already-loaded task list:
 *   - search     — free text over title + description (more filter than search)
 *   - task state — the user-owned Task state (lib/taskStates.ts), plus a
 *                  "no task state" bucket
 *   - tags       — free tags, OR ("any") or AND ("all") across the selection
 * They combine with the existing session-state / lead-tag / claim filters by AND.
 */
import type { ExternalTask } from "./externalApi";
import { LEAD_TAG_PREFIXES } from "./leadTags";

/** Filter-set value standing for "tasks without a task state". */
export const NO_TASK_STATE = "__none__";

export type TagMode = "any" | "all";

/** Lowercased, whitespace-split search terms; empty query → no terms. */
export function parseSearch(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every term must appear in the title or description (case-insensitive). */
export function matchesSearch(task: Pick<ExternalTask, "title" | "description">, terms: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const hay = `${task.title}\n${task.description ?? ""}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export function matchesTaskState(task: Pick<ExternalTask, "taskStateId">, selected: ReadonlySet<string>): boolean {
  if (selected.size === 0) return true;
  return selected.has(task.taskStateId ?? NO_TASK_STATE);
}

export function matchesTags(task: Pick<ExternalTask, "tags">, selected: ReadonlySet<string>, mode: TagMode): boolean {
  if (selected.size === 0) return true;
  const own = task.tags ?? [];
  return mode === "all" ? [...selected].every((t) => own.includes(t)) : [...selected].some((t) => own.includes(t));
}

/** Machine-owned lead tags are filtered by their own control, never by this one. */
export const isLeadTag = (tag: string): boolean => LEAD_TAG_PREFIXES.some((p) => tag.startsWith(p));

/** Free tags in the list with how many tasks carry each, most-used first. */
export function countTags(tasks: readonly ExternalTask[]): { tag: string; count: number }[] {
  const m = new Map<string, number>();
  for (const t of tasks) for (const tag of new Set(t.tags ?? [])) if (!isLeadTag(tag)) m.set(tag, (m.get(tag) ?? 0) + 1);
  return [...m.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Tasks per task-state id (`NO_TASK_STATE` for unset). */
export function countTaskStates(tasks: readonly ExternalTask[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tasks) m.set(t.taskStateId ?? NO_TASK_STATE, (m.get(t.taskStateId ?? NO_TASK_STATE) ?? 0) + 1);
  return m;
}
