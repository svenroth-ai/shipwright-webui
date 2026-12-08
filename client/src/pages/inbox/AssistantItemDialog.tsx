/*
 * AssistantItemDialog — the details an assistant item's row opens in the Inbox
 * (assistant-sessions WU 14D, AS-19; side panel or bottom sheet, FR-01.38): the
 * purple pill and the title, the full reason, and the same three actions as the
 * row (`AssistantItemActions`, light tone). It writes nothing into a session;
 * Discuss only navigates. When the item is decided the list drops it and the
 * details close with it.
 */
import { Link } from "react-router-dom";

import { AssistantItemActions } from "../../components/assistant-items/AssistantItemActions";
import { itemChip, itemSentence, itemTitle, showsReason } from "../../components/assistant-items/assistantItemModel";
import { ConsentLine } from "../../components/assistant-items/ConsentLine";
import { WatcherItemLines, watcherQuestionId } from "../../components/assistant-items/WatcherItemLines";
import { DetailFrame } from "../../components/common/DetailFrame";
import { useInputMode } from "../../hooks/useWidthClass";
import { formatRelativeTime } from "../../lib/formatTime";
import type { AssistantItemView } from "../../lib/itemsApi";
import { useForgetDraftsWith } from "../../lib/useDraft";
import { capitalised, DetailFact, DetailHero } from "./DetailParts";

export function AssistantItemDialog({ item, onClose }: { item: AssistantItemView; onClose: () => void }) {
  const key = item.itemId;
  const touch = useInputMode() === "touch";
  // Closing the details ends their open decline form (turning the device does not close them).
  useForgetDraftsWith([`decline-open:inbox-assistant-item-detail-actions-${key}`]);
  return (
    <DetailFrame
      heading={capitalised(itemChip(item).toLowerCase())}
      name={itemTitle(item)}
      onClose={onClose}
      returnFocus={`inbox-assistant-item-title-${key}`}
      testId={`inbox-assistant-item-detail-${key}`}
      describedBy={watcherQuestionId(item, "sheet") ?? undefined}
    >
      <DetailHero icon="assistant" chip={<span className="inbox-dchip is-assistant">{itemChip(item)}</span>} title={itemTitle(item)} />
      <div className="detail-section">
        <p className="detail-text">
          <b>{item.assistantName}</b> {itemSentence(item)}
        </p>
        {item.messageText !== null && (
          <blockquote className="detail-quote" data-testid={`inbox-assistant-item-message-${key}`}>
            {item.messageText}
          </blockquote>
        )}
        <WatcherItemLines item={item} tone="light" testIdBase={`inbox-assistant-item-detail-${key}`} place="sheet" />
        <ConsentLine item={item} tone="light" testIdBase={`inbox-assistant-item-detail-${key}`} />
        {showsReason(item) && item.watcher == null && (
          <p className="detail-text whitespace-pre-wrap" data-testid={`inbox-assistant-item-reason-${key}`}>
            {item.reason}
          </p>
        )}
      </div>
      <dl className="detail-facts">
        <DetailFact label="Assistant">
          <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} className="font-semibold underline">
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
        <AssistantItemActions item={item} tone="light" testIdBase={`inbox-assistant-item-detail-actions-${key}`} declineAs={touch ? "dialog" : "popover"} />
      </div>
    </DetailFrame>
  );
}
