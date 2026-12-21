/*
 * chat-reducer-task.ts — links the CLI's `task_*` lines to the tool item that started the task (FR-01.86, E-3, R-10).
 *
 * `task_started` carries the `tool_use_id`; `task_updated` carries only the task id, so the link is remembered.
 * The map outlives the turn (a background task outlives its turn): the session clears it at its end, and it holds
 * at most LINKS entries, oldest dropped first. A line for an unknown tool item changes nothing.
 */
import type { CliEvent } from "./chat-protocol.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatTask } from "./chat-types.js";

const LINKS = 64;

export class TaskLinker {
  private readonly links = new Map<string, string>();

  clear(): void {
    this.links.clear();
  }

  apply(s: ChatSession, ev: Extract<CliEvent, { kind: "task" }>): void {
    const toolId = ev.toolUseId ?? this.links.get(ev.taskId) ?? null;
    const tool = toolId === null ? undefined : s.getItem(toolId);
    if (toolId === null || tool === undefined || tool.kind !== "tool") return;
    this.links.delete(ev.taskId); // re-inserted last: the oldest link is the first one dropped
    this.links.set(ev.taskId, toolId);
    if (this.links.size > LINKS) this.links.delete(this.links.keys().next().value as string);
    const prev = tool.task?.taskId === ev.taskId ? tool.task : undefined;
    const next: ChatTask = { taskId: ev.taskId, type: "other", description: "", status: "running", ...prev, ...ev.patch };
    // A tool item left `running` by its turn's end (a task outlives its turn) is settled by the task's own final status (X-3).
    const settle = tool.status === "running" && next.status !== "running" ? { status: next.status === "failed" ? ("error" as const) : ("done" as const) } : {};
    if (JSON.stringify(next) !== JSON.stringify(prev) || "status" in settle) s.patch(toolId, { task: next, ...settle });
  }
}
