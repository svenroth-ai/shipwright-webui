/*
 * useOlderAutoLoad — the next older part loads by itself when the offer for it comes into view (FR-01.86).
 *
 * The offer is watched only while it is idle and an older part exists: after a failure, an empty part or a changed history
 * nothing loads again by itself. A part that arrived starts a new watch, so an offer that is still in view (a short
 * conversation) loads the next one; `load` itself keeps it to one request at a time. Without IntersectionObserver the button
 * of the offer is the only way.
 */
import { useEffect, type RefObject } from "react";

import type { OlderPages } from "./useOlderPages";

/** How far above the visible part the offer counts as in view. */
const AHEAD = "200px 0px 0px 0px";

export function useOlderAutoLoad(scroller: RefObject<HTMLElement | null>, older: OlderPages | undefined): void {
  const open = older !== undefined && older.status === "idle" && older.before !== null;
  const before = older?.before;
  const load = older?.load;
  useEffect(() => {
    const root = scroller.current;
    const offer = root?.querySelector("[data-older-control]");
    if (!open || !load || !root || !offer || typeof IntersectionObserver === "undefined") return undefined;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) load(); // `load` ignores a call while its request runs
    }, { root, rootMargin: AHEAD });
    watch.observe(offer);
    return () => watch.disconnect();
  }, [scroller, open, before, load]);
}
