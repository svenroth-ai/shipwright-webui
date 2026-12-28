import { OutputVersionStatus, useOutputVersion } from "./OutputVersionStatus";
/*
 * AssistantItemDialog — the details an assistant item's row opens, in the Inbox
 * and on the assistant page (second consumer, FR-01.71)
 * (assistant-sessions WU 14D, AS-19; side panel or bottom sheet, FR-01.38): the
 * purple pill and the title, the full reason, and the same three actions as the
 * row (`AssistantItemActions`, light tone). It writes nothing into a session;
 * Discuss only navigates. When the item is decided the list drops it and the
 * details close with it.
 */
import { useEffect } from "react";
import { useDetailHost } from "../common/detailSelection";
import { Link } from "react-router-dom";

import { AssistantItemActions } from "./AssistantItemActions";
import { itemChip, itemSentence, itemTitle, showsReason } from "./assistantItemModel";
import { ConsentLine } from "./ConsentLine";
import { WatcherItemLines, watcherQuestionId } from "./WatcherItemLines";
import { DetailFrame } from "../common/DetailFrame";
import { FormDialog } from "../common/FormDialog";
import { useWidthClass, useInputMode } from "../../hooks/useWidthClass";
import { formatRelativeTime } from "../../lib/formatTime";
import type { AssistantItemView } from "../../lib/itemsApi";
import { useForgetDraftsWith } from "../../lib/useDraft";
import { capitalised, DetailFact, DetailHero } from "../common/DetailParts";

export function AssistantItemDialog({ item, onClose, profile = false }: { profile?: boolean; item: AssistantItemView; onClose: () => void }) {
  const key = item.itemId;
  const verification=useOutputVersion(item);
  const message = item.kind === "message";
  const wide = useWidthClass() !== "compact";
  const touch = useInputMode() === "touch";
  // Closing the details ends their open decline form (turning the device does not close them).
  useForgetDraftsWith([`decline-open:inbox-assistant-item-detail-actions-${key}`]);
  const centered = profile && message && wide;
  const register = useDetailHost()?.register;
  useEffect(() => centered ? register?.() : undefined, [centered, register]);
  if (centered) {
    return <FormDialog ground="leadwright" open onOpenChange={(next) => { if (!next) onClose(); }}
      title={item.messageToName ? `Send to ${item.messageToName}?` : "Recipient unavailable"}
      subtitle={`From ${item.assistantName} · ${formatRelativeTime(item.at)}`}
      testId={`inbox-assistant-item-detail-${key}`}
      className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(32rem,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-white text-[var(--ink-fixed)] shadow-xl [overflow-wrap:anywhere]">
      <div className="min-h-0 overflow-y-auto px-5 py-5 text-sm leading-6">
        <p className="whitespace-pre-wrap" data-testid={`inbox-assistant-item-message-${key}`}>{item.messageText}</p>
        {showsReason(item) && <p className="mt-3 text-sm">{item.reason}</p>}
      </div>
      <div className="detail-foot shrink-0 border-t border-[var(--color-border)] px-5 py-4">
        <AssistantItemActions item={item} tone="light" approvalBlocked={verification.approvalBlocked} testIdBase={`inbox-assistant-item-detail-actions-${key}`} declineAs={touch ? "dialog" : "popover"} />
      </div>
    </FormDialog>;
  }
  return (
    <DetailFrame leadwright
      heading={capitalised(itemChip(item).toLowerCase())}
      name={itemTitle(item)}
      onClose={onClose}
      returnFocus={`inbox-assistant-item-title-${key}`}
      testId={`inbox-assistant-item-detail-${key}`}
      describedBy={watcherQuestionId(item, "sheet") ?? undefined}
    >
      {message ? <div className="detail-section"><h3 className="detail-title [overflow-wrap:anywhere]">
        {item.messageToName ? `Send to ${item.messageToName}?` : "Recipient unavailable"}
      </h3></div> : <DetailHero icon="assistant" chip={<span className="inbox-dchip is-assistant">{itemChip(item)}</span>} title={itemTitle(item)} />}
      <div className="detail-section">
        {!message && <p className="detail-text">
          <b>{item.assistantName}</b> {itemSentence(item)}
        </p>}
        {item.messageText !== null && (
          <blockquote className="detail-quote" data-testid={`inbox-assistant-item-message-${key}`}>
            {item.messageText}
          </blockquote>
        )}
        <WatcherItemLines item={item} tone="light" approvalBlocked={verification.approvalBlocked} testIdBase={`inbox-assistant-item-detail-${key}`} place="sheet" />
        <ConsentLine item={item} tone="light" approvalBlocked={verification.approvalBlocked} testIdBase={`inbox-assistant-item-detail-${key}`} />
        {showsReason(item) && item.watcher == null && (
          <p className="detail-text whitespace-pre-wrap" data-testid={`inbox-assistant-item-reason-${key}`}>
            {item.reason}
          </p>
        )}
      </div>
      <OutputVersionStatus item={item} verification={verification} />
      <dl className="detail-facts">
        <DetailFact label={message ? "From" : "Assistant"}>
          <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} state={profile ? undefined : { from: "/inbox" }} className="font-semibold text-[var(--link,#0b6355)] underline hover:text-[var(--link-hover,#084c42)]">
            {item.assistantName}
          </Link>
        </DetailFact>
        <DetailFact label="Received">
          <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>
            {formatRelativeTime(item.at)}
          </time>
        </DetailFact>
      </dl>
      <div className="detail-foot">
        <AssistantItemActions item={item} tone="light" approvalBlocked={verification.approvalBlocked} testIdBase={`inbox-assistant-item-detail-actions-${key}`} declineAs={touch ? "dialog" : "popover"} />
      </div>
    </DetailFrame>
  );
}
