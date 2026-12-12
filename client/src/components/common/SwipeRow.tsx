/*
 * SwipeRow — a list row that a sideways swipe moves to reveal buttons
 * (FR-01.38), on top of the shared `useSwipe` gesture. A swipe NEVER runs an
 * action: it only shows buttons, and each button needs its own tap. Swiping
 * right shows `leading` at the left edge, swiping left shows `trailing` at the
 * right edge. A tap on the moved row, or anywhere else, puts it back.
 * Shared by the Inbox and Triage rows (styles/row-card.css).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { RowAction } from "./RowMoreMenu";
import { useSwipe } from "./useSwipe";

/** Width assumed for a button until the buttons, each as wide as its label, are measured. */
const SWIPE_BUTTON_PX = 144;

type Side = "leading" | "trailing";

interface Props {
  leading?: readonly RowAction[];
  trailing?: readonly RowAction[];
  enabled: boolean;
  testIdBase: string;
  children: ReactNode;
}

export function SwipeRow({ leading = [], trailing = [], enabled, testIdBase, children }: Props) {
  const [open, setOpen] = useState<Side | null>(null);
  const [dx, setDx] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // The actions as they were when the buttons came into view: what the person saw is what runs.
  const seen = useRef<readonly RowAction[] | null>(null);

  const acts = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Partial<Record<Side, number>>>({});
  const [rowWidth, setRowWidth] = useState(0);
  const width = (side: Side) => {
    const count = (side === "leading" ? leading : trailing).length;
    if (count === 0) return 0;
    const buttonsWidth = measured[side] ?? count * SWIPE_BUTTON_PX;
    // Never wider than the row, which changes when the device is turned.
    return rowWidth > 0 ? Math.min(buttonsWidth, rowWidth) : buttonsWidth;
  };
  const rest = open === null ? 0 : open === "leading" ? width("leading") : -width("trailing");
  // Follow the finger, but never past the buttons there are.
  const offset = Math.max(-width("trailing"), Math.min(width("leading"), rest + dx));

  const swipe = useSwipe({
    enabled,
    onDrag: (next) => {
      // A button focused before the swipe must not keep its ring beside the new ones.
      const focused = document.activeElement as HTMLElement | null;
      if (next !== 0 && focused && root.current?.contains(focused)) focused.blur();
      setDx(next);
    },
    onSwipe: (direction) => {
      if (open !== null && (open === "leading") === (direction === "left")) setOpen(null);
      else if (direction === "right" && leading.length > 0) setOpen("leading");
      else if (direction === "left" && trailing.length > 0) setOpen("trailing");
    },
  });

  useEffect(() => {
    if (open === null) return;
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  const side: Side | null = offset > 0 ? "leading" : offset < 0 ? "trailing" : null;
  const buttons = side === "leading" ? leading : side === "trailing" ? trailing : [];
  const measure = useCallback(() => {
    if (side === null || !acts.current || !root.current) return;
    // 0 means there is no layout to measure (jsdom).
    const width = acts.current.offsetWidth;
    if (width > 0) setMeasured(previous => previous[side] === width ? previous : { ...previous, [side]: width });
    setRowWidth(root.current.offsetWidth);
  }, [side]);
  useLayoutEffect(() => {
    // Without observation, preserve the measurement on each render.
    if (typeof ResizeObserver === "undefined") measure();
  });
  useLayoutEffect(() => {
    const strip = acts.current;
    const frame = root.current;
    if (side === null || !strip || !frame || typeof ResizeObserver === "undefined") return;
    measure();
    // Keep an open reveal aligned when the available width or its labels change.
    const resize = new ResizeObserver(measure);
    resize.observe(strip);
    resize.observe(frame);
    return () => resize.disconnect();
  }, [side, measure]);
  useEffect(() => {
    if (side === null) seen.current = null;
    else seen.current ??= [...leading, ...trailing];
  });

  return (
    <div ref={root} className="swipe-row" data-swipe={open ?? undefined}>
      {side !== null && (
        <div className={`swipe-panel swipe-panel--${side}`} style={{ width: Math.abs(offset) }}>
          <div ref={acts} className="swipe-acts">
            {buttons.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`swipe-act swipe-act--${a.tone ?? "dark"}`}
                disabled={a.disabled}
                data-testid={`${testIdBase}-swipe-${a.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(null);
                  (seen.current?.find((s) => s.id === a.id) ?? a).onSelect();
                }}
              >
                <span aria-hidden="true">{a.icon}</span>
                <span>{a.swipeLabel ?? a.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        {...(enabled ? swipe.handlers : {})}
        className="swipe-slide"
        style={{ ...(enabled ? swipe.style : {}), transform: offset === 0 ? undefined : `translateX(${offset}px)` }}
        onClickCapture={(e) => {
          swipe.handlers.onClickCapture(e);
          if (open !== null && !e.isPropagationStopped()) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(null);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
