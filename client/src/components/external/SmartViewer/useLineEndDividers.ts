/*
 * useLineEndDividers — a divider separates two groups on the same line. When the
 * row wraps (finger-size buttons on a tablet), the divider whose next group
 * moved to another line is made invisible; it keeps its width, so hiding it
 * cannot change where the row wraps. CSS alone cannot know where a line breaks.
 *
 * Each direct child of the row is a group; its divider carries `data-divider`.
 */
import { useLayoutEffect, type RefObject } from "react";

export function useLineEndDividers(row: RefObject<HTMLElement | null>, ready: unknown): void {
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const mark = () => {
      const groups = Array.from(el.children) as HTMLElement[];
      groups.forEach((group, i) => {
        const line = group.querySelector<HTMLElement>("[data-divider]");
        const next = groups[i + 1];
        if (line) line.style.visibility = next && next.offsetTop !== group.offsetTop ? "hidden" : "";
      });
    };
    mark();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(mark);
    observer.observe(el);
    return () => observer.disconnect();
  }, [row, ready]);
}
