/*
 * ChatComposer — the message field (FR-01.86, AC-5..AC-8, E-8, E-14, E-21).
 *
 * Grows with its text up to a limit; Enter sends with a mouse and keyboard, inserts a line break on a
 * touch device (the Send button sends). While a turn runs Stop is shown, and Send stays available as
 * soon as the field has content so a message can be queued. While the chat is starting the button is
 * disabled for the first 10 s, then reads "Cancel start" (ending a start discards the conversation).
 * Model and mode chips, the plus (image) button and the microphone each drop out without blocking
 * the conversation (E-21).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, Mic, Plus, Square, X } from "lucide-react";

import type { ChatCommand, ChatMeta, ChatMode } from "../../types/chatWire";
import { ChatCommandMenu, optionId } from "./ChatCommandMenu";
import { ChatChips } from "./ChatChips";
import { ChatNotice } from "./ChatNotice";
import { IMAGE_ACCEPT } from "./chatImages";
import type { ChatDraft } from "./useChatDraft";
import { pickedText } from "./slashSuggest";
import { useChatSpeech, type SpeechEnv } from "./useChatSpeech";
import { useSlashSuggest } from "./useSlashSuggest";

export const START_CANCEL_AFTER_MS = 10_000;
const MAX_FIELD_PX = 200;

interface Props {
  draft: ChatDraft;
  meta: ChatMeta | null;
  /** The slash commands on offer (empty: no list is ever shown). */
  commands?: ChatCommand[];
  /** The snapshot of the current socket was applied AND the socket is open. */
  ready: boolean;
  /** A message is on its way and the server has not confirmed it yet. */
  sending: boolean;
  onSend: () => void;
  onStop: () => void;
  onCancelStart: () => void;
  onModel: (model: string | null) => void;
  onMode: (mode: ChatMode) => void;
  speechEnv?: SpeechEnv;
}

function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(pointer: coarse)");
    const on = (): void => setCoarse(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return coarse;
}

export function ChatComposer({ draft, meta, commands = [], ready, sending, onSend, onStop, onCancelStart, onModel, onMode, speechEnv }: Props) {
  const area = useRef<HTMLTextAreaElement | null>(null);
  const files = useRef<HTMLInputElement | null>(null);
  const coarse = useCoarsePointer();
  const status = meta?.status ?? "idle";
  const running = status === "running";
  const starting = status === "starting";
  const speech = useChatSpeech((t) => draft.setText((prev) => (prev === "" ? t : `${prev} ${t}`)), speechEnv);
  const [canCancelStart, setCanCancelStart] = useState(false);

  useEffect(() => {
    if (!starting) { setCanCancelStart(false); return; }
    const t = setTimeout(() => setCanCancelStart(true), START_CANCEL_AFTER_MS);
    return () => clearTimeout(t);
  }, [starting]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_FIELD_PX)}px`;
  }, [draft.text]);

  const hasContent = draft.text.trim() !== "" || draft.paths().length > 0;
  const canSend = ready && !sending && !draft.uploading && hasContent;
  const showStop = running || starting;

  const listId = `${useId()}-cmds`;
  const slash = useSlashSuggest(draft.text, commands);
  const pick = (c: ChatCommand): void => {
    draft.setText(pickedText(c));
    area.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    // The list's keys come first, on every kind of pointer, and never while the input method is composing (E-14).
    if (slash.open && !e.nativeEvent.isComposing) {
      const chosen = slash.matches[slash.active];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); slash.move(e.key === "ArrowDown" ? 1 : -1); return; }
      if ((e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) && chosen) { e.preventDefault(); pick(chosen); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); slash.dismiss(); return; }
    }
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || coarse) return;
    e.preventDefault();
    if (canSend) onSend();
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const images = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;
    e.preventDefault();
    draft.addFiles(images);
  };

  return (
    <div className="chat-composer" data-testid="chat-composer">
      {draft.imageError && <ChatNotice level="warn" onDismiss={draft.dismissImageError} testId="chat-image-error">{draft.imageError}</ChatNotice>}
      {speech.blocked && <ChatNotice level="warn" onDismiss={speech.dismissBlocked} testId="chat-mic-blocked">The microphone is blocked for this page. Allow it in the browser's site settings to dictate.</ChatNotice>}
      {speech.noteOpen && (
        <ChatNotice action={{ label: "Start dictation", onClick: speech.confirmNote, testId: "chat-mic-note-ok" }} onDismiss={speech.cancelNote} testId="chat-mic-note">
          Dictation uses your browser's speech recognition. The browser sends the audio to its vendor to turn it into text.
        </ChatNotice>
      )}
      {slash.open && <ChatCommandMenu id={listId} matches={slash.matches} active={slash.active} onPick={pick} />}
      <div className="chat-box" data-listening={speech.listening ? "" : undefined}>
        {draft.attachments.length > 0 && (
          <div className="chat-thumbs" data-testid="chat-thumbs">
            {draft.attachments.map((a) => (
              <div key={a.key} className="chat-thumb-wrap" data-uploading={a.path === null ? "" : undefined}>
                {a.url ? <img className="chat-thumb" src={a.url} alt={a.name} /> : <span className="chat-thumb chat-thumb-none">{a.name}</span>}
                <button type="button" className="chat-thumb-x" onClick={() => draft.remove(a.key)} aria-label={`Remove ${a.name}`} data-testid="chat-thumb-remove"><span><X size={12} aria-hidden="true" /></span></button>
              </div>
            ))}
          </div>
        )}
        <div className="chat-field">
          <textarea
            ref={area}
            className="chat-input"
            rows={1}
            value={draft.text}
            placeholder="Message Claude..."
            aria-label="Message Claude"
            {...(slash.open ? { role: "combobox", "aria-expanded": true, "aria-controls": listId, "aria-activedescendant": optionId(listId, slash.active), "aria-autocomplete": "list" as const } : {})}
            enterKeyHint={coarse ? "enter" : "send"}
            onChange={(e) => draft.setText(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            data-testid="chat-input"
          />
          <div className="chat-actions-end">
            {showStop && (
              <button
                type="button"
                className="chat-stop"
                onClick={starting ? onCancelStart : onStop}
                disabled={starting && !canCancelStart}
                aria-label={starting ? (canCancelStart ? "Cancel start" : "Starting") : "Stop"}
                title={starting ? "Ending a start discards the conversation held by the server" : "Stop"}
                data-testid="chat-stop"
              >
                {starting && canCancelStart ? <span className="chat-stop-text">Cancel start</span> : <Square size={14} aria-hidden="true" />}
              </button>
            )}
            <button type="button" className="chat-send" disabled={!canSend} onClick={onSend} aria-label="Send" aria-busy={sending} data-testid="chat-send"><ArrowUp size={16} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="chat-bar">
          <input ref={files} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { draft.addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} data-testid="chat-file-input" />
          <button type="button" className="chat-icon-btn" onClick={() => files.current?.click()} aria-label="Add an image" data-testid="chat-attach"><Plus size={16} aria-hidden="true" /></button>
          {speech.supported && (
            <button type="button" className="chat-icon-btn" data-active={speech.listening ? "" : undefined} onClick={speech.toggle} aria-label={speech.listening ? "Stop dictation" : "Dictate"} aria-pressed={speech.listening} data-testid="chat-mic"><Mic size={16} aria-hidden="true" /></button>
          )}
          <ChatChips meta={meta} disabled={!ready || running || starting} onModel={onModel} onMode={onMode} />
        </div>
      </div>
    </div>
  );
}
