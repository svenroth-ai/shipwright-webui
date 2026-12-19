/*
 * launch-mark.ts — what "this task was launched" writes into the task row
 * (FR-01.86, E-3). The plain launch route (legacy-fallback-branch.ts) and the
 * chat engine's first start use this ONE definition, so a task that was started
 * in a chat resumes (not re-creates) its session when a terminal Launch follows.
 */
import type { ExternalTask, ExternalTaskState, SdkSessionsStore } from "../../core/sdk-sessions-store.js";

export function launchMarkPatch(now: Date = new Date()): Partial<ExternalTask> {
  return { state: "awaiting_external_start" as ExternalTaskState, launchedAt: now.toISOString() };
}

/** Marks a draft task launched and persists it; any other state is left alone. Persist failures reject. */
export async function markTaskLaunched(store: Pick<SdkSessionsStore, "get" | "patch" | "persist">, taskId: string): Promise<void> {
  const task = store.get(taskId);
  if (!task || task.state !== "draft") return;
  store.patch(taskId, launchMarkPatch());
  await store.persist();
}
