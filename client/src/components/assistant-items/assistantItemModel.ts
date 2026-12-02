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
 *                  (closed, no card); a message is refused.
 * The buttons are always shown (AS-19: the same three actions everywhere); a
 * verb Leadwright would refuse is disabled and the row says why, rather than
 * letting the click fail.
 */
import { ApiError } from "../../lib/externalApi";
import { cliErrorText } from "../../lib/assistantApi";
import type { AssistantItemView } from "../../lib/itemsApi";

const APPROVE_KINDS = new Set(["output_approval", "assistant_approval", "message", "card_proposal"]);
const DECLINE_KINDS = new Set(["output_approval", "assistant_approval", "card_proposal"]);

/** A held message is approved only when its text was read: an Approve the operator could not read first is held (WU 7). */
export const messageUnreadable = (item: AssistantItemView): boolean => item.kind === "message" && item.messageText === null;
export const canApprove = (item: AssistantItemView): boolean => APPROVE_KINDS.has(item.kind) && !messageUnreadable(item);
export const canDecline = (item: AssistantItemView): boolean => DECLINE_KINDS.has(item.kind);
export const canDiscuss = (item: AssistantItemView): boolean => item.sessionTaskId !== null;

/** Why a verb is off for this item, in one sentence; null when every verb is on. */
export function unavailableNote(item: AssistantItemView): string | null {
  const parts: string[] = [];
  if (messageUnreadable(item)) parts.push("the message text could not be read, so Approve is held rather than approving it blind; it is read again on the next refresh; when several assistants wait, decide the older items first");
  if (!APPROVE_KINDS.has(item.kind)) parts.push("Leadwright takes no Approve or Decline for this kind of item yet");
  else if (!canDecline(item)) parts.push("a held message cannot be declined: it waits until you approve it");
  if (!canDiscuss(item)) parts.push("it did not come from a session, so Discuss has none to open");
  if (parts.length === 0) return null;
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** The pill on the row and in the sheet (the purple "an assistant produced this" pill). */
export function itemChip(item: AssistantItemView): string {
  switch (item.kind) {
    case "assistant_approval":
      return "assistant approved";
    case "message":
      return "assistant message";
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
  switch (item.kind) {
    case "output_approval":
    case "assistant_approval":
      return item.outputName ?? "An output";
    case "message":
      return "A message to another assistant";
    case "card_proposal":
      return "A new task card";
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

/** What waits, in plain words; an unknown kind of a newer Leadwright still reads sensibly. */
export function itemSentence(item: AssistantItemView): string {
  const what = item.outputName ?? "an output";
  switch (item.kind) {
    case "output_approval":
      return `proposes ${what} for your approval.`;
    case "assistant_approval":
      return `${what} was approved by an assistant and waits for your confirm.`;
    case "watcher_answer":
      return "proposes an answer to a session it watches.";
    case "message":
      return `wants to send a message to ${item.messageToName ?? "another assistant"} and waits for your OK.`;
    case "brake":
      return "hit a loop brake and waits for you.";
    case "interrupted":
      return "had a task interrupted and waits for you to start it again.";
    case "card_proposal":
      return "proposes a task card and waits for your OK.";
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
    const said = typeof err.payload.message === "string" && err.payload.message !== "" ? err.payload.message : null;
    switch (err.code) {
      case "conflict":
        return "The item changed since you saw it. The list was read again.";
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
