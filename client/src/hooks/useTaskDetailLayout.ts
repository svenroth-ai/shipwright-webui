/*
 * Task Detail layout rules (FR-01.38, mobile-app campaign unit 3).
 *
 *   phone    width class compact (<600), and a tablet whose columns would not
 *            leave the terminal 480px (upright): four tabs, one full-width area.
 *   tablet   any other touch device, or a mouse window under 1024px: fixed
 *            220 / 280 px sides that make room for the terminal. Not persisted.
 *   desktop  mouse from 1024px up: today's three columns and saved widths.
 */
import { useSyncExternalStore } from "react";

import { readInputMode } from "../lib/widthClass";
import { useIsCompactViewport } from "./useIsCompactViewport";
import { useInputMode, useWidthClass } from "./useWidthClass";

export const TABLET_LEFT_PX = 220;
export const TABLET_RIGHT_PX = 280;
/** The terminal never starts narrower than this on a tablet. */
export const TERMINAL_MIN_PX = 480;

export interface TabletColumnPlan {
  /** No room for the file column: the files become a tab of the right column. */
  filesInRight: boolean;
}

/** `width` is the column row, `gutter` the width of one splitter. */
export function tabletColumnPlan(width: number, gutter: number): TabletColumnPlan {
  return { filesInRight: width - TABLET_LEFT_PX - TABLET_RIGHT_PX - 2 * gutter < TERMINAL_MIN_PX };
}

/** What the column row loses beside itself: the icon rail and the page padding. */
const RAIL_PX = 60;
const rowChromePx = (viewportWidth: number) => RAIL_PX + (viewportWidth >= 1024 ? 64 : 32);
const GUTTER_PX = 16;

/**
 * Whether a tablet this size gets the phone layout: three columns would squeeze
 * the terminal, and either the screen is upright or even two columns would.
 */
export function usesPhoneLayout(viewportWidth: number, upright: boolean): boolean {
  const row = viewportWidth - rowChromePx(viewportWidth);
  const threeFit = !tabletColumnPlan(row, GUTTER_PX).filesInRight;
  const twoFit = row - TABLET_RIGHT_PX - GUTTER_PX >= TERMINAL_MIN_PX;
  return !threeFit && (upright || !twoFit);
}

/** The layout viewport: a pinch zoom does not change it. */
const viewportWidth = () => document.documentElement.clientWidth || window.innerWidth;

// On touch the soft keyboard shrinks the height (`interactive-widget=
// resizes-content`), which would turn an upright tablet "landscape" while
// typing. Upright therefore holds until the width changes, as a rotation does.
let uprightAtWidth: number | null = null;

const viewportHeight = () => document.documentElement.clientHeight || window.innerHeight;

/** Records the orientation; called on subscribe and on every resize only. */
function latchUpright(): void {
  const width = viewportWidth();
  if (viewportHeight() > width) uprightAtWidth = width;
  else if (uprightAtWidth !== width || readInputMode() !== "touch") uprightAtWidth = null;
}

/** The snapshot: reads, never writes. */
function readSqueezed(): boolean {
  const width = viewportWidth();
  const upright = viewportHeight() > width || (uprightAtWidth === width && readInputMode() === "touch");
  return usesPhoneLayout(width, upright);
}

/** What the Mission tab spends beside its columns: icon rail, page padding, gaps. */
const MISSION_CHROME_PX = 168;

export function missionSideFits(width: number): boolean {
  return width - MISSION_CHROME_PX - TABLET_LEFT_PX - TABLET_RIGHT_PX >= TERMINAL_MIN_PX;
}

const subscribeResize = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

const subscribeSqueezed = (onChange: () => void) => {
  latchUpright();
  return subscribeResize(() => {
    latchUpright();
    onChange();
  });
};

/** Re-evaluated on rotation and resize. */
export function useMissionSideFits(): boolean {
  return useSyncExternalStore(subscribeResize, () => missionSideFits(viewportWidth()), () => true);
}

export function useTaskDetailLayout(): { phone: boolean; tablet: boolean } {
  const width = useWidthClass();
  const touch = useInputMode() === "touch";
  const narrow = useIsCompactViewport();
  const squeezed = useSyncExternalStore(subscribeSqueezed, readSqueezed, () => false);
  const columns = width !== "compact" && (touch || narrow);
  const phone = width === "compact" || (columns && squeezed);
  return { phone, tablet: columns && !phone };
}
