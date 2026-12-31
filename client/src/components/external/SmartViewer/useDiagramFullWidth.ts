/*
 * Full screen width for a diagram. The same element goes to the browser's top layer, so nothing is drawn
 * again; its old height stays behind in the page, so leaving does not move the reader. While wide, Escape
 * leaves (only the wide view, not a dialog around it) and Tab stays inside.
 */
import { useEffect, useRef, useState } from "react";

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex="0"]';

export function useDiagramFullWidth() {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);

  const toggle = () => {
    const holder = holderRef.current;
    if (!wide && holder) holder.style.minHeight = `${holder.offsetHeight}px`;
    setWide(!wide);
  };

  useEffect(() => {
    const root = rootRef.current;
    const holder = holderRef.current;
    if (!wide || !root) return;
    root.setAttribute("popover", "manual");
    root.showPopover?.();
    // On the window, before any dialog around the diagram sees the key.
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWide(false);
      else if (e.key === "Tab") {
        const inside = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const at = inside.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? 0 : (at + (e.shiftKey ? inside.length - 1 : 1)) % inside.length;
        inside[next]?.focus();
      } else return;
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("keydown", keys, true);
      if (root.isConnected && root.matches("[popover]")) root.hidePopover?.();
      root.removeAttribute("popover");
      if (holder) holder.style.minHeight = "";
    };
  }, [wide]);

  return { holderRef, rootRef, wide, toggle };
}
