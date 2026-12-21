/*
 * The reason field behind every Decline (assistant-sessions WU 14D, AS-19):
 * required, Leadwright's limit, read by the assistant. `DeclineReasonForm` is
 * the field and its two buttons; `DeclineDialog` shows it as a bottom sheet on a
 * phone and a centred dialog on a tablet (FR-01.38). A mouse keeps the popover
 * next to the button (AssistantItemActions). The typed reason is a draft: it
 * survives turning the device. It goes to Leadwright over REST, never to a
 * session.
 */
import { useId, type ReactNode } from "react";

import { useDraft } from "../../lib/useDraft";
import { FormDialog } from "../common/FormDialog";
import type { AssistantItemView } from "../../lib/itemsApi";
import { decisionErrorText, declineLabel, isOutputRecommendation } from "./assistantItemModel";
import type { ItemDecision } from "./useItemDecision";

/** Leadwright's reason limit (the route refuses longer ones with 400). */
const REASON_MAX = 2000;

interface FormProps {
  item: AssistantItemView;
  decision: ItemDecision;
  testIdBase: string;
  onDone: () => void;
  /** The Cancel button, wrapped in the surrounding popover's or dialog's close. */
  cancel: (button: ReactNode) => ReactNode;
}

const seenKey = (itemId: string) => `decline-seen:${itemId}`;

/** Called where a decline form is opened, with the item as the person saw it. */
export function useSeeDecline(item: AssistantItemView): () => void {
  const [, setSeen] = useDraft(seenKey(item.itemId), "");
  return () => setSeen(String(item.rev));
}

export function DeclineReasonForm({ item, decision, testIdBase, onDone, cancel }: FormProps) {
  const reasonId = useId();
  const label = declineLabel(item);
  const [typed, setTyped] = useDraft(`decline:${item.itemId}`, "");
  const [typedFor, setTypedFor] = useDraft(`decline-rev:${item.itemId}`, "");
  // A reason written for an earlier revision is not sent for this one.
  const current = typedFor === String(item.rev);
  const reason = current ? typed : "";
  const cleared = !current && typed !== "";
  // Changed since the form was opened, also before anything was typed.
  const [seen] = useDraft(seenKey(item.itemId), "");
  const changed = seen !== "" && seen !== String(item.rev);
  const setReason = (text: string) => {
    setTyped(text);
    setTypedFor(text === "" ? "" : String(item.rev));
  };
  const trimmed = reason.trim();
  const blocked = decision.pending || decision.held;
  return (
    <form
      className="decline-form lw-form-surface"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed === "" || blocked) return;
        decision.decline(trimmed, item.rev, () => {
          setReason("");
          onDone();
        });
      }}
    >
      <div className="decline-fields">
        <label htmlFor={reasonId} className="mb-1 block text-[13px] font-semibold text-[var(--color-text)]">
          {isOutputRecommendation(item) ? "Why dismiss the recommendation? The output stays open." : `Why do you decline? ${item.assistantName} reads this.`}
        </label>
        <textarea
          id={reasonId}
          value={reason}
          maxLength={REASON_MAX}
          rows={3}
          required
          onChange={(e) => setReason(e.target.value)}
          className="w-full rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[13px] text-[var(--color-text)] pointer-coarse:text-[16px]"
          data-testid={`${testIdBase}-decline-reason`}
        />
        {(cleared || changed) && (
          <p role="status" className="m-0 mt-1 text-[12px] text-[var(--color-text)]" data-testid={`${testIdBase}-decline-cleared`}>
            {cleared ? "This item changed, so your reason was cleared." : "This item changed since you opened this form."} Read it again before you decline.
          </p>
        )}
        {decision.error !== null && decision.verb === "decline" && (
          <p role="alert" className="m-0 mt-1 text-[12px] text-[var(--err)]" data-testid={`${testIdBase}-decline-error`}>
            {decisionErrorText(decision.error)}
          </p>
        )}
      </div>
      <div className="decline-bar">
        {cancel(
          <button type="button" className="ax-btn2">
            Cancel
          </button>,
        )}
        <button type="submit" className="ax-btn2 ax-btn2-strong" disabled={blocked || trimmed === ""} data-testid={`${testIdBase}-decline-submit`}>
          {decision.pending ? (isOutputRecommendation(item) ? "Dismissing…" : "Declining…") : label}
        </button>
      </div>
    </form>
  );
}

export function DeclineDialog({
  item,
  decision,
  testIdBase,
  open,
  onOpenChange,
}: {
  item: AssistantItemView;
  decision: ItemDecision;
  testIdBase: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!open) return null;
  return (
    <FormDialog ground="leadwright"
      open
      onOpenChange={onOpenChange}
      testId={`${testIdBase}-decline-panel`}
      fit
      title={declineLabel(item)}
      subtitle={isOutputRecommendation(item) ? "You can still decide the original output." : "Nothing is sent until you press Decline."}
      className="kbd-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[480px] max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card)] bg-[var(--surface-form,#edeae7)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
    >
      {/* A portaled dialog bubbles React events up to the row that rendered it. */}
      <div className="decline-sheet" onClick={(e) => e.stopPropagation()}>
        <DeclineReasonForm
          item={item}
          decision={decision}
          testIdBase={testIdBase}
          onDone={() => onOpenChange(false)}
          cancel={(button) => <span onClick={() => onOpenChange(false)}>{button}</span>}
        />
      </div>
    </FormDialog>
  );
}
