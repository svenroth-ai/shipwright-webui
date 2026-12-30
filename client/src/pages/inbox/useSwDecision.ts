/*
 * The decision of a Shipwright 2.0 Inbox entry (approve a confirmation, answer a
 * stop), through the same hold as every other Inbox decision
 * (`lib/heldDecision.ts`). The row, its three-dot menu, its swipe and the
 * details all decide here.
 */
import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { dropFromList, useHeldDecision } from "../../lib/heldDecision";
import type { InboxItem } from "../../lib/externalApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { sendSwAnswer, swErrorMayHaveRun, type SwAnswer, type SwInboxAction } from "../../lib/swInboxApi";

/** What the person saw: the fingerprint of the shown confirmation, else its digest; of a stop, its question. */
export function swRevision(action: SwInboxAction | SwAnswer | undefined): string {
  if (!action) return "";
  return action.type === "confirm" ? (action.fingerprint ?? action.digest) : action.question;
}

export function useSwDecision(item: SwQuestionInboxItem, onSent?: () => void) {
  const decide = useHeldDecision<SwAnswer, string>({
    entryKey: item.taskId,
    mutationKey: ["sw-answer", item.taskId],
    listKey: INBOX_QUERY_KEY,
    rev: swRevision(item.action),
    revOf: swRevision,
    send: (answer) => sendSwAnswer(item.projectId, item.refId, answer),
    mayHaveRun: swErrorMayHaveRun,
    onDecided: (qc) => {
      onSent?.();
      dropFromList<InboxItem[]>(qc, INBOX_QUERY_KEY, (old) => old.filter((i) => i.taskId !== item.taskId));
    },
  });
  // A refusal of `sw` stays readable after the re-read brings the changed question: it says why nothing happened.
  const failure = decide.lastFailure;
  const recordedOnly = failure !== null && "recorded" in failure.error && failure.error.recorded === true;
  const prefix = recordedOnly ? "" : item.action?.type === "confirm" ? "Couldn't approve — " : "Couldn't send your answer — ";
  return {
    pending: decide.pending,
    held: decide.held && !decide.pending,
    blocked: decide.pending || decide.held,
    errorText: failure === null ? null : prefix + failure.error.message,
    /** The decision is recorded and only resuming failed: the answer to this question must not be sent again. */
    recorded: recordedOnly && item.action?.type === "answer" && failure.sent.type === "answer" && failure.sent.question === item.action.question,
    send: (answer: SwAnswer) => decide.mutate(answer),
    recheck: decide.recheck,
  };
}
