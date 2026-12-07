/*
 * session-view.ts — what the UI is told about a work session (FR-01.82). Derived
 * on every read from the terminal in this server, never stored.
 *
 * `workClaudeRuns` is also the launch refusal's test (wiring.ts), so the UI and
 * the server agree on whether a launch would type into a running session. A start
 * that is under way (no `spawnedAt` yet) reads as running too: the launch route
 * refuses it. "Waiting for you" is the start route's own prompt detection.
 */
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { AggregatedEntry } from "../inbox/_types.js";
import { screenWaitsForYou } from "../assistant-start/session-run.js";
import { FOREIGN_START_MS } from "./limits.js";

export type WorkSessionState = "running" | "waiting_for_you";

export interface WorkSessionPty {
  get(taskId: string): unknown;
  peekTerminalText?(taskId: string): string | null;
}

export function workClaudeRuns(taskId: string, pty: Pick<WorkSessionPty, "get">): boolean {
  const live = pty.get(taskId) as { shell?: unknown } | undefined;
  return typeof live?.shell === "string" && isClaudeProgram(live.shell);
}

export function workSessionState(task: ExternalTask, pty: WorkSessionPty, now = Date.now()): WorkSessionState | undefined {
  const work = task.assistantWork;
  if (work === undefined || task.state === "done") return undefined;
  if (!workClaudeRuns(task.taskId, pty)) {
    const starting = work.spawnedAt === undefined && task.state === "awaiting_external_start" && now - Date.parse(work.startedAt) < FOREIGN_START_MS;
    return starting ? "running" : undefined;
  }
  try {
    return screenWaitsForYou(pty.peekTerminalText?.(task.taskId) ?? null) ? "waiting_for_you" : "running";
  } catch {
    return "running"; // a mirror read never breaks a task response
  }
}

/** Inbox rows of work sessions that sit on a prompt; the inbox route drops one whose task it already lists. */
export function workWaitingNotices(tasks: ExternalTask[], pty: WorkSessionPty): AggregatedEntry[] {
  return tasks.flatMap((task): AggregatedEntry[] => {
    const work = task.assistantWork;
    if (work === undefined || workSessionState(task, pty) !== "waiting_for_you") return [];
    return [{ kind: "assistant_session", noticeKind: "waiting", resumable: false, assistant: work.assistant, at: work.spawnedAt ?? work.startedAt, taskId: task.taskId, sessionUuid: task.sessionUuid, taskTitle: task.title }];
  });
}
