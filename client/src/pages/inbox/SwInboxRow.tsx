/*
 * The Inbox row of a Shipwright 2.0 entry that can be acted on: the same row, with
 * one action in the hover button, the three-dot menu and the swipe.
 *
 * A confirmation is bound to the text the operator was shown, and the row does not
 * show the proposal: there the action is "Review", which opens the details where
 * Approve stands under the proposal. A stop that only needs resuming confirms
 * nothing, so the row resumes it directly. A stop that needs a written answer is
 * answered in the details.
 */
import { FileText, Play } from "lucide-react";
import type { ComponentProps } from "react";

import { DecisionNotes } from "../../components/common/DecisionNotes";
import type { RowAction } from "../../components/common/RowMoreMenu";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { InboxRow } from "./InboxRow";
import { useSwDecision } from "./useSwDecision";

export function SwInboxRow({ item, ...row }: Omit<ComponentProps<typeof InboxRow>, "decision"> & { item: SwQuestionInboxItem }) {
  const decision = useSwDecision(item);
  const action = item.action;
  if (!action || action.type === "answer") return <InboxRow {...row} />;
  const rowAction: RowAction =
    action.type === "confirm"
      ? { id: "review", label: "Review", icon: <FileText size={18} />, tone: "strong", opensDetails: true, onSelect: row.onOpen }
      : { id: "resume", label: "Resume", icon: <Play size={18} />, tone: "strong", disabled: decision.blocked, onSelect: () => decision.send(action) };
  return (
    <InboxRow
      {...row}
      decision={{
        action: rowAction,
        button: (
          <button type="button" className="inbox-row-btn is-primary" disabled={rowAction.disabled} onClick={rowAction.onSelect} data-testid={`inbox-row-${rowAction.id}-${row.itemKey}`}>
            {action.type === "confirm" ? <FileText size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {action.type === "resume" && decision.pending ? "Resuming…" : rowAction.label}
          </button>
        ),
        // The open details show the error themselves.
        foot:
          decision.held || (!row.selected && decision.errorText !== null) ? (
            <DecisionNotes
              error={row.selected ? null : decision.errorText}
              held={decision.held}
              onRecheck={decision.recheck}
              tone="dark"
              testIdBase={`inbox-row-decision-${row.itemKey}`}
            />
          ) : null,
      }}
    />
  );
}
