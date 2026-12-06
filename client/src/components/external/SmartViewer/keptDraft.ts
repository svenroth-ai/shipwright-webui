/*
 * keptDraft — a copy of an unsaved plain-text draft in the tab's session
 * storage (FR-01.81). The dialog's own state is lost when the page under it
 * goes away (back navigation, a failed page refresh, a reload); the copy is
 * offered back the next time the same file is opened. It is removed when the
 * file is saved, when the operator closes the editor, and when the draft is
 * back to the file's own text. Storage that refuses is ignored.
 */
import { useEffect } from "react";

const PREFIX = "editor-draft:";

/** The browser asks before a reload or a closed tab while `active`. */
export function useUnloadPrompt(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

export function readDraft(key: string | undefined): string | null {
  if (!key) return null;
  try {
    return window.sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

/** `null` removes the copy. */
export function keepDraftCopy(key: string | undefined, draft: string | null): void {
  if (!key) return;
  try {
    if (draft === null) window.sessionStorage.removeItem(PREFIX + key);
    else window.sessionStorage.setItem(PREFIX + key, draft);
  } catch {
    /* the draft then lives in the dialog only */
  }
}
