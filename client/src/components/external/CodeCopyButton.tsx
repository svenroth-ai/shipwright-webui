/*
 * CodeCopyButton — copies the text of one fenced code block (FR-01.86, AC-11). Only the chat
 * renders it (through ChatMarkdownContext); a failure is shown, never swallowed.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { copyText } from "../../lib/clipboard";

const RESET_MS = 1800;

export function CodeCopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const run = async (): Promise<void> => {
    try {
      await copyText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), RESET_MS);
  };
  return (
    <button type="button" className="chat-code-copy" onClick={() => void run()} data-testid="chat-code-copy" data-state={state} aria-label="Copy code">
      {state === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span>{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}</span>
    </button>
  );
}
