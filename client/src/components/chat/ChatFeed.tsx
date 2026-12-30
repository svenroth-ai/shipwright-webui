import { ConversationFeed } from "../common/ConversationSurface";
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
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { ArrowDown } from "lucide-react";

import { useAutoScroll } from "../../hooks/useAutoScroll";
import type { ChatBackgroundTask, ChatItem } from "../../types/chatWire";
import { useActiveChatPlace } from "../external/chatSlot";
import { useStepStore, useStepValue } from "../external/stepDetailSlot";
import { CARD_TOOLS } from "./chatToolSummary";
import { FeedDetachContext } from "./ChatStep";
import { ChatLiveBlock } from "./ChatLiveBlock";
import { ChatOlderControl, ChatOlderSections } from "./ChatOlder";
import { ChatRow } from "./ChatRows";
import { ChatReadyContext } from "./ChatSentFiles";
import { buildFeed, pendingPermission } from "./chatGroups";
import { liveStep, waitsForCard } from "./chatLiveStep";
import type { ImagePreviews } from "./chatImages";
import type { OlderPages } from "./useOlderPages";
import { useOlderAnchor } from "./useOlderAnchor";
import { useEndOnShrink } from "./useEndOnShrink";
import { useOlderAutoLoad } from "./useOlderAutoLoad";

interface ReadingPosition { atEnd: boolean; anchor: string | null; offset: number; top: number }
const END_PX = 64;
const KEEP_PX = 24;

function savedPosition(key: string | undefined): ReadingPosition | null {
  if (!key) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(`assistant-chat-scroll:${key}`) ?? "null");
    if (!value || typeof value.atEnd !== "boolean" || (value.anchor !== null && typeof value.anchor !== "string") ||
        !Number.isFinite(value.offset) || !Number.isFinite(value.top)) return null;
    return value;
  } catch { return null; }
}
function rememberPosition(key: string | undefined, position: ReadingPosition): void {
  if (!key) return;
  try { sessionStorage.setItem(`assistant-chat-scroll:${key}`, JSON.stringify(position)); } catch { /* local reading position is optional */ }
}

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
  loading?: { text: string; id: string };
  ready: boolean;
  active: boolean;
  /** Where the pane is shown now ("home" or "mission"); a change restores the reading position. */
  place?: string;
  conversationScrollKey?: string;
  conversationWork?: React.ReactNode;
  /** The place right now. After a move the first render still carries the old `place`: nothing is recorded until they agree again. */
  livePlace?: () => string;
  /** What the empty conversation says; the default invites a first question (E-16). */
  emptyHint?: string;
  previews: ImagePreviews;
  /** The offer for older messages and what it brought in. */
  older?: OlderPages;
  /** What Claude Code says it is doing now; the status line shows it when no tool or thinking step is running. */
  activity?: string | null;
  /** Changes when content came that neither the number of items nor the last text shows. */
  revision?: string;
  /** Claude is compacting the conversation: the status line says so (R-6). */
  compacting?: boolean;
  /** The conversation was read from the session file and ends in a turn that was cut off. */
  interrupted?: boolean;
  /** The server's start of the running turn and the server's clock minus this page's (R-8). */
  turnStartedAt?: number;
  clockSkew?: number;
  /** Tasks the CLI lists as running in the background. */
  background?: ChatBackgroundTask[];
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onPlan: (id: string, decision: "approve" | "keep_planning") => void;
}

