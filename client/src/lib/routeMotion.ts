/*
 * routeMotion — the one page transition the app has (FR-01.64): on the PHONE,
 * going into a pushed screen (a task) slides it in from the right and going back
 * slides the list in from the left. Everything else (tab to tab, any width but
 * compact) changes with no motion: a tab switch is not an arrival.
 *
 * Tokens only (lib/motion.ts). The animation starts from the final, visible
 * state's neighbour and ENDS on it with no fill, so a skipped / cancelled run
 * leaves the complete screen. Reduced motion never reaches it (the caller checks
 * `useReducedMotion`, which also fails toward no motion).
 */
import { MOTION_DURATION, MOTION_EASING } from "./motion";

/** 2 = a pushed screen with its own back arrow (a task), 1 = every other screen. */
export function routeDepth(pathname: string): 1 | 2 {
  return pathname.startsWith("/tasks/") ? 2 : 1;
}

/** "push" / "pop" when the depth changes, null when the screen is a sibling. */
export function routeDirection(from: string, to: string): "push" | "pop" | null {
  const a = routeDepth(from);
  const b = routeDepth(to);
  return b > a ? "push" : b < a ? "pop" : null;
}

const SHIFT_PX = 20; // the same travel as the `motion-slide-in` keyframe

export function routeEnterKeyframes(direction: "push" | "pop"): Keyframe[] {
  const from = direction === "push" ? SHIFT_PX : -SHIFT_PX;
  return [
    { transform: `translateX(${from}px)`, opacity: 0 },
    { transform: "none", opacity: 1 },
  ];
}

export const ROUTE_ENTER_TIMING: KeyframeAnimationOptions = {
  duration: MOTION_DURATION.slow,
  easing: MOTION_EASING.entrance,
};
