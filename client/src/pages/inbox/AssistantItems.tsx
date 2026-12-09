/*
 * AssistantItems — what Leadwright's assistants wait for the operator on
 * (assistant-sessions WU 6 + WU 14D; AS-15, AS-19): the open items of
 * leadwright.json (`GET /api/org/assistant-items`), one group
 * above the project groups, like the fold reminders. `learning_fold` items
 * are not here: the fold reminder above already shows those, so nothing is
 * listed or counted twice (WU 14D keeps that reminder as a link: folding needs
 * the list the operator saw, which only the assistant page shows). Legacy lead
 * questions still come through the Inbox's own `lead_question` rows, and an
 * ordinary session question keeps "Answer in the terminal".
 *
 * A watcher's proposed answer (`watcher_answer`, WU 12 rework) is not in this
 * group: the page places it in the session's project group, right under the
 * row of the question it answers (`watcherPlacement.ts`, `WatcherInboxItem`),
 * with this file's row in its `pair` or `plain` form.
 *
 * Each item is an Inbox row with the purple assistant pill, a title and a
 * sentence; its Approve, Decline and Discuss are the row's actions (hover with
 * a mouse, three dots or swipe on a phone or tablet, FR-01.38). Decline always
 * asks for a reason first. The title opens the details with the same three
 * actions. The Inbox never writes into a session: Discuss only navigates to the
 * session's terminal.
 *
 * Presence gating (WU B1): no state file (404 `leadwright_absent`) shows
 * nothing; a state file or items subtree that cannot be read is said as such
 * (broken is not absent). A request that never reached the server adds no
 * banner of its own.
 */
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";

import { AssistantItemDialog } from "../../components/assistant-items/AssistantItemDialog";
import { AssistantItemRow, useOpenAssistantItem } from "../../components/assistant-items/AssistantItemRow";
import { ApiError } from "../../lib/externalApi";
import type { AssistantItemView } from "../../lib/itemsApi";

// The Inbox reads the shared hook, row and open state through this module (its tests replace the hook here).
export { useAssistantItems } from "../../components/assistant-items/useAssistantItems";
export { AssistantItemRow, useOpenAssistantItem, type AssistantRowPlacement } from "../../components/assistant-items/AssistantItemRow";

export function AssistantItems({
  items,
  error,
  isCollapsed = false,
  onToggle,
}: {
  items: AssistantItemView[];
  error: unknown;
  isCollapsed?: boolean;
  onToggle?: () => void;
}) {
  const { openId, setOpenId } = useOpenAssistantItem();
  if (items.length === 0 && error === null) return null;
  const open = items.find((i) => i.itemId === openId);
  return (
    <div data-testid="inbox-assistant-items">
      {error !== null && (
        <div className="inbox-banner is-warn" role="status" data-testid="inbox-assistant-items-error">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="inbox-banner-body">
            {error instanceof ApiError && error.code.startsWith("leadwright_state") ? (
              <b>Leadwright's state file could not be read</b>
            ) : (
              <b>What your assistants wait for could not be loaded</b>
            )}
            , so their items are not shown.
          </div>
        </div>
      )}
      {items.length > 0 && (
        <section className="inbox-group is-ax-group" aria-labelledby="inbox-assistant-items-head" data-testid="inbox-assistant-items-group">
          <div className="inbox-group-bar" aria-hidden="true" />
          <h2 className="inbox-group-head m-0" id="inbox-assistant-items-head">
            <button type="button" className="inbox-group-toggle flex min-w-0 items-center gap-2 pl-2 text-left" aria-expanded={!isCollapsed} onClick={onToggle} data-testid="inbox-assistant-items-toggle">
              {isCollapsed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
              <span className="min-w-0 truncate">Your assistants</span>
              <span className="inbox-group-count">{items.length}</span>
            </button>
          </h2>
          {!isCollapsed && (
            <div className="inbox-group-cards" role="list">
              {items.map((item) => (
                <AssistantItemRow key={item.itemId} item={item} selected={item.itemId === openId} onOpen={() => setOpenId(item.itemId)} />
              ))}
            </div>
          )}
        </section>
      )}
      {/* A sibling of the rows: a portaled dialog bubbles React events up the tree, and a row's click would reopen it. */}
      {open !== undefined && <AssistantItemDialog item={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
