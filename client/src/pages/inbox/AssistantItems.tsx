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
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown, ChevronRight, CornerDownRight, MessageSquare, X } from "lucide-react";

import { AssistantItemActions, useDiscuss } from "../../components/assistant-items/AssistantItemActions";
import { approveLabel, canApprove, canDecline, canDiscuss, hasActions, itemChip, itemSentence, itemTitle, showsReason } from "../../components/assistant-items/assistantItemModel";
import { DeclineDialog, useSeeDecline } from "../../components/assistant-items/DeclineReason";
import { ItemDecisionNotes } from "../../components/assistant-items/ItemDecisionNotes";
import { useItemDecision } from "../../components/assistant-items/useItemDecision";
import { useDetailHost } from "../../components/common/detailSelection";
import type { RowAction } from "../../components/common/RowMoreMenu";
import { ConsentLine } from "../../components/assistant-items/ConsentLine";
import { WatcherItemLines, watcherQuestionId } from "../../components/assistant-items/WatcherItemLines";
import { ApiError } from "../../lib/externalApi";
import { formatRelativeTime } from "../../lib/formatTime";
import type { AssistantItemView } from "../../lib/itemsApi";
import { useDraft, useForgetDraftsWith } from "../../lib/useDraft";
import { AssistantItemDialog } from "./AssistantItemDialog";
import { RowCard } from "../../components/common/RowCard";

// The Inbox reads the shared hook through this module (its tests replace it here).
export { useAssistantItems } from "../../components/assistant-items/useAssistantItems";

/**
 * Where a row stands: in the "Your assistants" group (`group`), right under the Inbox row of the question it answers
 * (`pair`, mockup 01-inbox `ax-pair`: indented, a hook icon, aria-describedby = that row's id), or as a row of its own
 * in a project group (`plain`: its own question line names the session and is its aria-describedby target).
 */
export type AssistantRowPlacement = { kind: "group" } | { kind: "pair"; describedBy: string } | { kind: "plain" };

export function AssistantItemRow({ item, onOpen, selected = false, placement = { kind: "group" } }: { item: AssistantItemView; onOpen: () => void; selected?: boolean; placement?: AssistantRowPlacement }) {
  const key = item.itemId;
  const pair = placement.kind === "pair";
  const describedBy = pair ? placement.describedBy : (watcherQuestionId(item) ?? undefined);
  const actionsBase = `inbox-assistant-item-actions-${key}`;
  const decision = useItemDecision(item);
  const discuss = useDiscuss(item);
  const [declineOpen, setDeclineOpen] = useDraft(`decline-open:row:${key}`, false);
  // A filter that hides the row ends its open form: it must not pop up again later.
  useForgetDraftsWith([`decline-open:row:${key}`]);
  const [zoneDecline, setZoneDecline] = useState(false);
  const seeDecline = useSeeDecline(item);
  const noteId = useId();
  const blocked = decision.pending || decision.held;
  const actions: RowAction[] = hasActions(item)
    ? [
        { id: "approve", label: approveLabel(item), icon: <Check size={18} />, tone: "strong", disabled: blocked || !canApprove(item), onSelect: () => decision.approve(item.rev) },
        {
          id: "decline",
          label: "Decline…",
          icon: <X size={18} />,
          disabled: blocked || !canDecline(item),
          onSelect: () => {
            decision.reset();
            seeDecline();
            setDeclineOpen(true);
          },
        },
        { id: "discuss", label: "Discuss", icon: <MessageSquare size={18} />, disabled: decision.pending || !canDiscuss(item), onSelect: discuss },
      ]
    : [];

  return (
    <>
      <RowCard
        idPrefix="inbox-row"
        rowKey={key}
        testId={`inbox-assistant-item-${key}`}
        className={`inbox-row is-ax${pair ? " ax-pair" : ""}`}
        dataAttrs={{ "data-kind": item.kind, "data-placement": placement.kind }}
        describedBy={describedBy}
        selected={selected}
        onOpen={onOpen}
        menuLabel={`Actions for ${itemTitle(item)}`}
        actions={actions}
        leading={["approve"]}
        zone={<AssistantItemActions item={item} tone="dark" testIdBase={actionsBase} decision={decision} noteId={noteId} onDeclineOpenChange={setZoneDecline} />}
        main={
          <>
            {pair && (
              <span className="ax-pair-hook" aria-hidden="true" data-testid={`inbox-assistant-item-hook-${key}`}>
                <CornerDownRight size={16} />
              </span>
            )}
            <div className="rowc-head">
              <span className="inbox-chip is-assistant">{itemChip(item)}</span>
              <h3 className="rowc-title">
                <button type="button" onClick={onOpen} aria-describedby={describedBy} data-nav-item data-testid={`inbox-assistant-item-title-${key}`} className="inbox-row-title">
                  <span className="inbox-row-clamp">{itemTitle(item)}</span>
                </button>
              </h3>
            </div>
            <p className="rowc-excerpt">
              <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} className="rowc-who" data-testid={`inbox-assistant-item-open-${key}`}>
                {item.assistantName}
              </Link>{" "}
              {itemSentence(item, { above: pair })}
              {showsReason(item) && item.watcher == null && <span> {item.reason?.slice(0, 300)}</span>}
            </p>
            <WatcherItemLines item={item} tone="dark" testIdBase={`inbox-assistant-item-${key}`} question={!pair} />
            <ConsentLine item={item} tone="dark" testIdBase={`inbox-assistant-item-${key}`} />
            {item.messageText !== null && (
              <p className="rowc-message" data-testid={`inbox-assistant-item-message-${key}`}>
                {item.messageText}
              </p>
            )}
          </>
        }
        meta={
          <span className="rowc-age" title={item.at}>
            {formatRelativeTime(item.at)}
          </span>
        }
        foot={hasActions(item) ? <ItemDecisionNotes item={item} decision={decision} tone="dark" testIdBase={actionsBase} noteId={noteId} hideError={declineOpen || zoneDecline || selected} /> : null}
      />
      <DeclineDialog item={item} decision={decision} testIdBase={`inbox-row-decline-${key}`} open={declineOpen} onOpenChange={setDeclineOpen} />
    </>
  );
}

/** Which assistant item has its details open; shared by this group and the watcher rows in the project groups. */
export function useOpenAssistantItem(): { openId: string | null; setOpenId: (id: string | null) => void } {
  const host = useDetailHost();
  const [local, setLocal] = useState<string | null>(null);
  if (!host) return { openId: local, setOpenId: setLocal };
  return {
    openId: host.selected?.startsWith("a:") ? host.selected.slice(2) : null,
    setOpenId: (id) => {
      if (id !== null) host.open(`a:${id}`);
      else if (host.selected !== null) host.close(host.selected);
    },
  };
}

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
