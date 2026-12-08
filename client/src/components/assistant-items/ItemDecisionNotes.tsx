/*
 * The lines under an assistant item's buttons (WU 14D, AS-19): why a button is
 * off, the error of the last decision, and the hold after a lost reply with its
 * "Check again". An Inbox row shows them always, also while its buttons are
 * hidden or behind the three dots.
 */
import type { AssistantItemView } from "../../lib/itemsApi";
import { decisionErrorText, unavailableNote } from "./assistantItemModel";
import type { ItemDecision } from "./useItemDecision";

const LOOK = {
  dark: { note: "text-[12px] text-white/75", error: "inbox-row-error" },
  light: { note: "text-[12px] text-[var(--muted)]", error: "text-[12px] text-[var(--err)]" },
} as const;

interface Props {
  item: AssistantItemView;
  decision: ItemDecision;
  tone: "dark" | "light";
  testIdBase: string;
  noteId: string;
  /** The decline form is open and shows the error itself. */
  hideError: boolean;
}

export function ItemDecisionNotes({ item, decision: d, tone, testIdBase, noteId, hideError }: Props) {
  const look = LOOK[tone];
  const note = unavailableNote(item);
  const error = d.error !== null && !hideError;
  const held = d.held && !d.pending;
  if (note === null && !error && !held) return null;
  return (
    <>
      {note !== null && (
        <p id={noteId} className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-note`}>
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className={`m-0 mt-1 ${look.error}`} data-testid={`${testIdBase}-error`}>
          {decisionErrorText(d.error)}
        </p>
      )}
      {held && (
        <p className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-held`}>
          Checking whether it was decided before you can try again.{" "}
          <button type="button" className="underline" onClick={d.recheck} data-testid={`${testIdBase}-recheck`}>
            Check again
          </button>
        </p>
      )}
    </>
  );
}
