/*
 * The answer of a Shipwright 2.0 question in the Inbox details: Approve for a
 * confirmation (the proposal stands above it), the answer box for a stop that a
 * decision answers, Resume for a stop that needs none. All look like the controls the Inbox already has.
 */
import { Check, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { DecisionNotes } from "../../components/common/DecisionNotes";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { dropDraft, useDraft } from "../../lib/useDraft";
import { swRevision, useSwDecision } from "./useSwDecision";

/** The server's cap (`core/sw-decide.ts`). */
const ANSWER_MAX_LENGTH = 10_000;
/** How long Approve stays off after the proposal changed under the open details. */
export const SW_REREAD_MS = 1500;

/*
 * The list is read every few seconds, so the shown text can swap under the
 * pointer. `changed`: it is not the text these details opened with. `fresh`: it
 * swapped just now, so a tap already on its way must not approve it.
 */
export function useSwappedProposal(shown: string) {
  const [opened] = useState(shown);
  const [armed, setArmed] = useState(shown);
  useEffect(() => {
    if (shown === armed) return;
    const timer = setTimeout(() => setArmed(shown), SW_REREAD_MS);
    return () => clearTimeout(timer);
  }, [shown, armed]);
  return { changed: shown !== opened, fresh: shown !== armed };
}

export function SwActionPanel({ item, itemKey }: { item: SwQuestionInboxItem; itemKey: string }) {
  const qc = useQueryClient();
  const action = item.action;
  const draftKey = `sw:${item.taskId}:${action?.type === "answer" ? action.question : ""}`;
  const [text, setText] = useDraft(draftKey, "");
  const decision = useSwDecision(item, () => dropDraft(qc, draftKey));
  const proposal = useSwappedProposal(action?.type === "confirm" ? `${swRevision(action)} ${action.shown}` : "");
  if (!action) return null;
  const { pending: sending, recorded } = decision;
  const blocked = decision.blocked || proposal.fresh;
  const notes = (
    <>
      {decision.errorText !== null && (
        <p role="alert" data-testid={`inbox-sw-error-${itemKey}`} className="mt-1.5 text-xs text-err whitespace-pre-wrap">
          {decision.errorText}
        </p>
      )}
      <DecisionNotes
        note={proposal.changed ? "The proposal has changed." : null}
        error={null}
        held={decision.held}
        onRecheck={decision.recheck}
        tone="light"
        testIdBase={`inbox-sw-decision-${itemKey}`}
      />
    </>
  );

  if (action.type !== "answer") {
    const confirms = action.type === "confirm";
    return (
      <div data-testid={`inbox-sw-panel-${itemKey}`}>
        {notes}
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button type="button" className="btn-primary" data-testid={`inbox-sw-${confirms ? "approve" : "resume"}-${itemKey}`} disabled={blocked} onClick={() => !blocked && decision.send(action)}>
            {confirms ? <Check size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {confirms ? (sending ? "Approving…" : "Approve") : sending ? "Resuming…" : "Resume"}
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
      {notes}
      <div className="mt-2.5 flex items-center justify-end gap-2">
        <button
          type="button"
          className="btn-primary"
          data-testid={`inbox-sw-send-${itemKey}`}
          disabled={!text.trim() || blocked || recorded}
          onClick={() => !blocked && !recorded && text.trim() && decision.send({ ...action, answer: text.trim() })}
        >
          {sending ? "Sending…" : "Send answer"}
        </button>
      </div>
    </div>
  );
}
