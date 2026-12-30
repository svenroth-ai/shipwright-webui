/*
 * assistantItemModel — the words and the rules behind one item an assistant
 * waits on (assistant-sessions WU 14D, AS-19). Shared by the Inbox row, the
 * Inbox detail sheet and the assistant page's "Waiting for you", so the three
 * places can never say or allow different things.
 *
 * Which verbs an item takes is Leadwright's rule, read from its CLI contract
 * (`schemas/leadwright-cli-contract.json` v1, origin/main 99da696):
 *   item approve — output_approval (approves the output), assistant_approval
 *                  (confirms the assistant's approval), message (delivers the
 *                  held message), card_proposal (creates the card); any other
 *                  kind is refused.
 *   item decline — output_approval (rejects the output), assistant_approval
 *                  (declines; the output stays proposed), card_proposal
 *                  (closed, no card); declining a message closes it without delivery.
 *   watcher_answer (origin/main d97a9577, unit 12): approve closes the item approved and the watcher's next tick sends
 *                  its kept answer through the WU 11 route, which answers only for a watcher in stage `acts`; decline
 *                  closes it, nothing is ever sent. A notice item (Leadwright could not send; no structured flag, the
 *                  server recognises its wording) is closed the same way: approving it only closes it (WU 12).
 * The buttons are always shown (AS-19: the same three actions everywhere); a
 * verb Leadwright would refuse is disabled and the row says why, rather than
 * letting the click fail.
 */
import { ApiError } from "../../lib/externalApi";
import { cliErrorText } from "../../lib/assistantApi";
import type { AssistantItemView } from "../../lib/itemsApi";

const APPROVE_KINDS = new Set(["output_approval", "assistant_approval", "assistant_rejection", "message", "card_proposal", "watcher_answer", "task_proposal"]);
/** A held message is approved only when its text was read: fail closed on anything that is not a non-empty string (a missing field under a client/server version mismatch must not give a blind Approve). */
export const messageUnreadable = (item: AssistantItemView): boolean => item.kind === "message" && (typeof item.messageText !== "string" || !item.messageText.trim() || typeof item.messageToName !== "string" || !item.messageToName.trim());
/**
 * A watcher answer whose full text the server could not verify against Leadwright's recorded sha256 (WU 5): Approve is
 * held rather than sending a text the operator never saw in full. An older Leadwright (no recorded length) is not held:
 * it only gets the "start of the answer" note.
 */
export const answerUnverified = (item: AssistantItemView): boolean => {
  const w = item.watcher;
  return item.kind === "watcher_answer" && w != null && w.form === "answer" && (w.answerLength != null || w.answerSha256 != null) && w.fullAnswer == null;
};
/** FR-01.82: a proposal to start a work session. Its `messageText` already carries the whole text, so `reason` is not shown again. */
export const isWorkProposal = (item: AssistantItemView): boolean => item.work === "startable" || item.work === "mismatch";
export const showsReason = (item: AssistantItemView): boolean => item.reason !== null && !isWorkProposal(item) && !item.dailyWakeBrake;
export const canApprove = (item: AssistantItemView): boolean => APPROVE_KINDS.has(item.kind) && !messageUnreadable(item) && !answerUnverified(item) && item.work !== "mismatch";
export const canDecline = (item: AssistantItemView): boolean => APPROVE_KINDS.has(item.kind);
export const canDiscuss = (item: AssistantItemView): boolean => item.sessionTaskId !== null;

/**
 * What a watcher_answer item is (WU 12), from the server's view of it:
 *   gone    the question was answered in the terminal (or the session is done): nothing to send, no buttons;
 *   notice  Leadwright could not send and says so: Approve only closes the entry, the operator answers in the terminal;
 *   stuck   a proposal whose watcher is not in stage `acts` (or whose record is gone): the WU 11 route answers only for
 *           an acting watcher, so Approve never sends it; Leadwright then opens a notice and the operator answers in
 *           the terminal;
 *   sends   a proposal of an acting watcher: Approve lets it send on its next turn;
 *   null    not a watcher item (or an older server that sent no `watcher` field).
 */
export type WatcherSituation = "gone" | "notice" | "stuck" | "sends";
export function watcherSituation(item: AssistantItemView): WatcherSituation | null {
  const w = item.watcher;
  if (item.kind !== "watcher_answer" || w === null || w === undefined) return null;
  if (w.question === "gone") return "gone";
  if (w.form === "notice") return "notice";
  return w.stage === "acts" || w.stage === "proposes" ? "sends" : "stuck";
}
/** The buttons of an item whose question is gone are not shown at all (AC 2). */
export const hasActions = (item: AssistantItemView): boolean => watcherSituation(item) !== "gone" && !decidedInSession(item);

/** The operator already said Go in the session: the item waits for its execution and only shows what he said (WU 5). */
export const decidedInSession = (item: AssistantItemView): boolean => typeof item.decidedBy === "string" && item.decidedBy.startsWith("operator-turn:");

