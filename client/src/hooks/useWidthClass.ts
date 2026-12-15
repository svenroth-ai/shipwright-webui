import { useSyncExternalStore } from "react";

import {
  readInputMode,
  readWidthClass,
  subscribeWidthClass,
  type InputMode,
  type WidthClass,
} from "../lib/widthClass";

export function useWidthClass(): WidthClass {
  return useSyncExternalStore(subscribeWidthClass, readWidthClass, () => "expanded" as const);
}

export function useInputMode(): InputMode {
  return useSyncExternalStore(subscribeWidthClass, readInputMode, () => "mouse" as const);
}

const NARROW_TOUCH = "(pointer: coarse) and (min-width: 768px) and (max-width: 899px)";

function mediaStore(query: string) {
  const media = () => typeof window !== "undefined" ? window.matchMedia?.(query) : undefined;
  return {
    read: () => media()?.matches ?? false,
    subscribe: (onChange: () => void) => {
      const list = media();
      list?.addEventListener?.("change", onChange);
      return () => list?.removeEventListener?.("change", onChange);
    },
  };
}

const tabletTools = mediaStore(NARROW_TOUCH);
const tabletBoardPaging = mediaStore(`${NARROW_TOUCH} and (orientation: portrait)`);

/** Narrow touch toolbars fit on one row in both orientations. */
export function useTabletTools(): boolean {
  return useSyncExternalStore(tabletTools.subscribe, tabletTools.read, () => false);
}

/** Only portrait pages the board columns; landscape keeps them side by side. */
export function useTabletBoardPaging(): boolean {
  return useSyncExternalStore(tabletBoardPaging.subscribe, tabletBoardPaging.read, () => false);
}
