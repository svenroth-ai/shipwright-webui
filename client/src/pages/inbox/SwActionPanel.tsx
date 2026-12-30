/*
 * The answer of a Shipwright 2.0 question in the Inbox details: Approve for a
 * confirmation (the proposal stands above it), the answer box for a stop that a
 * decision answers. Both look like the controls the Inbox already has.
 */
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";

import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { sendSwAnswer, SwAnswerError, type SwAnswer } from "../../lib/swInboxApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { dropDraft, useDraft } from "../../lib/useDraft";

/** The server's cap (`core/sw-decide.ts`). */
const ANSWER_MAX_LENGTH = 10_000;

export function SwActionPanel({ item, itemKey }: { item: SwQuestionInboxItem; itemKey: string }) {
  const qc = useQueryClient();
  const action = item.action;
  const draftKey = `sw:${item.taskId}:${action?.type === "answer" ? action.question : ""}`;
  const [text, setText] = useDraft(draftKey, "");
  const mutationKey = ["sw-answer", item.taskId] as const;
  // Rebuilt details (turning the device) must not offer a second send.
  const sendingElsewhere = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation<void, Error, SwAnswer>({
    mutationKey,
    mutationFn: (answer) => sendSwAnswer(item.projectId, item.refId, answer),
    onSuccess: () => dropDraft(qc, draftKey),
    // Also after a refusal: the question may have changed. Awaited, so the button stays off until the list is new.
    onSettled: () => qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY }),
  });
  if (!action) return null;
  const sending = mutation.isPending || sendingElsewhere;
  const sent = mutation.variables;
  // Only for the question it was about: the open details can move on to the next one.
  const recorded =
    mutation.error instanceof SwAnswerError && mutation.error.recorded &&
    sent?.type === "answer" && action?.type === "answer" && sent.question === action.question;
  const error = mutation.isError && (
    <p role="alert" data-testid={`inbox-sw-error-${itemKey}`} className="mt-1.5 text-xs text-err whitespace-pre-wrap">
      {recorded ? "" : action.type === "confirm" ? "Couldn't approve — " : "Couldn't send your answer — "}
      {mutation.error.message}
    </p>
  );

  if (action.type === "confirm") {
    return (
      <div data-testid={`inbox-sw-panel-${itemKey}`}>
        {error}
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button type="button" className="btn-primary" data-testid={`inbox-sw-approve-${itemKey}`} disabled={sending} onClick={() => !sending && mutation.mutate(action)}>
            <Check size={14} aria-hidden="true" />
            {sending ? "Approving…" : "Approve"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div data-testid={`inbox-sw-panel-${itemKey}`}>
      <textarea
        data-testid={`inbox-sw-answer-input-${itemKey}`}
        value={text}
        readOnly={sending || recorded}
        onChange={(e) => setText(e.target.value)}
        aria-label="Your answer"
        placeholder="Type your answer…"
        rows={3}
        maxLength={ANSWER_MAX_LENGTH}
        className="mt-3 w-full resize-y rounded-[8px] border border-[var(--color-border)] bg-white px-2.5 py-2 text-[13px] text-[var(--color-text)] pointer-coarse:text-[16px]"
        style={{ fontFamily: "inherit" }}
      />
      {error}
      <div className="mt-2.5 flex items-center justify-end gap-2">
        <button
          type="button"
          className="btn-primary"
          data-testid={`inbox-sw-send-${itemKey}`}
          disabled={!text.trim() || sending || recorded}
          onClick={() => !sending && !recorded && text.trim() && mutation.mutate({ ...action, answer: text.trim() })}
        >
          {sending ? "Sending…" : "Send answer"}
        </button>
      </div>
    </div>
  );
}
