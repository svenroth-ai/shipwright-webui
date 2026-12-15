/*
 * A dialog opened by state (not by a Radix Trigger) must give focus back to the control that opened it
 * when it closes, whether by Escape, Close or Save (FR-01.38, WCAG 2.4.3). Radix returns focus only to
 * its own Trigger, so without this focus falls to <body> and the keyboard user starts again at the top.
 *
 * The opener is read in the render that opens the dialog: later is too late, because a field with
 * `autoFocus` has already taken focus when Radix runs its own open handler. Spread `onCloseAutoFocus`
 * onto Dialog.Content. An opener that has left the page gets no focus. Same idea as Sheet's own return.
 * (components/common/useReturnFocus.ts is the other flavour: for dialogs that mount only when open.)
 */
import { useCallback, useRef } from "react";

/** A menu item that opens the dialog unmounts with its menu: the control to return to is the menu's trigger. */
function menuTriggerOf(el: HTMLElement): HTMLElement {
  let at = el;
  // a submenu item resolves to its SubTrigger, which leaves with the outer menu: climb to the outermost trigger
  for (let i = 0; i < 4; i++) {
    const id = at.closest("[role=menu]")?.getAttribute("aria-labelledby");
    const trigger = id ? document.getElementById(id) : null;
    if (!trigger) break;
    at = trigger;
  }
  return at;
}

export function useOpenerFocusReturn(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) {
    const el = typeof document === "undefined" ? null : document.activeElement;
    opener.current = el instanceof HTMLElement && el !== document.body ? menuTriggerOf(el) : null;
  }
  wasOpen.current = open;
  const onCloseAutoFocus = useCallback((e: Event) => {
    const el = opener.current;
    opener.current = null;
    if (e.defaultPrevented || !el?.isConnected) return;
    e.preventDefault();
    el.focus();
  }, []);
  return { onCloseAutoFocus };
}
