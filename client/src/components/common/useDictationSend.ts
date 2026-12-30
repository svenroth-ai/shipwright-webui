import { useLayoutEffect, useRef, useState } from "react";
import type { DictationCaptureHandle, DictationState } from "./DictationControl";

interface SendIntent {
  scope?: string;
  draftText: string;
  attachmentIdentity?: string;
  expectedText?: string;
}

/** Finish capture first, then submit only after the complete draft has committed. */
export function useDictationSend({ scope, active, canSend, canSendDictation, text, attachmentIdentity, readText, onSend, insert }: {
  scope?: string;
  active: boolean;
  canSend: boolean;
  canSendDictation: boolean;
  text: string;
  attachmentIdentity?: string;
  readText: () => string;
  onSend: () => void;
  insert: (spoken: string) => string | undefined;
}) {
  const finish = useRef<DictationCaptureHandle>(null);
  const [capture, setCapture] = useState<{ scope?: string; state: DictationState }>({ scope, state: "idle" });
  const liveCapture = useRef(capture);
  const intent = useRef<SendIntent | null>(null);
  const [queued, setQueued] = useState(false);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const currentActive = useRef(active);
  currentActive.current = active;

  function drop() {
    intent.current = null;
    setQueued(false);
  }

  function onStateChange(state: DictationState) {
    if (currentScope.current !== scope) return;
    const next = { scope, state };
    liveCapture.current = next;
    setCapture(next);
    if (state === "failed" || (state === "idle" && intent.current?.expectedText === undefined)) drop();
  }

  function onText(spoken: string) {
    if (currentScope.current !== scope || !currentActive.current) return;
    const waiting = intent.current;
    if (waiting && (waiting.draftText !== readText() || waiting.attachmentIdentity !== attachmentIdentity)) drop();
    const next = insert(spoken);
    if (intent.current && next !== undefined) intent.current.expectedText = next;
  }

  useLayoutEffect(() => {
    const waiting = intent.current;
    if (!waiting) return;
    if (waiting.scope !== scope || !active || !canSendDictation || waiting.attachmentIdentity !== attachmentIdentity ||
        (waiting.expectedText === undefined && waiting.draftText !== text)) {
      drop();
      return;
    }
    if (waiting.expectedText === undefined || capture.state !== "idle") return;
    // A changed draft or an unavailable transport must never send a partial message.
    drop();
    if (canSend && text === waiting.expectedText) onSend();
  });

  const state = capture.scope === scope ? capture.state : "idle";
  const pending = queued && intent.current?.scope === scope;
  const transcribing = state === "recording" || state === "processing";
  const available = !pending && (transcribing ? active && canSendDictation : state === "idle" && canSend);

  function send() {
    if (intent.current) return;
    const now = liveCapture.current.scope === scope ? liveCapture.current.state : "idle";
    if (now === "recording" || now === "processing") {
      if (!active || !canSendDictation) return;
      intent.current = { scope, draftText: readText(), attachmentIdentity };
      setQueued(true);
      if (now === "recording") finish.current?.stop();
      return;
    }
    if (now === "idle" && canSend) onSend();
  }

  return { finish, pending, available, send, onText, onStateChange };
}
