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

/** The states a running conversation takes a task out of; `done` and a plain draft stay. */
const NOT_RUNNING: ReadonlySet<ExternalTaskState> = new Set<ExternalTaskState>(["awaiting_external_start", "idle", "jsonl_missing", "launch_failed"]);

/** What a turn that is over takes a task out of. */
const RESTING_FROM: ReadonlySet<ExternalTaskState> = new Set<ExternalTaskState>(["awaiting_external_start", "active"]);

/**
 * A Codex chat has no Claude transcript the watcher could see, so its turns say whether the task runs (FR-01.86):
 * without this it stays "Awaiting launch" for good. It also pins the task to native Codex, as a Launch would.
 * `done` and a plain draft stay. Persist failures reject.
 */
export async function markTaskTurn(store: Pick<SdkSessionsStore, "get" | "patch" | "persist">, taskId: string, running: boolean): Promise<void> {
  const task = store.get(taskId);
  if (!task) return;
  const moves = (running ? NOT_RUNNING : RESTING_FROM).has(task.state);
  const stamp = task.runtime === "codex" && task.codexIntegrationMode === undefined && task.state !== "draft";
  if (!moves && !stamp) return;
  store.patch(taskId, { ...(moves ? { state: running ? "active" : "idle" } : {}), ...(stamp ? { codexIntegrationMode: "light" as const } : {}) });
  await store.persist();
}

/** Marks a draft task launched and persists it; any other state is left alone. Persist failures reject. */
export async function markTaskLaunched(store: Pick<SdkSessionsStore, "get" | "patch" | "persist">, taskId: string): Promise<void> {
  const task = store.get(taskId);
  if (!task || task.state !== "draft") return;
  store.patch(taskId, launchMarkPatch());
  await store.persist();
}
