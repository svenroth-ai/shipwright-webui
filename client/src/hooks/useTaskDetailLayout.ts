/*
 * Task Detail layout rules (FR-01.38, mobile-app campaign unit 3).
 *
 *   phone    width class compact (<600): four tabs, one full-width area.
 *   tablet   any touch device from 600px up, or a mouse window under 1024px:
 *            the column layout with fixed 220 / 280 px sides that makes room
 *            for the terminal. Nothing here is persisted.
 *   desktop  mouse from 1024px up: today's three columns and saved widths.
 */
import { useSyncExternalStore } from "react";

import { useIsCompactViewport } from "./useIsCompactViewport";
import { useInputMode, useWidthClass } from "./useWidthClass";

export const TABLET_LEFT_PX = 220;
export const TABLET_RIGHT_PX = 280;
/** The terminal never starts narrower than this on a tablet. */
export const TERMINAL_MIN_PX = 480;

export interface TabletColumnPlan {
  /** No room for the file column: the files become a tab of the right column. */
  filesInRight: boolean;
  /** False when even then the terminal would be too narrow. */
  rightStartsOpen: boolean;
}

/** `width` is the column row, `gutter` the width of one splitter. */
export function tabletColumnPlan(width: number, gutter: number): TabletColumnPlan {
  const filesInRight = width - TABLET_LEFT_PX - TABLET_RIGHT_PX - 2 * gutter < TERMINAL_MIN_PX;
  return {
    filesInRight,
    rightStartsOpen: !filesInRight || width - TABLET_RIGHT_PX - gutter >= TERMINAL_MIN_PX,
  };
}

/** What the Mission tab spends beside its columns: icon rail, page padding, gaps. */
const MISSION_CHROME_PX = 168;

export function missionSideFits(viewportWidth: number): boolean {
  return viewportWidth - MISSION_CHROME_PX - TABLET_LEFT_PX - TABLET_RIGHT_PX >= TERMINAL_MIN_PX;
}

const subscribeResize = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

/** Re-evaluated on rotation and resize. */
export function useMissionSideFits(): boolean {
  return useSyncExternalStore(subscribeResize, () => missionSideFits(window.innerWidth), () => true);
}

export function useTaskDetailLayout(): { phone: boolean; tablet: boolean } {
  const width = useWidthClass();
  const touch = useInputMode() === "touch";
  const narrow = useIsCompactViewport();
  const phone = width === "compact";
  return { phone, tablet: !phone && (touch || narrow) };
}
