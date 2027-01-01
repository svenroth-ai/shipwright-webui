/*
 * useGrowingList — mounts a long list in steps: the next rows come as the end of
 * the scroller comes near. Without IntersectionObserver everything is mounted.
 */
import { useEffect, useState, type RefObject } from "react";

export function useGrowingList(
  total: number,
  step: number,
  root: RefObject<HTMLElement | null>,
  end: RefObject<HTMLElement | null>,
): number {
  const supported = typeof IntersectionObserver !== "undefined";
  const [shown, setShown] = useState(step);
  const more = supported && total > shown;
  useEffect(() => {
    if (!more || !end.current) return;
    // Observed anew after each step, so rows keep coming while the end stays in reach.
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setShown((n) => n + step);
      },
      { root: root.current, rootMargin: "800px 0px" },
    );
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more, shown, step, root, end]);
  // A list that does not mount in steps is whole, however it grows after the first render.
  return supported && Number.isFinite(step) ? shown : total;
}
