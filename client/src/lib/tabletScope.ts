/*
 * The one scope of the tablet density rule (FR-01.38): touch, width 600px and up, and not a phone held
 * sideways. `data-screen="phone"` is decided by the smaller SCREEN side, never the viewport, which the soft
 * keyboard shrinks. styles/touch-tablet.css writes the same selector (guarded by touch-tablet.test.ts).
 */
import { MEDIUM_MIN_PX } from "./widthClass";

export const TABLET_SCOPE = 'html[data-input="touch"]:not([data-width="compact"]):not([data-screen="phone"])';

export function screenClass(screen: { width: number; height: number }): "phone" | "large" {
  const short = Math.min(screen.width, screen.height);
  return short > 0 && short < MEDIUM_MIN_PX ? "phone" : "large";
}
