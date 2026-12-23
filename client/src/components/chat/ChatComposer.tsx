/*
 * ChatComposer — the message field (FR-01.86, AC-5..AC-8, E-8, E-14, E-21).
 *
 * Grows with its text up to a limit; Enter sends on every screen except a phone-sized touch one, where it breaks the
 * line and the Send button sends (O-4: a touch tablet sends like a keyboard). While a turn runs Stop is shown, and Send stays available as
 * soon as the field has content so a message can be queued. While the chat is starting the button is
 * disabled for the first 10 s, then reads "Cancel start" (ending a start discards the conversation).
 * Model and mode chips and the plus (image) button each drop out without blocking the conversation (E-21).
 * There is no microphone (unit 2: removed with its hook, notice and styles).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, Plus, Square, X } from "lucide-react";

import { useIosFocusZoomGuard } from "../../lib/iosViewport";
import { useTabletScope } from "../../lib/tabletScope";
import type { ChatCommand, ChatMeta, ChatMode } from "../../types/chatWire";
import { ChatCommandMenu, optionId } from "./ChatCommandMenu";
import { ChatChips } from "./ChatChips";
import { ChatNotice } from "./ChatNotice";
import { IMAGE_ACCEPT } from "./chatImages";
import type { ChatDraft } from "./useChatDraft";
import { pickedText } from "./slashSuggest";
import { useSlashSuggest } from "./useSlashSuggest";
import { useEnterSends } from "./useMediaQuery";

export const START_CANCEL_AFTER_MS = 10_000;
const MAX_FIELD_PX = 200;

interface Props {
  draft: ChatDraft;
  meta: ChatMeta | null;
  /** The slash commands on offer (empty: no list is ever shown). */
  commands?: ChatCommand[];
  /** The snapshot of the current socket was applied AND the socket is open: gates the pills. */
  ready: boolean;
  /** Send and Enter act: also while the chat reconnects, where the send waits (S-a). Absent: the same as `ready`. */
  canSubmit?: boolean;
  /** A message is on its way and the server has not confirmed it yet. */
  sending: boolean;
  /** A change (from 0 on) puts the cursor into the field. */
  focusKey?: number;
  onSend: () => void;
  onStop: () => void;
  onCancelStart: () => void;
  onModel: (model: string | null) => void;
  onMode: (mode: ChatMode) => void;
}

export function ChatComposer({ draft, meta, commands = [], ready, canSubmit = ready, sending, focusKey = 0, onSend, onStop, onCancelStart, onModel, onMode }: Props) {
  const area = useRef<HTMLTextAreaElement | null>(null);
  const files = useRef<HTMLInputElement | null>(null);
  const enterSends = useEnterSends();
  const zoomGuard = useIosFocusZoomGuard(); // the field is 14px on a tablet (styles/touch-tablet.css)
  const tabletDensity = useTabletScope();
  const status = meta?.status ?? "idle";
  const running = status === "running";
  const starting = status === "starting";
  const [canCancelStart, setCanCancelStart] = useState(false);

  useEffect(() => {
    if (!starting) { setCanCancelStart(false); return; }
    const t = setTimeout(() => setCanCancelStart(true), START_CANCEL_AFTER_MS);
    return () => clearTimeout(t);
  }, [starting]);

  useEffect(() => { if (focusKey > 0) area.current?.focus(); }, [focusKey]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_FIELD_PX)}px`;
  }, [draft.text, tabletDensity]); // the font is 14px in the tablet scope and 16px outside it

  const hasContent = draft.text.trim() !== "" || draft.paths().length > 0;
  const canSend = canSubmit && !sending && !draft.uploading && hasContent;
  const showStop = running || starting;

  const listId = `${useId()}-cmds`;
  const slash = useSlashSuggest(draft.text, commands);
  /** The composition itself is tracked: open between compositionstart and compositionend, and the commit Enter WebKit sends in the same event turn right after compositionend (isComposing already false). A bare key code 229 holds nothing back. */
  const comp = useRef({ open: false, justEnded: false });
  const resetComp = (): void => { comp.current.open = false; comp.current.justEnded = false; }; // a composition that lost its compositionend (blur, text set from code) must not hold Enter back
  const pick = (c: ChatCommand): void => {
    resetComp();
    draft.setText(pickedText(c));
    area.current?.focus();
  };

  const composing = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => e.nativeEvent.isComposing || comp.current.open || comp.current.justEnded;
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!e.nativeEvent.isComposing && e.keyCode !== 229) comp.current.open = false; // a plain key proves the composition is over
    // The list's keys come first, on every kind of pointer, and never while the input method is composing (E-14).
    if (slash.open && !composing(e)) {
      const chosen = slash.matches[slash.active];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); slash.move(e.key === "ArrowDown" ? 1 : -1); return; }
      if ((e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) && chosen) { e.preventDefault(); pick(chosen); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); slash.dismiss(); return; }
    }
    if (e.key !== "Enter" || e.shiftKey || composing(e) || !enterSends) return;
    e.preventDefault();
    if (canSend) { resetComp(); onSend(); }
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
      {slash.open && <ChatCommandMenu id={listId} matches={slash.matches} active={slash.active} onPick={pick} />}
      <div className="chat-box">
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
        <textarea
          ref={area}
          className="chat-input"
          rows={1}
          value={draft.text}
          placeholder="Message Claude..."
          aria-label="Message Claude"
          aria-autocomplete="list"
          {...(slash.open ? { "aria-controls": listId, "aria-activedescendant": optionId(listId, slash.active) } : {})}
          spellCheck={false}
          autoCorrect="off"
          enterKeyHint={enterSends ? "send" : "enter"}
          onChange={(e) => draft.setText(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={zoomGuard.onFocus}
          onBlur={() => { resetComp(); zoomGuard.onBlur(); }}
          onCompositionStart={() => { comp.current.open = true; }}
          onCompositionEnd={() => { comp.current.open = false; comp.current.justEnded = true; setTimeout(() => { comp.current.justEnded = false; }, 0); }}
          onPaste={onPaste}
          data-testid="chat-input"
        />
        <div className="chat-bar">
          <input ref={files} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { draft.addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} data-testid="chat-file-input" />
          <button type="button" className="chat-icon-btn" onClick={() => files.current?.click()} aria-label="Add an image" data-testid="chat-attach"><Plus size={16} aria-hidden="true" /></button>
          <ChatChips meta={meta} disabled={!ready || running || starting} onModel={onModel} onMode={onMode} />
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
            <button type="button" className="chat-send" disabled={!canSend} onClick={() => { resetComp(); onSend(); }} aria-label="Send" aria-busy={sending} data-testid="chat-send"><ArrowUp size={14} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
