/*
 * ChatOlder — the offer for older messages and the sections it brought in (FR-01.86).
 *
 * The sections stand above the conversation as their own block: activity groups never merge across that seam,
 * and they are memoised on their items only, so a streaming turn does not redraw them. Nothing in them runs or
 * waits for an answer.
 */
import { memo, useMemo } from "react";

import type { ChatItem } from "../../types/chatWire";
import { ChatRow } from "./ChatRows";
import { buildFeed } from "./chatGroups";
import type { ImagePreviews } from "./chatImages";
import type { OlderPages } from "./useOlderPages";

const NOTES: Partial<Record<OlderPages["status"], string>> = {
  failed: "Older messages could not be loaded.",
  nothing: "Nothing to show in this part.",
  changed: "The history changed, so older messages can no longer be shown.",
};

export function ChatOlderControl({ older }: { older: OlderPages }) {
  const { status, before } = older;
  if (before === null && status !== "changed" && status !== "nothing") return null;
  const note = NOTES[status];
  const loading = status === "loading";
  return (
    <div className="chat-older" data-testid="chat-older" data-older-control="" data-state={status}>
      {note && <p className="chat-older-note" role="status" data-testid="chat-older-note">{note}</p>}
      {before !== null && (
        <button type="button" className="chat-btn chat-older-btn" onClick={loading ? undefined : older.load} aria-disabled={loading || undefined} aria-busy={loading || undefined} data-testid="chat-older-button">
          {loading ? "Loading older messages..." : status === "failed" ? "Try again" : "Show older messages"}
        </button>
      )}
    </div>
  );
}

const noAnswer = (): void => undefined;

const OlderPage = memo(function OlderPage({ items, previews }: { items: ChatItem[]; previews: ImagePreviews }) {
  const rows = useMemo(() => buildFeed(items), [items]);
  return (
    <>
      {rows.map((r) => (
        <div key={r.key} data-row-key={r.key}>
          <ChatRow row={r} running={false} ready={false} previews={previews} onAnswer={noAnswer} onPlan={noAnswer} />
        </div>
      ))}
    </>
  );
});

export function ChatOlderSections({ pages, previews }: { pages: ChatItem[][]; previews: ImagePreviews }) {
  if (pages.length === 0) return null;
  return (
    <div data-testid="chat-older-section">
      {pages.map((items) => <OlderPage key={items[0]!.id} items={items} previews={previews} />)}
    </div>
  );
}
