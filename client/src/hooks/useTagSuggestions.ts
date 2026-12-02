/*
 * useTagSuggestions — existing tags of a project, most-used first.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Read straight from the already-polled task-list cache (the board keeps it
 * warm), so opening a form costs no request. Machine-owned lead tags
 * (`lead:` / `lead-wait:` / `lead-dedup:`) are never suggested.
 */
import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { ExternalTask } from "../lib/externalApi";
import { LEAD_TAG_PREFIXES } from "../lib/leadTags";

export function collectTagSuggestions(tasks: readonly ExternalTask[], projectId?: string): string[] {
  const count = new Map<string, number>();
  const seen = new Set<string>();
  for (const t of tasks) {
    if (projectId && t.projectId !== projectId) continue;
    if (seen.has(t.taskId)) continue; // the same task sits in several cached lists
    seen.add(t.taskId);
    for (const tag of t.tags ?? []) {
      if (LEAD_TAG_PREFIXES.some((p) => tag.startsWith(p))) continue;
      count.set(tag, (count.get(tag) ?? 0) + 1);
    }
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
}

export function useTagSuggestions(projectId: string | undefined, enabled = true): string[] {
  const qc = useQueryClient();
  return useMemo(() => {
    if (!enabled) return [];
    const lists = qc.getQueriesData<ExternalTask[]>({ queryKey: ["external-tasks"] });
    return collectTagSuggestions(lists.flatMap(([, data]) => data ?? []), projectId);
  }, [qc, projectId, enabled]);
}
