/*
 * SwComposer — the chat's own message field (ChatComposer, unchanged and whole) in the
 * chat of a Shipwright 2.0 change. A send is `sw message`; what it answers or refuses is
 * shown in the chat's notice line, so a message `sw` comes to take during a run needs no
 * change here. Nothing is hidden: what `sw` cannot carry yet (pictures, slash commands,
 * a model or mode choice) is said in one sentence when used, and nothing is sent or lost.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { sendSwMessage, swChatKey } from "../../lib/swChatApi";
import { ConversationDock } from "../common/ConversationSurface";
import { ChatComposer } from "./ChatComposer";
import { ChatNotice } from "./ChatNotice";
import type { ImagePreviews } from "./chatImages";
import { useSwDraft } from "./useSwDraft";

export const SW_NO_PICTURES = "Shipwright 2.0 cannot take pictures yet, so nothing was sent: remove the picture to send the text alone.";
export const SW_NO_COMMANDS = "Shipwright 2.0 cannot run slash commands yet, so nothing was sent.";
export const SW_NO_MODEL = "Shipwright 2.0 cannot change the model yet; the change keeps its author's model.";
export const SW_NO_MODE = "Shipwright 2.0 cannot change the permission mode yet.";
/** A command name as the chat lists them, then a blank or nothing: a path like /src/a.ts is text. */
const COMMAND = /^\/[A-Za-z0-9][A-Za-z0-9_:.-]*(\s|$)/;

const none = (): void => undefined;

interface Props {
  taskId: string;
  active: boolean;
  previews: ImagePreviews;
}

export function SwComposer({ taskId, active, previews }: Props) {
  const qc = useQueryClient();
  const draft = useSwDraft(taskId, previews);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<{ level: "info" | "warn" | "error"; text: string } | null>(null);
  const busy = useRef(false);
  const cannot = (text: string): void => setSaid({ level: "warn", text });

  const send = async (): Promise<void> => {
    const submitted = draft.snapshot();
    if (busy.current) return;
    if (draft.paths().length > 0) return cannot(SW_NO_PICTURES);
    if (COMMAND.test(submitted.text)) return cannot(SW_NO_COMMANDS);
    if (!submitted.text.trim()) return;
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
      {said && <ChatNotice level={said.level} testId="sw-chat-said" onDismiss={() => setSaid(null)}>{said.text}</ChatNotice>}
      <ChatComposer
        draft={draft}
        meta={null}
        ready
        sending={sending}
        dictationScope={taskId}
        dictationActive={active}
        onSend={() => void send()}
        onStop={none}
        onCancelStart={none}
        onModel={(model) => { if (model !== null) cannot(SW_NO_MODEL); }}
        onMode={(mode) => { if (mode !== "default") cannot(SW_NO_MODE); }}
      />
    </ConversationDock>
  );
}
