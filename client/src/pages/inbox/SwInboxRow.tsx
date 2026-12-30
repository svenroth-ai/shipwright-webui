/*
 * The Inbox row of a Shipwright 2.0 confirmation: the same row, which also takes
 * the Approve (hover button, three-dot menu, swipe), as an assistant item's row
 * does. A stop that needs a written answer is answered in the details.
 */
import { Check } from "lucide-react";
import type { ComponentProps } from "react";

import { DecisionNotes } from "../../components/common/DecisionNotes";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { InboxRow } from "./InboxRow";
import { useSwDecision } from "./useSwDecision";

export function SwInboxRow({ item, ...row }: Omit<ComponentProps<typeof InboxRow>, "decision"> & { item: SwQuestionInboxItem }) {
  const decision = useSwDecision(item);
  const action = item.action;
  if (action?.type !== "confirm") return <InboxRow {...row} />;
  const approve = () => decision.send(action);
  return (
    <InboxRow
      {...row}
      decision={{
        action: { id: "approve", label: "Approve", icon: <Check size={18} />, tone: "strong", disabled: decision.blocked, onSelect: approve },
        button: (
          <button type="button" className="inbox-row-btn is-primary" disabled={decision.blocked} onClick={approve} data-testid={`inbox-row-approve-${row.itemKey}`}>
            <Check size={14} aria-hidden="true" />
            {decision.pending ? "Approving…" : "Approve"}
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
