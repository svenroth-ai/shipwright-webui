/*
 * ChatText — one reply of Claude as Markdown (FR-01.86, AC-2, E-15, E-16).
 *
 * A finished reply is memoised. One still streaming is re-parsed at most every 200 ms and its final
 * state is rendered the moment it is done; Mermaid is only drawn for finished replies (while
 * streaming the fence is shown as plain code, so a half-received diagram never errors). The chat
 * context switches on the block-level copy button and keeps images from being fetched.
 */
import { memo, useEffect, useRef, useState } from "react";

import { ChatMarkdownContext, MarkdownText } from "../external/MarkdownText";

export const STREAM_RENDER_MS = 200;

export function useThrottledText(text: string, done: boolean, ms: number = STREAM_RENDER_MS): string {
  const [shown, setShown] = useState(text);
  const last = useRef(0);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    if (done) { setShown(text); return; }
    const wait = ms - (Date.now() - last.current);
    if (wait <= 0) { last.current = Date.now(); setShown(text); return; }
    const t = setTimeout(() => { last.current = Date.now(); setShown(latest.current); }, wait);
    return () => clearTimeout(t);
  }, [text, done, ms]);
  return done ? text : shown;
}

/** While streaming, a mermaid fence is shown as plain code. */
export function withoutMermaid(text: string): string {
  return text.split("```mermaid").join("```text").split("~~~mermaid").join("~~~text");
}

export const ChatText = memo(function ChatText({ text, done }: { text: string; done: boolean }) {
  const shown = useThrottledText(text, done);
  return (
    <ChatMarkdownContext.Provider value={true}>
      <div className="chat-text" data-testid="chat-text" data-streaming={done ? undefined : ""}>
        <MarkdownText text={done ? shown : withoutMermaid(shown)} />
      </div>
    </ChatMarkdownContext.Provider>
  );
});
