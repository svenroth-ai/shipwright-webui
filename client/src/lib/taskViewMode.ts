/*
 * taskViewMode — which surface the centre pane of a task shows (FR-01.86, AC-1, E-9..E-11).
 * Pure: the setting and the task in, an answer out. The page decides once per mount and task
 * (hooks/useTaskView.ts); nothing here reads the network.
 */
import type { ExternalTask } from "./externalApi";

export type TaskView = "pending" | "terminal" | "chat";

type EligibilityFields = Pick<ExternalTask, "runtime" | "claimedBy" | "leadTaskKind" | "assistantSession">;

/** Tasks the chat engine refuses by design keep the terminal even when the setting says chat (E-11). */
export function taskCanRunAsChat(task: EligibilityFields): boolean {
  if (task.runtime === "codex") return false;
  return task.claimedBy === undefined && task.leadTaskKind === undefined && task.assistantSession === undefined;
}

/** Only a loaded `taskView === "chat"` on an eligible task is chat; everything else is the terminal. */
export function taskUsesChat(taskView: string | undefined, task: EligibilityFields): boolean {
  return taskView === "chat" && taskCanRunAsChat(task);
}
