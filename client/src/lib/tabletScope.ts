/*
 * The one scope of the tablet density rule (FR-01.38): touch, width 600px and up, and not a phone held
 * sideways. `data-screen="phone"` is decided by the smaller SCREEN side, never the viewport, which the soft
 * keyboard shrinks. styles/touch-tablet.css writes the same selector (guarded by touch-tablet.test.ts).
 */
import { useSyncExternalStore } from "react";

import { MEDIUM_MIN_PX } from "./widthClass";

export const TABLET_SCOPE = 'html[data-input="touch"]:not([data-width="compact"]):not([data-screen="phone"])';

export function screenClass(screen: { width: number; height: number }): "phone" | "large" {
  const short = Math.min(screen.width, screen.height);
  return short > 0 && short < MEDIUM_MIN_PX ? "phone" : "large";
}

/** Calls back whenever an <html> attribute that TABLET_SCOPE reads is written. */
export function observeTabletScope(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-input", "data-width", "data-screen"] });
  return () => observer.disconnect();
}

/** Whether the tablet density rule applies now; re-renders when that changes. */
export function useTabletScope(): boolean {
  return useSyncExternalStore(observeTabletScope, () => document.documentElement.matches(TABLET_SCOPE), () => false);
}
