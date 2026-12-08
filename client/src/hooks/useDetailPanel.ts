/*
 * Whether a list page shows an entry's details beside the list (FR-01.38): on a
 * desktop and on a tablet held sideways. A phone and a tablet held upright use a
 * bottom sheet.
 */
import { useSyncExternalStore } from "react";

import { useWidthClass } from "./useWidthClass";

const QUERY = "(orientation: landscape)";

function subscribe(onChange: () => void): () => void {
  const mql = window.matchMedia?.(QUERY);
  mql?.addEventListener?.("change", onChange);
  return () => mql?.removeEventListener?.("change", onChange);
}

const readLandscape = (): boolean => window.matchMedia?.(QUERY)?.matches === true;

export function useDetailPanel(): boolean {
  const width = useWidthClass();
  const landscape = useSyncExternalStore(subscribe, readLandscape, () => false);
  return width === "expanded" || (width === "medium" && landscape);
}
