/*
 * workSession.ts — a task whose session an assistant started (FR-01.82). Mirrors
 * the server's `assistantWork` record (only what the UI reads) and the derived
 * `assistantWorkSession` of a task response (`external/assistant-work/session-view.ts`).
 */
export interface WorkSessionFields {
  /** Set on a card the assistant work route started; stays after the session ended. */
  assistantWork?: { assistant: string; startedAt: string; spawnedAt?: string };
  /** Only while that session runs (or is starting) in the server; response only. */
  assistantWorkSession?: "running" | "waiting_for_you";
}

type WorkTask = WorkSessionFields & { state: string; liveSession?: boolean };

/** While true: open the terminal, never Launch or Resume (the server refuses both). */
export const workSessionRunning = (task: WorkTask): boolean => task.state !== "done" && task.assistantWorkSession !== undefined;

export const workSessionWaiting = (task: WorkTask): boolean => task.state !== "done" && task.assistantWorkSession === "waiting_for_you";

/** Done on such a card goes through /close, which ends its terminal; /column would leave it running. */
export const doneEndsTerminal = (task: WorkTask): boolean => task.state !== "done" && task.assistantWork !== undefined;

/** Ask first: the session runs, or a terminal is open that /close would end (a session the operator resumed since). */
export const doneAsksFirst = (task: WorkTask): boolean => doneEndsTerminal(task) && (task.liveSession === true || task.assistantWorkSession !== undefined);
