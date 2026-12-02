/*
 * itemsApi.ts — what waits for the operator in Leadwright's state file, and
 * the operator's trust switch (assistant-sessions WU 6; AS-15, AS-19,
 * decision 8) over `/api/org/assistant-items` and
 * `/api/org/leads/:id/trust`.
 *
 * Every type below is a VERBATIM mirror of `server/src/types/org-items.ts`
 * (canonical) — CLAUDE.md DO-NOT #7, guarded by
 * `server/src/types/org-items-schema-sync.test.ts`. The Approve / Decline /
 * Discuss buttons are WU 14D's: the routes they call
 * (`POST /api/org/items/:id/approve|decline`,
 * `POST /api/org/outputs/:id/confirm`) are on the server already.
 */

import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

/** One open item of Leadwright's state file that waits for the operator (never `learning_fold`: the Inbox's fold reminder shows those). */
export interface AssistantItemView {
  itemId: string;
  /** Leadwright's item kind: output_approval, assistant_approval, watcher_answer, message, brake, interrupted, card_proposal. */
  kind: string;
  assistantId: string;
  /** The assistant's name; its id when the record is gone. */
  assistantName: string;
  at: string;
  reason: string | null;
  /** The output an output_approval or assistant_approval item is about, when the state file names it. */
  outputName: string | null;
  outputRef: string | null;
  /** The session the item came from (Discuss opens it); null when it came from a beat. */
  sessionTaskId: string | null;
}

export interface AssistantItemsView {
  items: AssistantItemView[];
}

/** What `leadwright state trust set|clear` did. */
export interface TrustView {
  id: string;
  approver: string;
  trusted: boolean;
  changed: boolean;
  /** Approvals by this approver of this assistant's outputs the operator confirmed unchanged. */
  confirmedUnchanged: number;
  /** Set when trust went on with fewer than 10 confirmed approvals: it is on anyway (decision 8). */
  warning: string | null;
}

export const itemKeys = {
  list: ["org", "assistant-items"] as const,
};

const JSON_POST = { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store" as const };

/** `GET /api/org/assistant-items` — the open items (no CLI call). */
export async function fetchAssistantItems(): Promise<AssistantItemsView> {
  const r = await fetch(`${ORG_API}/assistant-items`, { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as AssistantItemsView;
}

/** `POST /api/org/leads/:id/trust` — `leadwright state trust set|clear`, the operator's switch. */
export async function setApproverTrust(id: string, approver: string, trusted: boolean): Promise<TrustView> {
  const r = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/trust`, { ...JSON_POST, body: JSON.stringify({ approver, trusted }) });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as TrustView;
}
