/*
 * useMediaQuery - whether a media query matches now, kept current (FR-01.86, O-4). Without matchMedia it never matches.
 * `enterSends` is the message field's rule: Enter sends everywhere except on a phone-sized screen with a coarse pointer
 * (both `(max-width: 640px)` and `(pointer: coarse)`), where Enter is a line break and the button sends.
 */
import { useEffect, useState } from "react";

const has = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => has() && window.matchMedia(query).matches);
  useEffect(() => {
    if (!has()) return;
    const mq = window.matchMedia(query);
    const on = (): void => setMatches(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return matches;
}

/** True when Enter sends the message (and Shift+Enter breaks the line); false on a phone-sized touch screen. */
export function useEnterSends(): boolean {
  const phoneSized = useMediaQuery("(max-width: 640px)");
  const coarse = useMediaQuery("(pointer: coarse)");
  return !(phoneSized && coarse);
}
