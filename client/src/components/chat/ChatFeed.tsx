/*
 * ChatFeed — the conversation (FR-01.86, AC-2, AC-12, E-16, E-19).
 *
 * A column-flex scroller with its own overflow (it carries `[&>*]:shrink-0`, DO-NOT #24), a reading
 * column of at most 900 px, stick-to-bottom while the reader is at the bottom, and "Jump to latest"
 * otherwise. A hidden pane (another tab is shown) is pinned to the bottom again when it becomes
 * visible and the reader was at the bottom before (E-19). Under reduced motion nothing animates.
 */
import { useEffect, useMemo, useRef } from "react";
import { ArrowDown, Image as ImageIcon } from "lucide-react";

import { useAutoScroll } from "../../hooks/useAutoScroll";
import type { ChatItem } from "../../types/chatWire";
import { ChatActivity } from "./ChatActivity";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import { ChatText } from "./ChatText";
import { buildFeed, type FeedRow } from "./chatGroups";
import type { ImagePreviews } from "./chatImages";

type User = Extract<ChatItem, { kind: "user" }>;

interface Props {
  items: ChatItem[];
  running: boolean;
  ready: boolean;
  active: boolean;
  /** What the empty conversation says; the default invites a first question (E-16). */
  emptyHint?: string;
  previews: ImagePreviews;
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onPlan: (id: string, decision: "approve" | "keep_planning") => void;
}

function UserBubble({ item, previews }: { item: User; previews: ImagePreviews }) {
  return (
    <div className="chat-row chat-row-user" data-testid="chat-user">
      <div className="chat-bubble" data-queued={item.queued ? "" : undefined}>
        {item.images && item.images.length > 0 && (
          <div className="chat-thumbs chat-thumbs-sent">
            {item.images.map((name) => {
              const url = previews.urlFor(name);
              return url
                ? <img key={name} className="chat-thumb" src={url} alt="attached image" />
                : <span key={name} className="chat-image-marker" data-testid="chat-image-marker"><ImageIcon size={14} aria-hidden="true" />image</span>;
            })}
          </div>
        )}
        {item.text !== "" && <div className="chat-user-text">{item.text}</div>}
        {item.queued && <div className="chat-queued" data-testid="chat-queued">Waiting for Claude to finish</div>}
      </div>
    </div>
  );
}

function Row({ row, last, running, ready, previews, onAnswer, onPlan }: { row: FeedRow; last: boolean } & Omit<Props, "items" | "active" | "emptyHint">) {
  switch (row.type) {
    case "user": return <UserBubble item={row.item} previews={previews} />;
    case "text": return <div className="chat-row chat-row-text"><ChatText text={row.item.text} done={row.item.done} /></div>;
    case "notice": return <div className="chat-notice-line" data-level={row.item.level} data-testid="chat-feed-notice">{row.item.text}</div>;
    case "activity": return <ChatActivity items={row.items} live={running && last} />;
    case "question": return <div className="chat-row"><ChatQuestionCard item={row.item} ready={ready} onAnswer={onAnswer} /></div>;
    case "plan": return <div className="chat-row"><ChatPlanCard item={row.item} ready={ready} onDecide={onPlan} /></div>;
  }
}

export function ChatFeed({ items, running, ready, active, emptyHint, previews, onAnswer, onPlan }: Props) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const rows = useMemo(() => buildFeed(items), [items]);
  const lastItem = items[items.length - 1];
  const tail = lastItem && "text" in lastItem ? lastItem.text.length : 0;
  const { isAtBottom, scrollToBottom } = useAutoScroll(scroller, items.length * 1_000_000 + tail);
  const wasAtBottom = useRef(true);
  if (active) wasAtBottom.current = isAtBottom;
  useEffect(() => {
    if (active && wasAtBottom.current) scrollToBottom(); // E-19: back from another tab, at the bottom before
  }, [active, scrollToBottom]);
  const lastRow = rows[rows.length - 1];
  const showWorking = running && lastRow?.type !== "activity" && lastRow?.type !== "question" && lastRow?.type !== "plan";

  return (
    <div className="chat-feed-wrap">
      <div ref={scroller} className="chat-feed [&>*]:shrink-0" data-testid="chat-feed" tabIndex={0} aria-label="Conversation">
        <div className="chat-column" data-testid="chat-column">
          {rows.length === 0 && <p className="chat-empty" data-testid="chat-empty">{emptyHint ?? "Ask Claude anything about this task."}</p>}
          {rows.map((r, i) => (
            <Row key={r.key} row={r} last={i === rows.length - 1} running={running} ready={ready} previews={previews} onAnswer={onAnswer} onPlan={onPlan} />
          ))}
          {showWorking && <div className="chat-working" data-testid="chat-working" role="status">Claude is working...</div>}
        </div>
      </div>
      {!isAtBottom && (
        <button type="button" className="chat-jump" onClick={scrollToBottom} data-testid="chat-jump">
          <ArrowDown size={14} aria-hidden="true" />Jump to latest
        </button>
      )}
    </div>
  );
}
