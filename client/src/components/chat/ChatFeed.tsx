/*
 * ChatFeed — the conversation (FR-01.86, AC-2, AC-12, E-16, E-19).
 *
 * A column-flex scroller with its own overflow (it carries `[&>*]:shrink-0`, DO-NOT #24), a reading
 * column of at most 900 px, stick-to-bottom while the reader is at the bottom, and "Jump to latest"
 * otherwise. A hidden pane (another tab is shown) is pinned to the bottom again when it becomes
 * visible and the reader was at the bottom before (E-19). Under reduced motion nothing animates.
 *
 * The reading position is kept here, not by whoever moves the pane (R-6): while active the feed records
 * whether it is at the end, else the first visible message and its offset; when the place changes or the
 * feed turns active again it puts that position back (a hidden or moved scroller loses its offset).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Image as ImageIcon } from "lucide-react";

import { useAutoScroll } from "../../hooks/useAutoScroll";
import type { ChatBackgroundTask, ChatItem } from "../../types/chatWire";
import { ChatActivity } from "./ChatActivity";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import { ChatRemoteLabel } from "./ChatRemoteLabel";
import { CARD_TOOLS } from "./chatToolSummary";
import { ChatLiveBlock } from "./ChatLiveBlock";
import { ChatText } from "./ChatText";
import { buildFeed, type FeedRow } from "./chatGroups";
import { liveStep } from "./chatLiveStep";
import type { ImagePreviews } from "./chatImages";
import { UserText } from "./UserText";

type User = Extract<ChatItem, { kind: "user" }>;

interface ReadingPosition { atEnd: boolean; anchor: string | null; offset: number; top: number }
const END_PX = 64;
const KEEP_PX = 24;

/** The reading position of a visible scroller: at the end, else the first message in view and where it sits. */
function readPosition(el: HTMLElement, detached: boolean): ReadingPosition | null {
  if (el.clientHeight === 0) return null; // hidden: whatever it says now is not the reader's position
  const top = el.scrollTop;
  if (!detached && el.scrollHeight - top - el.clientHeight <= END_PX) return { atEnd: true, anchor: null, offset: 0, top };
  const edge = el.getBoundingClientRect().top;
  const rows = el.querySelectorAll<HTMLElement>("[data-row-key]");
  let lo = 0;
  let hi = rows.length; // rows are in vertical order: binary search for the first one that ends below the edge
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.getBoundingClientRect().bottom > edge + 1) hi = mid; else lo = mid + 1;
  }
  const row = rows[lo];
  if (!row) return { atEnd: false, anchor: null, offset: 0, top };
  return { atEnd: false, anchor: row.dataset.rowKey ?? null, offset: row.getBoundingClientRect().top - edge, top };
}

function restorePosition(el: HTMLElement, pos: ReadingPosition): void {
  if (el.clientHeight === 0) return;
  if (pos.atEnd) { el.scrollTop = el.scrollHeight; return; }
  const row = pos.anchor === null ? undefined : Array.from(el.querySelectorAll<HTMLElement>("[data-row-key]")).find((r) => r.dataset.rowKey === pos.anchor);
  if (!row) { el.scrollTop = pos.top; return; }
  const box = row.getBoundingClientRect();
  // A message that wraps onto fewer lines in a wider column can be shorter than the part scrolled past: keep some of it in view.
  const offset = Math.max(pos.offset, Math.min(0, KEEP_PX - box.height));
  el.scrollTop += box.top - el.getBoundingClientRect().top - offset;
}

interface Props {
  items: ChatItem[];
  running: boolean;
  ready: boolean;
  active: boolean;
  /** Where the pane is shown now ("home" or "mission"); a change restores the reading position. */
  place?: string;
  /** The place right now. After a move the first render still carries the old `place`: nothing is recorded until they agree again. */
  livePlace?: () => string;
  /** What the empty conversation says; the default invites a first question (E-16). */
  emptyHint?: string;
  previews: ImagePreviews;
  /** What Claude Code says it is doing now; the status line shows it when no tool or thinking step is running. */
  activity?: string | null;
  /** Claude is compacting the conversation: the status line says so (R-6). */
  compacting?: boolean;
  /** The server's start of the running turn and the server's clock minus this page's (R-8). */
  turnStartedAt?: number;
  clockSkew?: number;
  /** Tasks the CLI lists as running in the background. */
  background?: ChatBackgroundTask[];
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onPlan: (id: string, decision: "approve" | "keep_planning") => void;
}

const ImageMarker = ({ gone }: { gone?: boolean }) => (
  <span className="chat-image-marker" data-testid="chat-image-marker" data-gone={gone ? "" : undefined}><ImageIcon size={14} aria-hidden="true" />{gone ? "image no longer kept" : "image"}</span>
);

