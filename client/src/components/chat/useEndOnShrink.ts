/*
 * useEndOnShrink - a feed whose reader is at the end stays there when the feed loses height (FR-01.86): the phone
 * keyboard opens, the message field grows, a notice appears above it. Nothing scrolls then, so nothing else
 * would notice. Growing, and a feed that is hidden (height 0), change nothing.
 */
import { useEffect, type RefObject } from "react";

export function useEndOnShrink(scroller: RefObject<HTMLElement | null>, follows: () => boolean, toEnd: () => void): void {
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let before = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const height = el.clientHeight;
      if (height > 0 && height < before && follows()) toEnd();
      if (height > 0) before = height;
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callers pass stable readers of refs
  }, [scroller]);
}