export function ChatFeed({ items, running, loading, ready, active, place, conversationScrollKey, conversationWork, livePlace, emptyHint, previews, older, activity, compacting, interrupted, turnStartedAt, clockSkew, background, revision, onAnswer, onPlan }: Props) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const rows = useMemo(() => buildFeed(items), [items]);
  const lastItem = items[items.length - 1];
  const tail = lastItem && "text" in lastItem ? lastItem.text.length : 0;
  const { isAtBottom, scrollToBottom, detach } = useAutoScroll(scroller, `${items.length * 1_000_000 + tail}:${rows.filter((r) => r.type === "sent").length}:${revision ?? ""}`, revision !== undefined); // sent files arrive after their step
  const wasAtBottom = useRef(true);
  if (active) wasAtBottom.current = isAtBottom;
  const detached = useRef(false); // the reader left the end by useAutoScroll's own rule: a switch never snaps them back
  detached.current = !isAtBottom;
  const leaveEnd = (): void => { detached.current = true; detach(); };
  useOlderAnchor(scroller, older, leaveEnd);
  useOlderAutoLoad(scroller, older);
  const steps = useStepStore();
  const selected = useStepValue(steps, (s) => s.selected);
  const stepPlace = useActiveChatPlace();
  // Selected from the running strip with the detail in the panel: the conversation stays as it is. A step the reader selected in a group they opened keeps its group.
  const stepBeside = useStepValue(steps, (s) => s.outside && s.available[stepPlace] === true);
  useEffect(() => steps.holdFeed(), [steps]); // a selection never outlives the conversation on screen
  const toEnd = useRef(scrollToBottom); // a new function on every render: the effect below runs only when the feed is active again
  toEnd.current = scrollToBottom;
  useEffect(() => {
    if (active && wasAtBottom.current && !detached.current) toEnd.current(); // E-19: back from another tab, at the bottom before
  }, [active]);
  const follows = useRef(false);
  follows.current = active && !detached.current;
  useEndOnShrink(scroller, () => follows.current, () => toEnd.current()); // the keyboard or a taller message field must not cover the last message
  const position = useRef<ReadingPosition>({ atEnd: true, anchor: null, offset: 0, top: 0 });
  const awaitingRestore = useRef(!!conversationScrollKey);
  useLayoutEffect(() => {
    if (!awaitingRestore.current || !ready || !active || !scroller.current || !rows.length) return;
    awaitingRestore.current = false;
    const saved = savedPosition(conversationScrollKey);
    if (!saved) return;
    position.current = saved;
    if (!saved.atEnd) { leaveEnd(); wasAtBottom.current = false; }
    restorePosition(scroller.current, saved);
  }, [ready, active, rows.length, conversationScrollKey]);
  const now = useRef({ active, place, livePlace }); // read by the scroll listener, which outlives a render
  now.current = { active, place, livePlace };
  const record = useRef((): void => {
    const el = scroller.current;
    const at = now.current;
    // Just moved (the browser may have reset the offset) and not yet restored: what the scroller says now is not the reader's position.
    if (at.livePlace && at.livePlace() !== at.place) return;
    const pos = el && at.active ? readPosition(el, detached.current) : null;
    if (pos && !awaitingRestore.current) { position.current = pos; rememberPosition(conversationScrollKey, pos); }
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
  // The one status line (R-7): while a turn runs or a compaction does, except while the turn waits for an answer to an inline card.
  const showWorking = !pendingPermission(items) && (!!loading || running || compacting === true) && (compacting === true || !waitsForCard(items));
  const centered = showWorking && loading?.id === "chat-connecting" && items.length === 0 && !older?.pages.length;

  // The group whose step the status line names stays out of the feed (the block shows it); a card waiting for the user never counts, and without a status line nothing is hidden.
  const hiddenKey = showWorking ? [...rows].reverse().find((r) => r.type === "activity" && r.items.some((i) => (i.kind === "tool" && i.status === "running" && i.task === undefined && !CARD_TOOLS.has(i.name)) || (i.kind === "thinking" && !i.done)) && (stepBeside || !r.items.some((i) => i.id === selected)))?.key : undefined;

  return (
    <FeedDetachContext.Provider value={leaveEnd}>
    <ChatReadyContext.Provider value={ready}>
    <ConversationFeed task scroller={scroller} live={<>
      {!isAtBottom && ( /* above the block of what runs now, never over it */
        <div className="chat-jump-anchor">
          <button type="button" className="chat-jump" onClick={scrollToBottom} data-testid="chat-jump">
            <ArrowDown size={14} aria-hidden="true" />Jump to latest
          </button>
        </div>
      )}
      <ChatLiveBlock items={items} background={background} working={showWorking} centered={centered} loadingId={loading?.id} step={showWorking ? loading?.text ?? liveStep(items, activity, compacting) : ""} turnStartedAt={turnStartedAt} clockSkew={clockSkew} />
    </>}>
          {older && <ChatOlderControl older={older} />}
          {older && <ChatOlderSections pages={older.pages} previews={previews} />}
          {!showWorking && rows.length === 0 && !older?.pages.length && <p className="chat-empty" data-testid="chat-empty">{emptyHint ?? "Ask Claude anything about this task."}</p>}
          {rows.map((r) => r.key === hiddenKey ? ( /* the running group is shown in the live block only (O-8); unseen, it still carries its selected step into the panel */
            r.type === "activity" && r.items.some((i) => i.id === selected) ? <div key={r.key} hidden><ChatRow row={r} running={running} ready={ready} previews={previews} onAnswer={onAnswer} onPlan={onPlan} /></div> : null
          ) : (
            <div key={r.key} data-row-key={r.key}>
              <ChatRow row={r} running={running} ready={ready} previews={previews} onAnswer={onAnswer} onPlan={onPlan} />
            </div>
          ))}
          {conversationWork}
          {interrupted && !running && <div className="chat-notice-line" data-testid="chat-turn-interrupted">This turn was interrupted</div>}
    </ConversationFeed>
    </ChatReadyContext.Provider>
    </FeedDetachContext.Provider>
  );
}
