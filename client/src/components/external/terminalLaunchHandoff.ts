/*
 * terminalLaunchHandoff - hands a launch's command strings to the TaskDetail page through sessionStorage, whose mount effect
 * dispatches them into the terminal (ADR-068-A1); without sessionStorage (privacy mode) the command lands in the clipboard instead.
 * A chat answer has no commands and never reaches this (FR-01.86 unit 3).
 */
import type { CopyCommandForms } from "../../lib/externalApi";

/** True when the clipboard fallback was used. */
export async function handOffToTaskPage(taskId: string, commands: CopyCommandForms, resume: boolean, pick: (c: CopyCommandForms) => string): Promise<boolean> {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(`webui:pending-auto-launch:${taskId}`, JSON.stringify({ commands, resume, ts: Date.now() }));
    }
    return false;
  } catch {
    try {
      await writeClipboard(pick(commands));
      return true;
    } catch {
      return false; // best effort
    }
  }
}

async function writeClipboard(text: string): Promise<void> {
  // ADR-067 regression note: when launch fires from inside the
  // embedded-terminal pane, focus can briefly leave the document during
  // React's pending-state re-render → `clipboard.writeText` rejects
  // with NotAllowedError. Catch + fall back so the command still lands
  // in the clipboard.
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (err) {
      console.warn("clipboard.writeText failed, falling back to textarea:", err);
      // fall through
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    const ok = document.execCommand("copy");
    if (!ok) throw new Error("execCommand('copy') returned false");
  } finally {
    document.body.removeChild(textarea);
  }
}
