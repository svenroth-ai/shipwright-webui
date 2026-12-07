/*
 * widthClass — the ONE source for the shell's width classes and input mode
 * (FR-01.38, mobile shell).
 *
 *   compact  < 600px     phone: bottom tab bar
 *   medium   600-1199px  tablet: icon rail
 *   expanded >= 1200px   desktop: sidebar (icon rail on a touch device)
 *
 * Input mode follows the PRIMARY pointer: `(pointer: coarse)` = touch.
 *
 * CSS cannot read these constants, so `styles/shell.css` keys on the
 * `data-width` / `data-input` attributes the shell writes onto <html>.
 *
 * Screen internals (TaskDetail, Mission, wizard) still use the older 768/1024
 * hooks in hooks/useIsCompactViewport.ts until their campaign units move over.
 */
export type WidthClass = "compact" | "medium" | "expanded";
export type InputMode = "touch" | "mouse";

export const MEDIUM_MIN_PX = 600;
export const EXPANDED_MIN_PX = 1200;

export const COMPACT_QUERY = `(max-width: ${MEDIUM_MIN_PX - 1}px)`;
export const MEDIUM_QUERY = `(min-width: ${MEDIUM_MIN_PX}px) and (max-width: ${EXPANDED_MIN_PX - 1}px)`;
export const TOUCH_QUERY = "(pointer: coarse)";

function matches(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(query).matches === true;
}

/** When nothing matches (SSR, bare test env) the answer is the desktop. */
export function readWidthClass(): WidthClass {
  if (matches(COMPACT_QUERY)) return "compact";
  return matches(MEDIUM_QUERY) ? "medium" : "expanded";
}

export function readInputMode(): InputMode {
  return matches(TOUCH_QUERY) ? "touch" : "mouse";
}

export function subscribeWidthClass(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const lists = [COMPACT_QUERY, MEDIUM_QUERY, TOUCH_QUERY].map((q) => window.matchMedia(q));
  for (const mql of lists) mql.addEventListener?.("change", onChange);
  return () => {
    for (const mql of lists) mql.removeEventListener?.("change", onChange);
  };
}
