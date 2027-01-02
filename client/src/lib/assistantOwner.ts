/*
 * Whose session is this? (AS-3, campaign assistant-sessions unit 1.)
 *
 * The board shows ONE answer per task: the assistant (a Leadwright "lead" in
 * code; the UI word is "assistant") the task belongs to, or nobody — in which
 * case it is the operator's own task. Read-only over fields the task already
 * carries; nothing here adds or writes data.
 *
 * Precedence, first non-blank wins:
 *   1. `claimedBy`     — the assistant holding the task right now. It runs the
 *                        session, so it is the honest "whose" answer.
 *   2. `lead:<id>` tag — the assistant that created the task.
 *
 * There is no separate "creator" field on ExternalTask: the `lead:` origin tag
 * IS the creator record (lib/leadTags.ts). `leadHandoff.leadId` is NOT a
 * source: nothing writes it today (Leadwright only declares the type), so its
 * lifecycle across release and reopen is undefined; attributing on it would
 * be a promise built on a field with no producer. Consequence, recorded in the
 * iterate spec: an operator-created task an assistant claimed loses its pill
 * once the claim is released (as the old claim chip did). Every value here is
 * untrusted text a daemon wrote — render it as text only.
 */
import type { ExternalTask } from "./externalApi";
import { leadOriginId } from "./leadTags";

export type AssistantOwnerSource = "claim" | "assignment" | "origin";

export interface AssistantOwner {
  /** The assistant's id (org-chart key). */
  id: string;
  source: AssistantOwnerSource;
  /** Set only when `source === "claim"` and the record carries a claim time. */
  claimedAt: string | null;
  /** The `lead:` origin id when it differs from `id`, else null. */
  createdBy: string | null;
}

type OwnerFields = Pick<ExternalTask, "claimedBy" | "claimedAt" | "tags"> & Partial<Pick<ExternalTask,"domain"|"assistantAssignmentId"|"state"|"runtime">>;

function nonBlank(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function assistantOwner(task: OwnerFields): AssistantOwner | null {
  const claimer = nonBlank(task.claimedBy);
  const origin = nonBlank(leadOriginId(task.tags));

  const assigned=task.state==="draft"&&task.runtime!=="codex"&&typeof task.assistantAssignmentId==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(task.assistantAssignmentId)?nonBlank(task.domain):null;
  const id = claimer ?? assigned ?? origin;
  if (id === null) return null;
  const source: AssistantOwnerSource = claimer ? "claim" : assigned?"assignment":"origin";
  return {
    id,
    source,
    claimedAt: source === "claim" ? nonBlank(task.claimedAt) : null,
    createdBy: origin !== null && origin !== id ? origin : null,
  };
}

/**
 * The assistant's display name from the org chart, falling back to its id.
 * Own-property lookup only: the id is untrusted text, and a plain index would
 * resolve `constructor` / `__proto__` to Object.prototype members.
 */
export function assistantDisplayName(
  id: string,
  leads: Record<string, { name?: unknown }> | null | undefined,
): string {
  if (!leads || !Object.hasOwn(leads, id)) return id;
  return nonBlank(leads[id]?.name) ?? id;
}
