/*
 * A menu entry that opens a dialog opens it after the menu has closed (FR-01.38).
 * Opened while the menu still holds the focus, the menu hands the focus back to
 * its button BEHIND the dialog, and the next Space or Enter opens the project
 * picker over the dialog by itself.
 *
 * Use: `later(open)` in the entry's onSelect, `onCloseAutoFocus` on the menu's
 * Content. This rests on Radix calling `onCloseAutoFocus` just before it focuses
 * the button; e2e/flows/117-board-desk.spec.ts guards that order in a browser.
 */
import { useCallback, useRef } from "react";

export function useDialogHandoff() {
  const pending = useRef<(() => void) | null>(null);
  const later = useCallback((open: () => void) => {
    pending.current = open;
  }, []);
  const onCloseAutoFocus = useCallback(() => {
    const open = pending.current;
    pending.current = null;
    // after the menu's own handler has focused its button
    if (open) queueMicrotask(open);
  }, []);
  return { later, onCloseAutoFocus };
}