/**
 * What Approve executes, as the button reads (WU 5): the Inbox says it, so the operator never approves blind.
 * "Approve" stays for a kind with no named effect (a loop brake, a notice that only closes).
 */
export function isOutputRecommendation(item: AssistantItemView): boolean {
  return item.kind === "assistant_approval" || item.kind === "assistant_rejection";
}

export const declineLabel = (item: AssistantItemView): string => isOutputRecommendation(item) ? "Dismiss recommendation" : "Decline";

export function approveLabel(item: AssistantItemView): string {
  switch (item.kind) {
    case "assistant_rejection":
      return "Reject output";
    case "task_proposal":
      return isWorkProposal(item) ? "Start session" : "Create task";
    case "message":
      return "Send message";
    case "output_approval":
    case "assistant_approval":
      return "Approve output";
    case "watcher_answer":
      return watcherSituation(item) === "sends" ? "Send answer" : "Approve";
    default:
      return "Approve";
  }
}

/** Why a verb is off for this item, in one sentence; null when every verb is on. */
export function unavailableNote(item: AssistantItemView, showDiscuss = true): string | null {
  if (item.dailyWakeBrake) return "Eligible work resumes after midnight on the host. Dismissing this notice keeps the daily limit in place.";
  const parts: string[] = [];
  const watcher = watcherNote(item);
  if (watcher !== null) parts.push(watcher);
  if (answerUnverified(item)) parts.push("the full text of this answer could not be checked against the hash Leadwright recorded, so Approve is held rather than sending an answer you have not seen in full; it is read again on the next refresh");
  if (messageUnreadable(item)) parts.push("the message or recipient could not be read. Check again after refreshing");
  if (item.work === "mismatch") parts.push("the command of this proposal could not be checked against what would start, so Approve is held");
  if (!APPROVE_KINDS.has(item.kind)) parts.push("Leadwright takes no Approve or Decline for this kind of item yet");
  if (showDiscuss && !canDiscuss(item)) parts.push("it did not come from a session, so Discuss has none to open");
  if (parts.length === 0) return null;
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Said next to the buttons of a watcher item that Approve cannot send (WU 12): what Approve does, and where the answer goes. */
export function watcherNote(item: AssistantItemView): string | null {
  switch (watcherSituation(item)) {
    case "stuck":
      return `approving sends this answer only if this assistant is the session's current watcher, active and in stage Proposes or Acts, when it next runs${item.watcher?.stage ? ` (it is in ${item.watcher.stage} now)` : " (it is not that watcher now)"}; otherwise a notice follows. Answer in the terminal (Discuss opens the session), or Decline to close this entry without sending`;
    case "notice":
      return "this is a notice, not an answer waiting to be sent: Approve only closes it. Answer in the terminal (Discuss opens the session)";
    default:
      return null;
  }
}

/** The pill on the row and in the sheet (the purple "an assistant produced this" pill). */
export function itemChip(item: AssistantItemView): string {
  if (item.dailyWakeBrake) return "daily limit reached";
  if (decidedInSession(item)) return "approved in the session";
  switch (watcherSituation(item)) {
    case "gone":
      return "already answered";
    case "notice":
      return "not sent";
    case "stuck":
    case "sends":
      return "watcher proposes";
    case null:
      break;
  }
  switch (item.kind) {
    case "assistant_approval":
      return "recommends approval";
    case "assistant_rejection":
      return "recommends rejection";
    case "message":
      return "assistant message";
    case "task_proposal":
      return isWorkProposal(item) ? "assistant proposes a session" : "assistant proposes a task";
    case "brake":
      return "assistant stopped";
    case "interrupted":
      return "task interrupted";
    default:
      return "assistant proposes";
  }
}

/** The row's title: what the item is about. */
export function itemTitle(item: AssistantItemView): string {
  if (item.dailyWakeBrake) return "Daily automatic-start limit reached";
  const answer = item.watcher?.proposedAnswer;
  switch (watcherSituation(item)) {
    case "gone":
      return "Already answered in the terminal, nothing sent";
    case "notice":
      return "A watched session is waiting: answer it in the terminal";
    case "stuck":
    case "sends":
      return typeof answer === "string" && answer !== "" ? `Proposed: ${answer}` : "Proposed: an answer to a session it watches";
    case null:
      break;
  }
  switch (item.kind) {
    case "output_approval":
    case "assistant_approval":
    case "assistant_rejection":
      return item.outputName ?? "An output";
    case "message":
      return "A message to another assistant";
    case "card_proposal":
      return "A new task card";
    case "task_proposal":
      return isWorkProposal(item) ? "A work session" : "A new task";
    case "watcher_answer":
      return "An answer to a session it watches";
    case "brake":
      return "A loop brake";
    case "interrupted":
      return "An interrupted task";
    default:
      return "Something for you";
  }
}

/**
 * What waits, in plain words; an unknown kind of a newer Leadwright still reads sensibly. `above`: the Inbox shows a
 * watcher's item right under the row of the question it answers (WU 12 rework), so it says "the question above".
 */
export function itemSentence(item: AssistantItemView, { above = false }: { above?: boolean } = {}): string {
  if (item.dailyWakeBrake) return "has reached its daily limit for automatic starts. Pending work is kept.";
  const what = item.outputName ?? "an output";
  if (decidedInSession(item)) return "had a proposal you approved in the session; it is being carried out.";
  switch (watcherSituation(item)) {
    case "gone":
      return "proposed an answer to a session it watches; the question has been answered since, so nothing was sent.";
    case "notice":
      return above ? "could not send its answer to the question above." : "could not send its answer to a session it watches.";
    case "stuck":
      return above ? "proposes an answer to the question above." : "proposes an answer to a session it watches.";
    case "sends":
      return above
        ? "proposes this answer to the question above. Approve lets it send the answer into that session; nothing is typed from here."
        : "proposes this answer to the question of a session it watches. Approve lets it send the answer into that session; nothing is typed from here.";
    case null:
      break;
  }
  switch (item.kind) {
    case "output_approval":
      return `proposes ${what} for your approval.`;
    case "assistant_approval":
      return `recommends approving ${what}. Dismissing this recommendation leaves the output open for your decision.`;
    case "assistant_rejection":
      return `recommends rejecting ${what}. Dismissing this recommendation leaves the output open for your decision.`;
    case "watcher_answer":
      return "proposes an answer to a session it watches.";
    case "message":
      return `wants to send a message to ${item.messageToName ?? "another assistant"}.`;
    case "brake":
      return "hit a loop brake and waits for you.";
    case "interrupted":
      return "had a task interrupted and waits for you to start it again.";
    case "card_proposal":
      return "proposes a task card and waits for your OK.";
    case "task_proposal":
      return isWorkProposal(item)
        ? "proposes a work session and waits for your OK. Approving can start a session; nothing starts before."
        : "proposes a task and waits for your OK. Create task makes it; nothing is created before.";
    default:
      return "waits for you.";
  }
}

/** True when the server said the write may have run (a lost or unreadable reply): re-read before a retry. */
export const outcomeUnknown = (err: unknown): boolean => err instanceof ApiError && err.payload.outcomeUnknown === true;

/** Server errors raised before the CLI ran: definite, nothing was written. */
const REFUSED_BEFORE_CLI = new Set(["operator_secret_unavailable", "leadwright_absent", "leadwright_not_configured"]);

/**
 * True unless the failure is a definite refusal: the server's own lost-reply signal, anything that is not an
 * answer from the server (a dropped connection, an unreadable body) and an unexplained 5xx (a proxy or gateway)
 * may all hide a write that ran. The buttons then wait for a read of the list (WU 14D doubt review).
 */
export function mayHaveRun(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  if (outcomeUnknown(err)) return true;
  return err.status >= 500 && !REFUSED_BEFORE_CLI.has(err.code);
}

/** Plain words for a refused or lost decision. Leadwright's own sentence is shown only for its refusals; the server
 *  passes that sentence through as the CLI wrote it (it drops `current` and `problems`), so it can name a host path of
 *  the operator's own machine, shown to the operator only. */
export function decisionErrorText(err: unknown): string {
  if (outcomeUnknown(err)) return "Leadwright may have done it anyway. Once the list has been read again, an item that is still here can be tried again.";
  if (err instanceof ApiError) {
    if (err.payload.reason === "output-review-required") return "This decision needs all required reviews for the current version. Check Work & reviews on the assistant page.";
    if (err.payload.reason === "output-version-changed") return "The submitted file changed or could not be checked. This version was not approved. Ask the assistant to submit the current file again.";
    const said = typeof err.payload.message === "string" && err.payload.message !== "" ? err.payload.message : null;
    switch (err.code) {
      case "conflict":
        return "The item changed since you saw it, so nothing was executed. The list was read again and shows its current state; read it before you decide.";
      case "decision_in_progress":
        return "Another decision for this item is still running (another tab or device). Wait a moment: the list is read again, and an item that is still here can be decided then.";
      case "not_found":
        return "This item is gone: it was decided already.";
      case "invalid_state":
        return said ?? "This item is no longer open.";
      case "denied":
      case "validation":
        return said ?? `Leadwright refused (${err.code}).`;
      case "busy":
        return "Leadwright is busy; try again in a moment.";
      case "operator_route_refused":
        return "The Command Center refused this from this address: open it from one of its trusted addresses.";
      case "operator_secret_unavailable":
        return "Leadwright's operator secret is not available to the Command Center.";
      case "leadwright_absent":
        return "Leadwright is not set up on this machine.";
      case "body_too_large":
      case "invalid_reason":
        return "The reason is too long or has characters Leadwright does not take.";
      case "reason_required":
        return "Say why you decline.";
    }
  }
  return `Couldn't decide: ${cliErrorText(err)}`;
}
