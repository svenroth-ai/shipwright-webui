/* True while a scroller has content below its visible edge. */
import { useCallback, useEffect, useState } from "react";

export function useScrollHint(): { ref: (el: HTMLElement | null) => void; more: boolean } {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  const ref = useCallback((node: HTMLElement | null) => setEl(node), []);

  useEffect(() => {
    if (!el) return;
    const update = () => setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 1);
    update();
    el.addEventListener("scroll", update, { passive: true });
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    size?.observe(el);
    // a strip opening or closing changes the content, not the box
    const content = new MutationObserver(update);
    content.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener("scroll", update);
      size?.disconnect();
      content.disconnect();
    };
  }, [el]);

  return { ref, more: el !== null && more };
}
