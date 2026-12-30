/*
 * The decision of a Shipwright 2.0 Inbox entry (approve a confirmation, answer or
 * resume a stop), through the same hold as every other Inbox decision
 * (`lib/heldDecision.ts`). A confirmation is approved in the details, where its
 * proposal is shown; a resume also from the row, its three-dot menu and its swipe.
 */
import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { dropFromList, useHeldDecision } from "../../lib/heldDecision";
import type { InboxItem } from "../../lib/externalApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { showNotice } from "../../lib/undoToast";
import { sendSwAnswer, swErrorMayHaveRun, type SwAnswer, type SwInboxAction } from "../../lib/swInboxApi";

/** What the person saw: the fingerprint of the shown confirmation, else its digest; of a stop, its question. */
export function swRevision(action: SwInboxAction | SwAnswer | undefined): string {
  if (!action) return "";
  return action.type === "confirm" ? (action.fingerprint ?? action.digest) : action.question;
}

/*
 * A successful list read does not prove the write has ended: the Inbox serves the
 * server's status snapshot. The guard against recording twice is on the server
 * (one write per change, a fresh status read before it), not this hold.
 */
export function useSwDecision(item: SwQuestionInboxItem, onSent?: () => void) {
  const decide = useHeldDecision<SwAnswer, string>({
    entryKey: item.taskId,
    mutationKey: ["sw-answer", item.taskId],
    listKey: INBOX_QUERY_KEY,
    rev: swRevision(item.action),
    revOf: swRevision,
    send: (answer) => sendSwAnswer(item.projectId, item.refId, answer),
    mayHaveRun: swErrorMayHaveRun,
    revAfter: (qc) => {
      const listed = qc.getQueryData<InboxItem[]>(INBOX_QUERY_KEY)?.find((i) => i.taskId === item.taskId);
      return listed?.kind === "sw_question" ? swRevision(listed.action) : undefined;
    },
    onDecided: (qc, sent) => {
      onSent?.();
      // The row goes away, but `sw resume` only clears the stop: say that nothing runs by itself.
      if (sent.type === "resume") showNotice("Stop cleared. Work continues only when a run is started.");
      // An answered stop can ask its next question under the same entry: the open details stay.
      if (sent.type === "answer") return;
      dropFromList<InboxItem[]>(qc, INBOX_QUERY_KEY, (old) => old.filter((i) => i.taskId !== item.taskId));
    },
  });
  // A refusal of `sw` stays readable after the re-read brings the changed question: it says why nothing happened.
  const lingering = decide.lingeringFailure;
  const recordedOnly = lingering !== null && "recorded" in lingering.error && lingering.error.recorded === true;
  // "Recorded, resume it" is about the answered question only.
  const sameQuestion = lingering?.sent.type === "answer" && item.action?.type === "answer" && lingering.sent.question === item.action.question;
  const failure = recordedOnly && !sameQuestion ? null : lingering;
  const failed = { confirm: "Couldn't approve — ", answer: "Couldn't send your answer — ", resume: "Couldn't resume — " }[failure?.sent.type ?? "answer"];
  // A reply that may have run is not known to have failed.
  const prefix = recordedOnly || failure === null ? "" : swErrorMayHaveRun(failure.error) ? "No confirmation received — " : failed;
  return {
    pending: decide.pending,
    held: decide.held && !decide.pending,
    blocked: decide.pending || decide.held,
    errorText: failure === null ? null : prefix + failure.error.message,
    /** The decision is recorded and only resuming failed: the answer to this question must not be sent again. */
    recorded: recordedOnly && sameQuestion,
    send: (answer: SwAnswer) => decide.mutate(answer),
    recheck: decide.recheck,
  };
}
