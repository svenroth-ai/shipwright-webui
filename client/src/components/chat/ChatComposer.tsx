/*
 * ChatComposer — the message field (FR-01.86, AC-5..AC-8, E-8, E-14, E-21).
 *
 * Grows with its text up to a limit; Enter sends on every screen except a phone-sized touch one, where it breaks the
 * line and the Send button sends (O-4: a touch tablet sends like a keyboard). While a turn runs Stop is shown, and Send stays available as
 * soon as the field has content so a message can be queued. While the chat is starting the button is
 * disabled for the first 10 s, then reads "Cancel start" (ending a start discards the conversation).
 * Model and mode chips and the plus (image) button each drop out without blocking the conversation (E-21).
 * The shared composer offers opt-in dictation only when the selected provider is ready.
 */
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Loader2, Plus, Square, X } from "lucide-react";

import { ConversationComposer } from "../common/ConversationComposer";

import type { ChatCommand, ChatMeta, ChatMode } from "../../types/chatWire";
import { ChatCommandMenu, optionId } from "./ChatCommandMenu";
import { ChatChips, type ManagedChatChoices } from "./ChatChips";
import { ChatNotice } from "./ChatNotice";
import { IMAGE_ACCEPT } from "./chatImages";
import type { ChatDraft } from "./useChatDraft";
import { pickedText } from "./slashSuggest";
import { useSlashSuggest } from "./useSlashSuggest";


export const START_CANCEL_AFTER_MS = 10_000;
/** Of a 2.0 step the server says what Stop does: the step ended, ended after it, or how to stop the run. */
export const SW_COMPOSER_STOP = "Stop";
export const SW_COMPOSER_STOP_HINT = "Stop. The page then says what happens to the running step.";
/** The name of the button between the press and the step's end. */
export const SW_COMPOSER_STOPPING = "Stopping";


interface Props {
  draft: ChatDraft;
  creator?: boolean;
  conversation?: { assistantName: string; model?: string; choices?: ManagedChatChoices };
  dictationScope?: string;
  dictationActive?: boolean;
  meta: ChatMeta | null;
  /** The slash commands on offer (empty: no list is ever shown). */
  commands?: ChatCommand[];
  /** The snapshot of the current socket was applied AND the socket is open: gates the pills. */
  ready: boolean;
  /** Send and Enter act: also while the chat reconnects, where the send waits (S-a). Absent: the same as `ready`. */
  choicesLocked?: boolean;
  canSubmit?: boolean;
  /** A message is on its way and the server has not confirmed it yet. */
  sending: boolean;
  /** A change (from 0 on) puts the cursor into the field. */
  focusKey?: number;
  onSend: () => void;
  onStop: () => void;
  /** Stop of a 2.0 step was pressed and the step has not ended: the button says so and is not pressed twice. */
  stopPending?: boolean;
  /** Steps run on their own (a 2.0 change): the mode is shown, not chosen; the model is chosen as in any chat. */
  unattended?: boolean;
  organizationCreator?: boolean;
  onCancelStart: () => void;
  onModel: (model: string | null) => void;
  onMode: (mode: ChatMode) => void;
}

export function ChatComposer({ draft, unattended, organizationCreator=false, creator = false, conversation, choicesLocked = false, dictationScope, dictationActive, meta, commands = [], ready, canSubmit = ready, sending, focusKey = 0, onSend, onStop, stopPending = false, onCancelStart, onModel, onMode }: Props) {
  const files = useRef<HTMLInputElement | null>(null);
  const status = meta?.status ?? "idle";
  const running = status === "running";
  const starting = status === "starting";
  const [canCancelStart, setCanCancelStart] = useState(false);

  useEffect(() => {
    if (!starting) { setCanCancelStart(false); return; }
    const t = setTimeout(() => setCanCancelStart(true), START_CANCEL_AFTER_MS);
    return () => clearTimeout(t);
  }, [starting]);

  const hasContent = draft.text.trim() !== "" || draft.paths().length > 0;
  const canSendDictation = canSubmit && !sending && !draft.uploading;
  const canSend = canSendDictation && hasContent;
  const showStop = running || starting;

  const listId = `${useId()}-cmds`;
  const mediaEnabled = !organizationCreator && (!conversation || (!!conversation.choices && conversation.choices.modes.includes("default") && conversation.choices.selection.mode!=="dontAsk"));
  const slash = useSlashSuggest(draft.text, mediaEnabled ? commands : []);
  const pick = (command:ChatCommand) => {
    draft.setText(pickedText(command));
    files.current?.closest(".chat-box")?.querySelector("textarea")?.focus();
  };
  const handle = (e:KeyboardEvent<HTMLTextAreaElement>) => {
      const chosen = slash.matches[slash.active];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); slash.move(e.key === "ArrowDown" ? 1 : -1); return; }
      if ((e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) && chosen) { e.preventDefault(); pick(chosen); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); slash.dismiss(); return; }
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const images = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0 || !mediaEnabled) return;
    e.preventDefault();
    draft.addFiles(images);
  };

  return <ConversationComposer text={draft.text} setText={draft.setText} canSend={canSend} canSendDictation={canSendDictation} sending={sending}
    attachmentIdentity={JSON.stringify(draft.attachments.map(({key,path}) => [key,path]))}
    focusKey={focusKey} dictationScope={dictationScope} dictationActive={dictationActive} onSend={onSend} onPaste={onPaste} placeholder={conversation ? `Message ${conversation.assistantName}` : undefined} maxLength={conversation ? 32000 : undefined} fieldId={creator ? "creator-composer" : undefined}
    menu={slash.open ? { controls:listId, active:optionId(listId,slash.active), handle } : undefined}
    before={<>
      {draft.imageError && <ChatNotice level="warn" onDismiss={draft.dismissImageError} testId="chat-image-error">{draft.imageError}</ChatNotice>}
      {slash.open && <ChatCommandMenu id={listId} matches={slash.matches} active={slash.active} onPick={pick} />}
    </>}
    attachments={<>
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
    </>}
    actions={<>{mediaEnabled && <>
          <input ref={files} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { draft.addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} data-testid="chat-file-input" />
          <button type="button" className="chat-icon-btn" onClick={() => files.current?.click()} aria-label="Add an image" data-testid="chat-attach"><Plus size={16} aria-hidden="true" /></button>
      </>}
      {conversation && !conversation.choices ? <span className="chat-pill" aria-label="Assistant model">{conversation.model || meta?.model || "Assistant model"}</span> :
        <ChatChips organizationCreator={organizationCreator} unattended={unattended} managed={conversation?.choices} meta={meta} disabled={!ready || running || starting || !!conversation && (choicesLocked || sending)} onModel={onModel} onMode={onMode} />}
    </>}
    stop={<>
            {showStop && (
              <button
                type="button"
                className="chat-stop"
                onClick={starting ? onCancelStart : onStop}
                disabled={stopPending || (starting && !canCancelStart)}
                aria-busy={stopPending || undefined}
                aria-label={starting ? (canCancelStart ? "Cancel start" : "Starting") : stopPending ? SW_COMPOSER_STOPPING : unattended ? SW_COMPOSER_STOP : "Stop"}
                title={starting ? "Ending a start discards the conversation held by the server" : unattended ? SW_COMPOSER_STOP_HINT : "Stop"}
                data-testid="chat-stop"
              >
                {starting && canCancelStart ? <span className="chat-stop-text">Cancel start</span> : stopPending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}
              </button>
            )}
    </>} />;
}
