import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ClipboardEvent, type ReactNode } from "react";
import { ArrowUp } from "lucide-react";
import { DictationControl } from "./DictationControl";
import { useTabletScope } from "../../lib/tabletScope";
import { useEnterSends } from "./conversationMedia";

const MAX_FIELD_PX = 200;

/** The shared chat field. The caller alone owns commands, uploads and transport. */
export function ConversationComposer({ text, setText, canSend, sending, onSend, focusKey = 0, onPaste,
  actions, stop, before, attachments, menu, fieldId, maxLength, disabled = false, dictationScope, dictationActive = true }: {
  text:string; setText:(text:string) => void; canSend:boolean; sending:boolean; onSend:() => void;
  focusKey?:number; onPaste?:(event:ClipboardEvent<HTMLTextAreaElement>) => void;
  actions:ReactNode; stop?:ReactNode; before?:ReactNode; attachments?:ReactNode;
  menu?:{ controls:string; active:string; handle:(event:KeyboardEvent<HTMLTextAreaElement>) => void };
  fieldId?:string; maxLength?:number; disabled?:boolean; dictationScope?:string; dictationActive?:boolean;
}) {
  const area = useRef<HTMLTextAreaElement | null>(null);
  const dictationSelection = useRef<{ text: string; end: number } | null>(null);
  const insertedSelection = useRef<{ text: string; position: number } | null>(null);
  const rememberSelection = () => {
    const el = area.current;
    if (el) dictationSelection.current = { text: el.value, end: el.selectionEnd };
  };
  const insertDictation = (spoken: string) => {
    const el = area.current;
    if (!el) return;
    const value = el.value;
    const saved = dictationSelection.current;
    const start = saved?.text === value ? saved.end : value.length;
    const end = start;
    const before = value.slice(0, start);
    const after = value.slice(end);
    const inserted = (before && !/\s$/.test(before) ? " " : "") + spoken.trim() + (after && !/^\s/.test(after) ? " " : "");
    const next = before + inserted + after;
    if (maxLength !== undefined && next.length > maxLength) throw new Error("The message would be too long. Shorten it and retry inserting the recording.");
    insertedSelection.current = { text: next, position: start + inserted.length };
    setText(next);
  };
  const enterSends = useEnterSends();
  const tabletDensity = useTabletScope();
  useEffect(() => { if (focusKey > 0) area.current?.focus(); }, [focusKey]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    if (insertedSelection.current) {
      const selection = insertedSelection.current;
      insertedSelection.current = null;
      if (el.value === selection.text) el.setSelectionRange(selection.position, selection.position);
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_FIELD_PX)}px`;
  }, [text, tabletDensity]); // remeasure when the available width changes

  /** The composition itself is tracked: open between compositionstart and compositionend, and the commit Enter WebKit sends in the same event turn right after compositionend (isComposing already false). A bare key code 229 holds nothing back. */
  const comp = useRef({ open: false, justEnded: false });
  const resetComp = (): void => { comp.current.open = false; comp.current.justEnded = false; }; // a composition that lost its compositionend (blur, text set from code) must not hold Enter back
  const composing = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => e.nativeEvent.isComposing || comp.current.open || comp.current.justEnded;
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!e.nativeEvent.isComposing && e.keyCode !== 229) comp.current.open = false; // a plain key proves the composition is over
    if (menu && !composing(e)) {
      menu.handle(e);
      if (e.defaultPrevented) return;
    }
    if (e.key !== "Enter" || e.shiftKey || composing(e) || !enterSends) return;
    e.preventDefault();
    if (canSend) { resetComp(); onSend(); }
  };
  return <div className="chat-composer" data-testid={fieldId ?? "chat-composer"}>
    {before}
    <div className="chat-box">
      {attachments}
        <textarea
          ref={area}
          className="chat-input"
          rows={1} maxLength={maxLength} disabled={disabled}
          value={text}
          placeholder="Message Claude..."
          aria-label="Message Claude"
          aria-autocomplete="list"
          {...(menu ? { "aria-controls": menu.controls, "aria-activedescendant": menu.active } : {})}
          spellCheck={false}
          autoCorrect="off"
          enterKeyHint={enterSends ? "send" : "enter"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={resetComp}
          onCompositionStart={() => { comp.current.open = true; }}
          onCompositionEnd={() => { comp.current.open = false; comp.current.justEnded = true; setTimeout(() => { comp.current.justEnded = false; }, 0); }}
          onPaste={onPaste}
          data-testid={fieldId ? undefined : "chat-input"}
        />
      <div className="chat-bar">
        {actions}
        <div className="chat-actions-end">
          {stop}
          <DictationControl key={dictationScope} active={!disabled && dictationActive} onStart={rememberSelection} onText={insertDictation} />
            <button type="button" className="chat-send" disabled={!canSend} onClick={() => { resetComp(); onSend(); }} aria-label="Send" aria-busy={sending} data-testid={fieldId ? undefined : "chat-send"}><ArrowUp size={14} aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  </div>;
}
