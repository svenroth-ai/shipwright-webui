import type { ExternalTask, SdkSessionsStore } from "./sdk-sessions-store.js";

export type NudgeBudget = NonNullable<ExternalTask["codexNudgeBudget"]>;

type NudgeStore = Pick<SdkSessionsStore, "get" | "persist">;

/** Compare against the disk-merged row, not the snapshot held by a watcher tick. */
export async function replaceNudgeBudget(
  store: NudgeStore,
  taskId: string,
  expected: NudgeBudget | undefined,
  replacement: NudgeBudget | undefined,
): Promise<boolean> {
  let changed = false;
  try {
    await store.persist((sessions) => {
      const task = sessions.get(taskId);
      const actual = task?.codexNudgeBudget;
      if (!task || (replacement && replacement.sent > (expected?.sent ?? 0) && task.state !== "active") ||
          actual?.sent !== expected?.sent || actual?.lastSentAt !== expected?.lastSentAt) return;
      task.codexNudgeBudget = replacement;
      changed = true;
    });
  } catch (err) {
    // Restore the local view on failed persistence, but never clobber a concurrent reset.
    const task = store.get(taskId);
    if (changed && task?.state === "active" && task.codexNudgeBudget === replacement) task.codexNudgeBudget = expected;
    throw err;
  }
  return changed;
}

export function resetNudgeOnInput(store: NudgeStore, taskId: string): void {
  const budget = store.get(taskId)?.codexNudgeBudget;
  if (budget) void replaceNudgeBudget(store, taskId, budget, undefined).catch(() => {
    // The watcher can retry from the live operator input timestamp.
    console.warn("Could not clear the Codex reminder budget after operator input");
  });
}
