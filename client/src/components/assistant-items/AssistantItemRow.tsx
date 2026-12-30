/*
 * AssistantItemRow — one assistant item as an Inbox row, and which item has its
 * details open (assistant-sessions WU 14D, FR-01.38). Two consumers: the Inbox
 * (`pages/inbox/AssistantItems.tsx`, `WatcherInboxItem.tsx`) and the assistant
 * page's "Waiting for you" (`components/org/assistant/AssistantSections.tsx`,
 * FR-01.71). It writes nothing into a session: Discuss only navigates.
 */
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, ClipboardCheck, CornerDownRight, MessageSquare, X } from "lucide-react";

import { useDetailHost } from "../common/detailSelection";
import { RowCard } from "../common/RowCard";
import type { RowAction } from "../common/RowMoreMenu";
import { formatRelativeTime } from "../../lib/formatTime";
import type { AssistantItemView } from "../../lib/itemsApi";
import { useDraft, useForgetDraftsWith } from "../../lib/useDraft";
import { AssistantItemActions, useDiscuss } from "./AssistantItemActions";
import { useConfirmItemAction } from "./useConfirmItemAction";
import { approveLabel, declineLabel, canApprove, canDecline, canDiscuss, hasActions, itemChip, itemSentence, itemTitle, showsReason } from "./assistantItemModel";
import { ConsentLine } from "./ConsentLine";
import { DeclineDialog, useSeeDecline } from "./DeclineReason";
import { ItemDecisionNotes } from "./ItemDecisionNotes";
import { useItemDecision } from "./useItemDecision";
import { WatcherItemLines, watcherQuestionId } from "./WatcherItemLines";

/**
 * Where a row stands: in the "Your assistants" group (`group`), right under the Inbox row of the question it answers
 * (`pair`, mockup 01-inbox `ax-pair`: indented, a hook icon, aria-describedby = that row's id), or as a row of its own
 * in a project group (`plain`: its own question line names the session and is its aria-describedby target).
 */
export type AssistantRowPlacement = { kind: "group" } | { kind: "pair"; describedBy: string } | { kind: "plain" };

export function AssistantItemRow({ profile = false, item, onOpen, selected = false, placement = { kind: "group" } }: { profile?: boolean; item: AssistantItemView; onOpen: () => void; selected?: boolean; placement?: AssistantRowPlacement }) {
  const tone = profile ? "light" : "dark";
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
  const rejection = item.kind === "assistant_rejection";
  const action = useConfirmItemAction(item, decision, `inbox-assistant-item-reject-${key}`);
  const actions: RowAction[] = item.dailyWakeBrake
    ? [{ id: "dismiss", label: "Dismiss", icon: <X size={18} />, disabled: blocked, onSelect: () => decision.approve(item.rev) }]
    : hasActions(item)
    ? [
        { id: "approve", label: approveLabel(item), icon: rejection ? <X size={18} /> : <Check size={18} />, tone: "strong", danger: rejection, disabled: blocked || !canApprove(item), onSelect: action.act },
        {
          id: "decline",
          label: `${declineLabel(item)}…`,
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

  // Compact profile rows never execute a decision on content that is only visible in the detail.
  const reviewActions: RowAction[] = hasActions(item) ? [
    {id:"review",label:"Review",icon:<ClipboardCheck size={18}/>,onSelect:onOpen},
    {id:"review-details",label:"Details",icon:<ChevronRight size={18}/>,onSelect:onOpen},
  ] : [];
  return (
    <>
      {action.dialog}
      <RowCard
        idPrefix="inbox-row"
        rowKey={key}
        testId={`inbox-assistant-item-${key}`}
        className={`inbox-row is-ax${profile ? " assistant-wait-row" : ""}${pair ? " ax-pair" : ""}`}
        dataAttrs={{ "data-kind": item.kind, "data-placement": placement.kind }}
        describedBy={profile ? undefined : describedBy}
        selected={selected}
        onOpen={onOpen}
        menuLabel={`Actions for ${itemTitle(item)}`}
        actions={profile ? reviewActions : actions}
        leading={profile ? ["review"] : item.dailyWakeBrake ? ["dismiss"] : ["approve"]}
        noMenu={profile}
        zone={profile ? <button type="button" className="ax-btn2" onClick={onOpen}>Review</button> : <AssistantItemActions item={item} tone={tone} testIdBase={actionsBase} decision={decision} noteId={noteId} onDeclineOpenChange={setZoneDecline} />}
        main={profile ? <div className="assistant-compact-item">
          <ClipboardCheck size={18} className="assistant-row-icon" aria-hidden="true" />
          <button type="button" className="assistant-compact-item-title" onClick={onOpen} data-nav-item data-testid={`inbox-assistant-item-title-${key}`}><strong>{item.kind === "message" && item.messageToName ? `Send to ${item.messageToName}?` : itemTitle(item)}</strong><small>{itemChip(item)} · {formatRelativeTime(item.at)}</small></button><ChevronRight className="assistant-row-chevron" size={16} aria-hidden="true" />
          </div> : (
          <>
            {pair && (
              <span className="ax-pair-hook" aria-hidden="true" data-testid={`inbox-assistant-item-hook-${key}`}>
                <CornerDownRight size={16} />
              </span>
            )}
            <div className="rowc-head">
              {!profile && <span className="inbox-chip is-assistant">{itemChip(item)}</span>}
              <h3 className="rowc-title">
                <button type="button" onClick={onOpen} aria-describedby={describedBy} data-nav-item data-testid={`inbox-assistant-item-title-${key}`} className="inbox-row-title">
                  <span className="inbox-row-clamp">{profile && item.kind === "message" && item.messageToName
                    ? `Send to ${item.messageToName}?` : itemTitle(item)}</span>
                </button>
              </h3>
            </div>
            {(!profile || item.kind !== "message" || !item.messageToName || showsReason(item)) && <p className="rowc-excerpt">
              <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} state={profile ? undefined : { from: "/inbox" }} className="rowc-who" data-testid={`inbox-assistant-item-open-${key}`}>
                {item.assistantName}
              </Link>{" "}
              {itemSentence(item, { above: pair })}
              {showsReason(item) && item.watcher == null && <span> {item.reason?.slice(0, 300)}</span>}
            </p>}
            {item.outputVersion && <p className="rowc-excerpt">{item.outputVersion.kind === "file" ? "File version" : "Reference only"} · {item.outputVersion.sha256.slice(0,8)}</p>}
            <WatcherItemLines item={item} tone={tone} testIdBase={`inbox-assistant-item-${key}`} question={!pair} />
            <ConsentLine item={item} tone={tone} testIdBase={`inbox-assistant-item-${key}`} />
            {item.messageText !== null && (
              <p className="rowc-message" data-testid={`inbox-assistant-item-message-${key}`}>
                {item.messageText}
              </p>
            )}
          </>
        )}
        meta={profile ? null : (
          <span className="rowc-age" title={item.at}>
            {formatRelativeTime(item.at)}
          </span>
        )}
        foot={hasActions(item) ? <ItemDecisionNotes item={item} decision={decision} tone={tone} testIdBase={actionsBase} noteId={noteId} hideError={declineOpen || zoneDecline || selected} compact={profile} /> : null}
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
