/*
 * types/org-items.ts — canonical shapes of the operator's approval routes and
 * the Inbox's list of Leadwright items (assistant-sessions WU 6, AS-15, AS-19).
 * Verbatim client mirror of AssistantItemView, AssistantItemsView and TrustView:
 * `client/src/lib/itemsApi.ts` (CLAUDE.md DO-NOT #7), guarded by
 * `org-items-schema-sync.test.ts`; ItemDecisionView is mirrored too (WU 14D's
 * Approve / Decline buttons). OutputConfirmView has no client caller: the
 * Inbox confirms an assistant's approval through `item approve` on its
 * assistant_approval item, never through the confirm route (WU 14D).
 *
 *   GET  /api/org/assistant-items                  -> AssistantItemsView (B1's reader, no CLI)
 *   POST /api/org/items/:itemId/approve|decline    -> ItemDecisionView (`leadwright item approve|decline`, operator)
 *   POST /api/org/outputs/:outputId/confirm        -> OutputConfirmView (`leadwright output confirm`, operator)
 *   POST /api/org/leads/:leadId/trust              -> TrustView (`leadwright state trust set|clear`, operator)
 */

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
  /**
   * The name of the output an output_approval or assistant_approval item is about, when the state file names it.
   * The output's own reference (`Output.ref`, which may be a host path) is deliberately not here (WU 14D): Approve on
   * the item decides the output (`item approve` also confirms an assistant_approval), so the Inbox never needs it.
   */
  outputName: string | null;
  /** The session the item came from (Discuss opens it); null when it came from a beat. */
  sessionTaskId: string | null;
}

export interface AssistantItemsView {
  items: AssistantItemView[];
}

/** What `leadwright item approve|decline` did, projected to the fields the page shows. */
export interface ItemDecisionView {
  id: string;
  kind: string;
  /** The item's state after the decision. */
  state: "approved" | "declined";
  /** Leadwright's outcome of the output decision (approved, rejected, ...); null for a kind that has none. */
  result: string | null;
  /** The output's status after an output decision; null for a kind that has no output. */
  outputStatus: string | null;
}

/** What `leadwright output confirm` did. */
export interface OutputConfirmView {
  id: string;
  result: string;
  outputStatus: string | null;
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
