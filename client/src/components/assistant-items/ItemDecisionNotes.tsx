/*
 * The lines under an assistant item's buttons (WU 14D, AS-19): why a button is
 * off, the error of the last decision, and the hold after a lost reply with its
 * "Check again". An Inbox row shows them always, also while its buttons are
 * hidden or behind the three dots.
 */
import type { AssistantItemView } from "../../lib/itemsApi";
import { DecisionNotes } from "../common/DecisionNotes";
import { decisionErrorText, unavailableNote } from "./assistantItemModel";
import type { ItemDecision } from "./useItemDecision";

interface Props {
  item: AssistantItemView;
  decision: ItemDecision;
  tone: "dark" | "light";
  testIdBase: string;
  noteId: string;
  /** The decline form is open and shows the error itself. */
  hideError: boolean;
  compact?: boolean;
}

export function ItemDecisionNotes({ item, decision: d, tone, testIdBase, noteId, hideError, compact = false }: Props) {
  return (
    <DecisionNotes
      note={unavailableNote(item, !compact)}
      error={d.error !== null && !hideError ? decisionErrorText(d.error) : null}
      held={d.held && !d.pending}
      onRecheck={d.recheck}
      tone={tone}
      testIdBase={testIdBase}
      noteId={noteId}
    />
  );
}
