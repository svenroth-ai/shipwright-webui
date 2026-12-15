/*
 * useSwipe — the shared sideways swipe gesture (FR-01.38).
 *
 * Touch and pen only; a mouse never swipes. The first clear movement locks the
 * axis: a mostly vertical one is left to the browser (set `touch-action: pan-y`
 * through `style`), a mostly sideways one is tracked. A swipe NEVER runs an
 * action on release: callers use it to change what is visible or to reveal
 * buttons (`onDrag`), nothing else.
 *
 * It stays out of the way of other gestures: a touch starting at a screen edge
 * (the system's "back"), inside something that scrolls sideways itself, or in a
 * portal (a dialog opened inside the swiped area) is ignored. The click that
 * can follow a sideways drag is swallowed.
 */
import { useRef, type CSSProperties, type MouseEvent, type PointerEvent } from "react";

export type SwipeDirection = "left" | "right";

/** Movement that decides the axis. */
export const SWIPE_SLOP_PX = 10;
/** Sideways travel that counts as a swipe. */
export const SWIPE_MIN_PX = 56;

/** Touches this close to a side edge belong to the system's back gesture. */
export const SWIPE_EDGE_PX = 20;

export type SwipeAxis = "x" | "y" | null;

/** Is `target`, up to `area`, inside an element that scrolls sideways itself? */
function inSidewaysScroller(target: Element, area: Element): boolean {
  for (let el: Element | null = target; el && el !== area; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

export function swipeAxis(dx: number, dy: number): SwipeAxis {
  if (Math.abs(dx) < SWIPE_SLOP_PX && Math.abs(dy) < SWIPE_SLOP_PX) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
}

export function swipeResult(dx: number, threshold = SWIPE_MIN_PX): SwipeDirection | null {
  if (Math.abs(dx) < threshold) return null;
  return dx < 0 ? "left" : "right";
}

interface Options {
  onSwipe?: (direction: SwipeDirection) => void;
  /** Live sideways travel while the finger is down; 0 when the gesture ends. */
  onDrag?: (dx: number) => void;
  threshold?: number;
  enabled?: boolean;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  axis: SwipeAxis;
}

export function useSwipe({ onSwipe, onDrag, threshold = SWIPE_MIN_PX, enabled = true }: Options) {
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);

  const end = () => {
    if (gesture.current?.axis === "x") onDrag?.(0);
    gesture.current = null;
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      dragged.current = false;
      // A second finger ends the gesture instead of starting another one.
      if (gesture.current) return end();
      if (!enabled || e.pointerType === "mouse") return;
      if (!e.currentTarget.contains(e.target as Node)) return;
      if (e.clientX < SWIPE_EDGE_PX || e.clientX > window.innerWidth - SWIPE_EDGE_PX) return;
      if (inSidewaysScroller(e.target as Element, e.currentTarget)) return;
      gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x;
      if (g.axis === null) g.axis = swipeAxis(dx, e.clientY - g.y);
      if (g.axis === "y") gesture.current = null;
      else if (g.axis === "x") {
        dragged.current = true;
        onDrag?.(dx);
      }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      const direction = g.axis === "x" ? swipeResult(e.clientX - g.x, threshold) : null;
      end();
      if (direction) onSwipe?.(direction);
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      if (gesture.current?.id !== e.pointerId) return;
      dragged.current = false;
      end();
    },
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      // A keyboard or assistive-technology click is not the drag's release.
      if (!dragged.current || e.detail === 0) return;
      dragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  const style: CSSProperties = { touchAction: "pan-y pinch-zoom" };
  return { handlers, style };
}
