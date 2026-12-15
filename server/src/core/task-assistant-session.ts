/*
 * task-assistant-session.ts — the record of an assistant task's Claude Code
 * session on the task row (assistant-sessions WU 4A2, brief 4b).
 *
 * Written only by the WebUI's start route (assistant-start/), under the task
 * list's lock, BEFORE the session's process is created: the row is the one
 * place every WebUI server sharing the task list sees, so a second server (or
 * this one after a restart) refuses a second start instead of running a
 * second `claude --session-id` for the same task.
 *
 *   - `runId`: identity of one start; a later write (interrupted, rollback)
 *     only touches the record when the run is still the same one.
 *   - `assistant`: the assistant whose session it is; a later claim by another
 *     assistant never resumes it (its transcript is that assistant's).
 *   - `owner`: the WebUI server process that runs the session; liveness asks
 *     whether that process is still alive (`pid`) and whether it is this one
 *     (`instance`, random per server process).
 *   - `interruptedAt` / `interruptReason`: the session's process is gone
 *     before the task was done. The WebUI never starts it again by itself;
 *     a new start (by the daemon or the operator) resumes it.
 *
 * Lives in its own module so the grandfathered sdk-sessions-store stays
 * within its bloat ceiling (same pattern as task-lead-kind.ts). Malformed
 * values drop the whole record (the store's soft-drop rule).
 */

export type AssistantSessionMode = "start" | "resume";
export type InitialPromptState = "pending" | "dispatching" | "dispatched";

export type AssistantInterruptReason =
  /** The session's process exited in this server (closed, reaped, crashed, or Claude Code quit). */
  | "process_exited"
  /** The server that ran it is gone (a WebUI restart kills its terminals). */
  | "owner_gone"
  /** Started before this record existed (WU 4A1): no owner is known and no terminal runs here. */
  | "owner_unknown";

const INTERRUPT_REASONS: readonly AssistantInterruptReason[] = ["process_exited", "owner_gone", "owner_unknown"];

export interface AssistantSessionRecord {
  runId: string;
  assistant: string;
  mode: AssistantSessionMode;
  startedAt: string;
  owner: { pid: number; instance: string };
  /** Pending means no input was attempted; dispatching records an outcome that can be ambiguous. */
  initialPrompt?: InitialPromptState;
  interruptedAt?: string;
  interruptReason?: AssistantInterruptReason;
}

export interface TaskAssistantSessionFields {
  assistantSession?: AssistantSessionRecord;
}

const isNonEmpty = (v: unknown): v is string => typeof v === "string" && v !== "";

/** Read the field from a persisted record; a malformed record is absent. */
export function readTaskAssistantSession(src: Record<string, unknown>): TaskAssistantSessionFields {
  const r = src.assistantSession;
  if (typeof r !== "object" || r === null || Array.isArray(r)) return {};
  const v = r as Record<string, unknown>;
  const owner = v.owner as Record<string, unknown> | null | undefined;
  if (!isNonEmpty(v.runId) || !isNonEmpty(v.assistant) || (v.mode !== "start" && v.mode !== "resume") || !isNonEmpty(v.startedAt)) return {};
  if (typeof owner !== "object" || owner === null || !Number.isInteger(owner.pid) || !isNonEmpty(owner.instance)) return {};
  const record: AssistantSessionRecord = { runId: v.runId, assistant: v.assistant, mode: v.mode, startedAt: v.startedAt, owner: { pid: owner.pid as number, instance: owner.instance } };
  if (v.initialPrompt === "pending" || v.initialPrompt === "dispatching" || v.initialPrompt === "dispatched") record.initialPrompt = v.initialPrompt;
  if (isNonEmpty(v.interruptedAt)) {
    record.interruptedAt = v.interruptedAt;
    if (INTERRUPT_REASONS.includes(v.interruptReason as AssistantInterruptReason)) record.interruptReason = v.interruptReason as AssistantInterruptReason;
  }
  return { assistantSession: record };
}
