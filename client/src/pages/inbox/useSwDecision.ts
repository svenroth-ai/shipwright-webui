/*
 * The decision of a Shipwright 2.0 Inbox entry (approve a confirmation, answer or
 * resume a stop), through the same hold as every other Inbox decision
 * (`lib/heldDecision.ts`). A confirmation is approved in the details, where its
 * proposal is shown; a resume also from the row, its three-dot menu and its swipe.
 */
import { useRef } from "react";

import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { dropFromList, useHeldDecision } from "../../lib/heldDecision";
import type { InboxItem } from "../../lib/externalApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { showNotice } from "../../lib/undoToast";
import { sendSwAnswer, SwAnswerError, swErrorMayHaveRun, type SwAnswer, type SwInboxAction } from "../../lib/swInboxApi";

/** What the person saw: the fingerprint of the shown confirmation, else its digest; of a stop, its question. With
 *  its identifier: the same words asked again are another question. */
export function swRevision(action: SwInboxAction | SwAnswer | undefined): string {
  if (!action) return "";
  const words =
    action.type === "confirm" ? (action.fingerprint ?? action.digest)
    : action.type === "resume" && action.run ? `${action.question} ${action.run}` : action.question;
  return action.stopId ? `${words} ${action.stopId}` : words;
}

/*
 * A successful list read does not prove the write has ended: the Inbox serves the
 * server's status snapshot. The guard against recording twice is on the server
 * (one write per change, a fresh status read before it), not this hold.
 */
export function useSwDecision(item: SwQuestionInboxItem, onSent?: () => void) {
  /** Said on its own where the entry is gone: a refused resume, or a refused write that carried an identifier. */
  const said = useRef<string | null>(null);
  const decide = useHeldDecision<SwAnswer, string>({
    entryKey: item.taskId,
    mutationKey: ["sw-answer", item.taskId],
    listKey: INBOX_QUERY_KEY,
    rev: swRevision(item.action),
    revOf: swRevision,
    send: (answer) => {
      said.current = null;
      return sendSwAnswer(item.projectId, item.refId, answer).then(
        (notStarted) => {
          if (notStarted) showNotice(notStarted, { duration: 15_000 });
        },
        (error: Error) => {
          if (error instanceof SwAnswerError && error.stale) said.current = error.message;
          if (answer.type === "resume") {
            said.current = error.message;
            // Cut off: the row may be gone with the next read, and nothing else would say so.
            if (error instanceof SwAnswerError && error.outcomeUnknown) showNotice(error.message, { duration: 15_000 });
          }
          throw error;
        },
      );
    },
    mayHaveRun: swErrorMayHaveRun,
    revAfter: (qc) => {
      const listed = qc.getQueryData<InboxItem[]>(INBOX_QUERY_KEY)?.find((i) => i.taskId === item.taskId);
      // Resumed, but its run stopped at once: the entry is gone, so the words are shown on their own.
      if (!listed && said.current) showNotice(said.current, { duration: 15_000 });
      return listed?.kind === "sw_question" ? swRevision(listed.action) : undefined;
    },
    onDecided: (qc, sent) => {
      onSent?.();
      // An answered stop can ask its next question under the same entry: the open details stay.
      if (sent.type === "answer") return;
      dropFromList<InboxItem[]>(qc, INBOX_QUERY_KEY, (old) => old.filter((i) => i.taskId !== item.taskId));
    },
  });
  // A refusal of `sw` stays readable after the re-read brings the changed question: it says why nothing happened.
  // One refused for a stop that moved on stands over whatever is shown now, until the next send.
  const { lastFailure } = decide;
  const movedOn = lastFailure?.error instanceof SwAnswerError && lastFailure.error.stale;
  const lingering = movedOn ? lastFailure : decide.lingeringFailure;
  const recordedOnly = lingering !== null && "recorded" in lingering.error && lingering.error.recorded === true;
  // "Recorded, resume it" is about the answered question only.
  const sameQuestion = lingering?.sent.type === "answer" && item.action?.type === "answer" && lingering.sent.question === item.action.question;
  const failure = recordedOnly && !sameQuestion ? null : lingering;
  const failed = { confirm: "Couldn't approve — ", answer: "Couldn't send your answer — ", resume: "" }[failure?.sent.type ?? "answer"];
  // A reply that may have run is not known to have failed.
  // The words of a refused or failed resume stand alone, as on the task page; so does "no longer the open one".
  const stale = failure !== null && failure.error instanceof SwAnswerError && failure.error.stale;
  const prefix = recordedOnly || stale || failure === null || failure.sent.type === "resume" ? "" : swErrorMayHaveRun(failure.error) ? "No confirmation received — " : failed;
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
