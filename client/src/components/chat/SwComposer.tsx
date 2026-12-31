/*
 * SwComposer — the chat's own message field (ChatComposer, unchanged) in the chat of a
 * Shipwright 2.0 change. A send is `sw message`; what it answers or refuses is shown in
 * the chat's notice line. Dictation is the composer's own.
 *
 * No session stands behind the change, so the composer is given what drops the rest: a
 * conversation without choices (no slash list, no pictures, no model or mode menu; its
 * model label is hidden in chat.css) and no meta (no Stop).
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { sendSwMessage, swChatKey } from "../../lib/swChatApi";
import { ConversationDock } from "../common/ConversationSurface";
import { ChatComposer } from "./ChatComposer";
import { ChatNotice } from "./ChatNotice";
import type { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

const none = (): void => undefined;

interface Props {
  taskId: string;
  /** "Claude" or "Codex". */
  client: string;
  /** Why no message can be given now. */
  locked?: string;
  active: boolean;
  previews: ImagePreviews;
}

export function SwComposer({ taskId, client, locked, active, previews }: Props) {
  const qc = useQueryClient();
  const draft = useChatDraft(taskId, previews);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<{ level: "info" | "error"; text: string } | null>(null);
  const busy = useRef(false);
  // Once a run works, what was said about the last message is history.
  useEffect(() => { if (locked) setSaid(null); }, [locked]);

  const send = async (): Promise<void> => {
    const submitted = draft.snapshot();
    if (busy.current || locked || !submitted.text.trim()) return;
    busy.current = true;
    setSending(true);
    setSaid(null);
    try {
      const sentence = await sendSwMessage(taskId, submitted.text);
      draft.consume(submitted);
      if (sentence) setSaid({ level: "info", text: sentence });
      void qc.invalidateQueries({ queryKey: swChatKey(taskId) });
    } catch (err) {
      // The text stays in the field.
      setSaid({ level: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return (
    <ConversationDock task>
      {locked && <ChatNotice testId="sw-chat-locked">{locked}</ChatNotice>}
      {said && <ChatNotice level={said.level} testId="sw-chat-said" onDismiss={() => setSaid(null)}>{said.text}</ChatNotice>}
      <fieldset className="sw-composer m-0 min-w-0 border-0 p-0" disabled={Boolean(locked)}>
        <ChatComposer
          draft={draft}
          conversation={{ assistantName: client }}
          meta={null}
          ready
          canSubmit={!locked}
          sending={sending}
          dictationScope={taskId}
          dictationActive={active && !locked}
          onSend={() => void send()}
          onStop={none}
          onCancelStart={none}
          onModel={none}
          onMode={none}
        />
      </fieldset>
    </ConversationDock>
  );
}
