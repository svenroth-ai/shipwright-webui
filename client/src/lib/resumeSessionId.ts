import type { ExternalTask } from "./externalApi";

/**
 * The id a task's client resumes its conversation with. A native Codex conversation is its thread (`codex resume`),
 * not the task's own session id: null until Codex has given one.
 */
export function resumeSessionId(task: ExternalTask | undefined, sessionUuid: string): string | null {
  const codex = task?.runtime === "codex" && task.codexIntegrationMode !== "codextender";
  return codex ? (task.threadId ?? null) : sessionUuid;
}
