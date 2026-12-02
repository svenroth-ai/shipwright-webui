/*
 * assistant-task.ts — is a task an assistant's task? (assistant-sessions WU
 * 4A1). Decides who owns the task's terminal: an assistant's task is started
 * only by its start route (`start-route.ts`), never by the browser's ordinary
 * launch or by a shell the WebUI creates on demand (spike WU S, PR #642).
 *
 * Presence gating (binding): with no `<leadsRoot>/leadwright.json` Leadwright
 * is not set up and no task is an assistant's. Broken is not absent: when the
 * file cannot be used, a task that carries a claim or a Leadwright task kind
 * is treated as "cannot tell" and gets no shell, so a broken state file never
 * hands an assistant's task to a plain shell.
 */
import { readLeadwrightState, type LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { sessionAssistant } from "./session-run.js";

export type AssistantTaskVerdict =
  | { kind: "not_assistant" }
  /** Claimed by an assistant in leadwright.json, or a Leadwright task kind awaiting its claim. */
  | { kind: "assistant"; assistant: string | null }
  | { kind: "unknown"; reason: string };

export type ReadStateFn = (leadsRoot: string) => LeadwrightStateResult;

type TaskFields = Pick<ExternalTask, "claimedBy" | "leadTaskKind" | "assistantSession">;

export function classifyAssistantTask(task: TaskFields, leadsRoot: string, read: ReadStateFn = readLeadwrightState): AssistantTaskVerdict {
  // WU 4A2: a row with an assistant's session record stays the assistant's after its claim is released.
  const marked = task.claimedBy !== undefined || task.leadTaskKind !== undefined || task.assistantSession !== undefined;
  if (!marked) return { kind: "not_assistant" };
  const state = read(leadsRoot);
  if (!state.ok) {
    if (state.reason === "absent") return { kind: "not_assistant" };
    return { kind: "unknown", reason: `Leadwright's state file cannot be used (${state.reason})` };
  }
  const id = task.claimedBy;
  const assistants = state.state.assistants ?? {};
  if (id !== undefined && Object.hasOwn(assistants, id)) return { kind: "assistant", assistant: id };
  if (task.leadTaskKind !== undefined) return { kind: "assistant", assistant: null };
  if (task.assistantSession !== undefined) return { kind: "assistant", assistant: sessionAssistant(task.assistantSession) };
  return { kind: "not_assistant" };
}

/** The pty create gate's answer for a task (see terminal/pty-create-gate.ts). */
export function shellRefusalFor(verdict: AssistantTaskVerdict): string | null {
  if (verdict.kind === "assistant") return "this is an assistant's task: it starts only through its start route";
  if (verdict.kind === "unknown") return `${verdict.reason}; an assistant's task gets no plain shell`;
  return null;
}
