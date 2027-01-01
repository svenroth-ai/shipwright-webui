/*
 * ChatWaiting - what stands under a message that waits behind a running turn, or was taken back and not yet put
 * anywhere (FR-01.86): the waiting line with Edit and Remove, "Not sent" with Restore and Remove, and the quiet lines.
 * Muted like the waiting line, never an error colour; nothing animates.
 */
import { useContext, useEffect, useState } from "react";

import type { ChatItem } from "../../types/chatWire";
import { TakeBackContext } from "./useTakeBack";
import { QueuedTextContext } from "./swChat";

export const NO_ANSWER_AFTER_MS = 10_000;
export const NOTE_TEXT = {
  already_started: "Claude has already started on this message",
  unavailable: "Claude Code could not take this message back",
  busy: "This message is being restored",
} as const;

/** `textId`: the element with the message's text, which describes the two buttons. */
export function ChatWaiting({ item, textId }: { item: Extract<ChatItem, { kind: "user" }>; textId?: string }) {
  const api = useContext(TakeBackContext);
  const waitingText = useContext(QueuedTextContext);
  const [late, setLate] = useState(false);
  const asking = item.takingBack === true;
  useEffect(() => {
    if (!asking) { setLate(false); return; }
    const t = setTimeout(() => setLate(true), NO_ANSWER_AFTER_MS);
    return () => clearTimeout(t);
  }, [asking]);

  const kept = item.takenBack === "kept";
  const note = api?.noteFor(item) ?? null;
  const offered = api !== null && !item.remote && (kept || (item.queued === true && !api.unavailable));
  const button = (action: "edit" | "remove", label: string, testId: string) => (
    <button type="button" className="chat-msg-btn" disabled={!api?.ready || asking || api.asking(item.id)} aria-describedby={textId} onClick={(e) => api?.ask(item.id, action, e.detail === 0)} data-testid={testId}>{label}</button>
  );
  return (
    <>
      {kept && <div className="chat-queued" data-testid="chat-not-sent">Not sent</div>}
      {!kept && item.queued && <div className="chat-queued" data-testid="chat-queued">{asking ? "Taking it back..." : waitingText}</div>}
      {asking && late && <div className="chat-queued" data-testid="chat-take-back-late">Claude Code has not answered yet</div>}
      {note && <div className="chat-queued" role="status" data-testid="chat-take-back-note">{NOTE_TEXT[note]}</div>}
      {offered && (
        <div className="chat-msg-actions">
          {button("edit", kept ? "Restore" : "Edit", kept ? "chat-restore" : "chat-edit-waiting")}
          {button("remove", "Remove", "chat-remove-waiting")}
        </div>
      )}
    </>
  );
}
