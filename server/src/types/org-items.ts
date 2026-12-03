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
 *   GET  /api/org/assistant-items                  -> AssistantItemsView (B1's reader; a held message's text through `message list`, a watcher item's question from its transcript)
 *   GET  /api/org/leads/:leadId/messages           -> AssistantMessagesView (`leadwright message list --assistant`, WU 7)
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
  /**
   * The text of a held message (kind message), so Approve is never blind (WU 7): from `leadwright message list`, up to
   * 4000 characters. Null for every other kind, and for a message that could not be read: the client then holds Approve.
   * (A card_proposal needs no field: its title is already `reason`, "proposed card: <title>".)
   */
  messageText: string | null;
  /** The display name of the held message's recipient; null with `messageText`. */
  messageToName: string | null;
  /** Only for kind watcher_answer (WU 12): what the row says about the watcher's answer and its question; null for every other kind. */
  watcher: WatcherAnswerView | null;
}

/** What a watcher_answer item says beyond the common fields (WU 12, AS-6). Read from the item's reason and the watched session. */
export interface WatcherAnswerView {
  /** The stage of the watcher at read time; only a watcher in acts can send through the answer route. Null when the record is gone. */
  stage: "watches" | "proposes" | "acts" | null;
  /** answer: a proposed answer Approve may send (when the watcher acts); notice: Leadwright could not send it, Approve only closes the entry. */
  form: "answer" | "notice";
  /** The proposed answer (the preview in the reason, up to 700 characters); null for a notice and when the reason has none. */
  proposedAnswer: string | null;
  /** Leadwright's own words for the item without the proposed answer (up to 700 characters): why it waits, or for a notice what it says; null when empty. */
  why: string | null;
  /** open: the question is still the session's last turn; gone: answered in the terminal (or the session is done or removed); unknown: could not be read. */
  question: "open" | "gone" | "unknown";
  /** The pending menu question's text; null when it is no menu question or is not open. */
  questionText: string | null;
  /** The watched session's title; null when the session is gone. */
  sessionTitle: string | null;
}

export interface AssistantItemsView {
  items: AssistantItemView[];
}

/** One message between two assistants (AS-17), as the assistant page lists it under "Doing now". */
export interface AssistantMessageView {
  id: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  /** The name of the output it is about; null when it is about none (or the output is not readable). */
  about: string | null;
  text: string;
  at: string;
  /** Its number within the pair and topic (Leadwright's round brake counts three). */
  round: number;
  /** proposed: held for your OK; sent: delivered, not yet read; read; answered; refused. */
  state: "proposed" | "sent" | "read" | "answered" | "refused";
}

/** The newest messages of one assistant (sent or received), with how many there are in all. */
export interface AssistantMessagesView {
  messages: AssistantMessageView[];
  total: number;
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
