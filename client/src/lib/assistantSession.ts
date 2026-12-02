/*
 * The record of an assistant task's Claude Code session (assistant-sessions
 * WU 4A2). Mirrors `server/src/core/task-assistant-session.ts`; written only
 * by the server's start route, read here to show an interrupted session on
 * the board. Untrusted text: render as text only.
 */
export interface AssistantSessionInfo {
  runId: string;
  assistant: string;
  mode: "start" | "resume";
  startedAt: string;
  owner: { pid: number; instance: string };
  interruptedAt?: string;
  interruptReason?: "process_exited" | "owner_gone" | "owner_unknown";
}

/** The session's process is gone before the task was done (a done task is never "interrupted"). */
export function isSessionInterrupted(task: { state: string; assistantSession?: AssistantSessionInfo }): boolean {
  return task.state !== "done" && typeof task.assistantSession?.interruptedAt === "string";
}
