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
  const completed = useRef<SendIntent | null>(null);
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
    if (state === "requesting" || state === "failed") completed.current = null;
    if (state === "failed" || (state === "idle" && intent.current?.expectedText === undefined)) drop();
  }

  function onDiscard() {
    if (currentScope.current !== scope) return;
    completed.current = null;
    drop();
  }

  function onText(spoken: string) {
    if (currentScope.current !== scope || !currentActive.current) return;
    const draftText = readText();
    const waiting = intent.current;
    if (waiting && (waiting.draftText !== draftText || waiting.attachmentIdentity !== attachmentIdentity)) drop();
    const next = insert(spoken);
    if (next === undefined) return;
    completed.current = { scope, draftText, attachmentIdentity, expectedText: next };
    if (intent.current) intent.current.expectedText = next;
  }

  useLayoutEffect(() => {
    // Once React has committed an idle capture, a normal Send sees the current draft.
    if (completed.current && (completed.current.scope !== scope || !active ||
        (capture.scope === scope && capture.state === "idle"))) completed.current = null;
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
    if (now !== "idle") return;
    // A completed transcription may have arrived before this click's render.
    // Keep the press, but never call the previous render's onSend with stale text.
    const arrived = completed.current?.scope === scope ? completed.current : null;
    if (arrived && active && canSendDictation && arrived.attachmentIdentity === attachmentIdentity) {
      intent.current = arrived;
      setQueued(true);
      return;
    }
    if (state === "idle" && !arrived && canSend) onSend();
  }

  return { finish, pending, available, send, onText, onStateChange, onDiscard };
}
