/*
 * stepKind - what kind of step a tool item is (FR-01.86). One place for the list, the running strip and the
 * detail. An agent is one when the CLI reports a task of that type, or (earlier conversation, no task) when the
 * agent tool was given a prompt.
 */
import type { ChatItem } from "../../types/chatWire";

export type ToolItem = Extract<ChatItem, { kind: "tool" }>;
export type StepState = "running" | "done" | "failed" | "stopped";

export function isAgentStep(item: ToolItem): boolean {
  if (item.task) return item.task.type === "agent";
  return (item.name === "Agent" || item.name === "Task") && typeof item.input.prompt === "string";
}

/** The agent's own status decides, not the tool item's: a turn's end can leave the item `error` while the agent later completes (X-3). */
export function stepState(item: ToolItem): StepState {
  const task = isAgentStep(item) ? item.task : undefined;
  if (task) return task.status === "completed" ? "done" : task.status;
  return item.status === "error" ? "failed" : item.status;
}
