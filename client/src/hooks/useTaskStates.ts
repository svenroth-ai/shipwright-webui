/*
 * useTaskStates — the global, user-maintained Task-state list (Settings).
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * GET/PUT /api/task-states. The list changes only when the user edits it in
 * Settings, so it is cached for a minute and refreshed on save; no polling.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { TaskStateDef } from "../lib/taskStates";

const KEY = ["task-states"] as const;

async function fetchTaskStates(): Promise<TaskStateDef[]> {
  const res = await fetch("/api/task-states");
  if (!res.ok) throw new Error(`task states failed: ${res.status}`);
  return ((await res.json()) as { data: TaskStateDef[] }).data;
}

/** Send only the CUSTOM entries; the server owns the locked builtins. */
async function putTaskStates(custom: Pick<TaskStateDef, "id" | "label" | "color">[]): Promise<TaskStateDef[]> {
  const res = await fetch("/api/task-states", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ states: custom }),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: TaskStateDef[]; detail?: string };
  if (!res.ok || !body.data) throw new Error(body.detail ?? `saving task states failed: ${res.status}`);
  return body.data;
}

export function useTaskStates() {
  return useQuery<TaskStateDef[]>({
    queryKey: KEY,
    queryFn: fetchTaskStates,
    staleTime: 60_000,
  });
}

export function useSaveTaskStates() {
  const qc = useQueryClient();
  return useMutation<TaskStateDef[], Error, Pick<TaskStateDef, "id" | "label" | "color">[]>({
    mutationFn: putTaskStates,
    onSuccess: (list) => qc.setQueryData(KEY, list),
  });
}
