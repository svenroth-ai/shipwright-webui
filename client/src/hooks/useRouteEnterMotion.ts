import { useLayoutEffect, useRef } from "react";

import { ROUTE_ENTER_TIMING, routeDirection, routeEnterKeyframes } from "../lib/routeMotion";
import { useReducedMotion } from "./useReducedMotion";

/**
 * Slides the page area in when the phone goes into / back out of a pushed screen
 * (FR-01.64; lib/routeMotion.ts). `target` returns the element to animate. Does
 * nothing on first render, at any width but compact, between sibling screens, or
 * under reduced motion — those render their final state at once.
 */
export function useRouteEnterMotion(pathname: string, compact: boolean, target: () => HTMLElement | null): void {
  const reduced = useReducedMotion();
  const previous = useRef(pathname);
  const running = useRef<Animation | null>(null);
  const find = useRef(target);
  find.current = target;

  // Before paint: a back / forward step (popstate) must not show one frame of the final place first.
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = pathname;
    running.current?.cancel();
    running.current = null;
    if (reduced || !compact) return;
    const direction = routeDirection(from, pathname);
    const el = find.current?.();
    if (!direction || !el || typeof el.animate !== "function") return;
    running.current = el.animate(routeEnterKeyframes(direction), ROUTE_ENTER_TIMING);
  }, [pathname, compact, reduced]);
}