/** A sent image; one that cannot be loaded (no longer kept, refused) turns into the marker once and is not asked for again (R-9, R-10). */
function SentImage({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <ImageMarker gone /> : <img className="chat-thumb" src={url} alt="attached image" onError={() => setFailed(true)} />;
}

function UserBubble({ item, previews }: { item: User; previews: ImagePreviews }) {
  return (
    <div className="chat-row chat-row-user" data-testid="chat-user">
      <div className="chat-bubble" data-queued={item.queued ? "" : undefined}>
        {item.images && item.images.length > 0 && (
          <div className="chat-thumbs chat-thumbs-sent">
            {item.images.map((name) => {
              const url = previews.urlFor(name);
              return url ? <SentImage key={name} url={url} /> : <ImageMarker key={name} />;
            })}
          </div>
        )}
        {item.remote && <ChatRemoteLabel />}
        {item.text !== "" && <UserText text={item.text} />}
        {item.queued && <div className="chat-queued" data-testid="chat-queued">Waiting for Claude to finish</div>}
      </div>
    </div>
  );
}

function Row({ row, running, ready, previews, onAnswer, onPlan }: { row: FeedRow } & Omit<Props, "items" | "active" | "emptyHint" | "activity" | "background" | "compacting" | "turnStartedAt" | "clockSkew">) {
  switch (row.type) {
    case "user": return <UserBubble item={row.item} previews={previews} />;
    case "text": return <div className="chat-row chat-row-text"><ChatText text={row.item.text} done={row.item.done} /></div>;
    case "notice": return <div className="chat-notice-line" data-level={row.item.level} data-testid="chat-feed-notice">{row.item.text}</div>;
    case "activity": return <ChatActivity items={row.items} live={running} />;
    case "question": return <div className="chat-row"><ChatQuestionCard item={row.item} ready={ready} onAnswer={onAnswer} /></div>;
    case "plan": return <div className="chat-row"><ChatPlanCard item={row.item} ready={ready} onDecide={onPlan} /></div>;
  }
}

export function ChatFeed({ items, running, ready, active, place, livePlace, emptyHint, previews, activity, compacting, turnStartedAt, clockSkew, background, onAnswer, onPlan }: Props) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const rows = useMemo(() => buildFeed(items), [items]);
  const lastItem = items[items.length - 1];
  const tail = lastItem && "text" in lastItem ? lastItem.text.length : 0;
  const { isAtBottom, scrollToBottom } = useAutoScroll(scroller, items.length * 1_000_000 + tail);
  const wasAtBottom = useRef(true);
  if (active) wasAtBottom.current = isAtBottom;
  const detached = useRef(false); // the reader left the end by useAutoScroll's own rule: a switch never snaps them back
  detached.current = !isAtBottom;
  useEffect(() => {
    if (active && wasAtBottom.current) scrollToBottom(); // E-19: back from another tab, at the bottom before
  }, [active, scrollToBottom]);
  const position = useRef<ReadingPosition>({ atEnd: true, anchor: null, offset: 0, top: 0 });
  const now = useRef({ active, place, livePlace }); // read by the scroll listener, which outlives a render
  now.current = { active, place, livePlace };
  const record = useRef((): void => {
    const el = scroller.current;
    const at = now.current;
    // Just moved (the browser may have reset the offset) and not yet restored: what the scroller says now is not the reader's position.
    if (at.livePlace && at.livePlace() !== at.place) return;
    const pos = el && at.active ? readPosition(el, detached.current) : null;
    if (pos) position.current = pos;
  }).current;
  useEffect(() => { // while active: on every scroll, and after the content changed
    const el = scroller.current;
    if (!el || !active) return undefined;
    el.addEventListener("scroll", record, { passive: true });
    return () => el.removeEventListener("scroll", record);
  }, [active, record]);
  useEffect(record); // after every render while active: the content may have moved the anchor
  const seen = useRef({ place, active });
  useLayoutEffect(() => { // the place changed or the feed is active again: put the reading position back
    const before = seen.current;
    seen.current = { place, active };
    const el = scroller.current;
    if (el && active && (before.place !== place || !before.active)) restorePosition(el, position.current);
  }, [place, active]);
  const lastRow = rows[rows.length - 1];
  // The one status line (R-7): while a turn runs or a compaction does, except while the turn waits for an answer to an inline card.
  const showWorking = (running || compacting === true) && (compacting === true || (lastRow?.type !== "question" && lastRow?.type !== "plan"));

  // The group whose step the status line names stays out of the feed (the block shows it); a card waiting for the user never counts, and without a status line nothing is hidden.
  const hiddenKey = showWorking ? [...rows].reverse().find((r) => r.type === "activity" && r.items.some((i) => (i.kind === "tool" && i.status === "running" && i.task === undefined && !CARD_TOOLS.has(i.name)) || (i.kind === "thinking" && !i.done)))?.key : undefined;

  return (
    <div className="chat-feed-wrap">
      <div ref={scroller} className="chat-feed [&>*]:shrink-0" data-testid="chat-feed" tabIndex={0} aria-label="Conversation">
        <div className="chat-column" data-testid="chat-column">
          {rows.length === 0 && <p className="chat-empty" data-testid="chat-empty">{emptyHint ?? "Ask Claude anything about this task."}</p>}
          {rows.map((r) => r.key === hiddenKey ? null : ( /* the running group is shown in the live block only (O-8) */
            <div key={r.key} data-row-key={r.key}>
              <Row row={r} running={running} ready={ready} previews={previews} onAnswer={onAnswer} onPlan={onPlan} />
            </div>
          ))}
        </div>
      </div>
      <ChatLiveBlock items={items} background={background} working={showWorking} step={showWorking ? liveStep(items, activity, compacting) : ""} turnStartedAt={turnStartedAt} clockSkew={clockSkew} />
      {!isAtBottom && (
        <button type="button" className="chat-jump" onClick={scrollToBottom} data-testid="chat-jump">
          <ArrowDown size={14} aria-hidden="true" />Jump to latest
        </button>
      )}
    </div>
  );
}
