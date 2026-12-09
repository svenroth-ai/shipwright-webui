/*
 * A menu entry that opens a dialog opens it after the menu has closed (FR-01.38).
 * Opened while the menu still holds the focus, the menu hands the focus back to
 * its button BEHIND the dialog, and the next Space or Enter opens the project
 * picker over the dialog by itself.
 *
 * Use: `later(open)` in the entry's onSelect, `onCloseAutoFocus` on the menu's
 * Content. This rests on Radix calling `onCloseAutoFocus` just before it focuses
 * the button; e2e/flows/117-board-desk.spec.ts guards that order in a browser.
 * A menu using it must not get an exit animation longer than FALLBACK_MS. Menu
 * entries that only navigate need none of this.
 */
import { useCallback, useEffect, useRef } from "react";

/** If the menu never reports that it closed, the choice must not be lost. */
const FALLBACK_MS = 500;

export function useDialogHandoff() {
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // a menu that is gone opens nothing later
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const later = useCallback((open: () => void) => {
    pending.current = open;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (pending.current !== open) return;
      pending.current = null;
      open();
    }, FALLBACK_MS);
  }, []);
  const onCloseAutoFocus = useCallback(() => {
    window.clearTimeout(timer.current);
    const open = pending.current;
    pending.current = null;
    // after the menu's own handler has focused its button
    if (open) queueMicrotask(open);
  }, []);
  return { later, onCloseAutoFocus };
}
