/*
 * useOlderAnchor — the message the user looks at stays where it is when an older section is put above it
 * (FR-01.86). The first row in view is measured right before the section is committed and the scroll position
 * is corrected by the measured difference in a layout effect, before the paint. When the offer disappears and
 * the control had the focus, the focus goes to the first loaded row.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";

import type { OlderPages } from "./useOlderPages";

interface Anchor { row: HTMLElement | null; top: number; focused: boolean }

export function useOlderAnchor(scroller: RefObject<HTMLElement | null>, older: OlderPages | undefined, detach: () => void): void {
  const anchor = useRef<Anchor | null>(null);
  if (older) {
    older.beforeCommit.current = () => {
      const el = scroller.current;
      if (!el) return;
      const edge = el.getBoundingClientRect().top;
      const row = Array.from(el.querySelectorAll<HTMLElement>("[data-row-key]")).find((r) => r.getBoundingClientRect().bottom > edge + 1) ?? null;
      el.style.overflowAnchor = "none"; // the browser's own anchoring would correct a second time
      anchor.current = { row, top: row?.getBoundingClientRect().top ?? 0, focused: el.querySelector("[data-older-control]")?.contains(document.activeElement) === true };
    };
  }
  useLayoutEffect(() => {
    const held = anchor.current;
    const el = scroller.current;
    anchor.current = null;
    if (!held || !el) return;
    if (held.row?.isConnected) el.scrollTop += held.row.getBoundingClientRect().top - held.top;
    el.style.overflowAnchor = "";
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 64) detach(); // not at the end: new output must not pull the reader away
    if (held.focused && older?.before === null) {
      const first = el.querySelector<HTMLElement>("[data-row-key]");
      first?.setAttribute("tabindex", "-1"); // focusable only while it holds the focus
      first?.addEventListener("blur", () => first.removeAttribute("tabindex"), { once: true });
      first?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a section or the cursor arrived; `detach` is new on every render
  }, [older?.pages, older?.before]);
}
