/*
 * useRightCard - whether the right card of the three-pane shell is on screen (FR-01.86). A selected chat step in
 * the Files & Chat tab draws a closed card open without writing the user's choice; the card's toggles then close
 * it and end the selection.
 */
import { useCallback, useState } from "react";

import type { useThreePaneLayout } from "../../hooks/useThreePaneLayout";
import { useStepStore, useStepValue } from "./stepDetailSlot";

export function useRightCard(layout: ReturnType<typeof useThreePaneLayout>) {
  const store = useStepStore();
  const forStep = useStepValue(store, (s) => s.shown.home === true);
  // Tablet: the card starts open; hiding it is transient and never written to the desktop preference.
  const [tabletChoice, setTabletRightOpen] = useState(true);
  const { rightCollapsed, toggleRightCollapsed } = layout;

  const toggle = useCallback(() => {
    if (forStep) store.clear();
    if (!forStep || !rightCollapsed) toggleRightCollapsed();
  }, [forStep, store, rightCollapsed, toggleRightCollapsed]);
  const toggleTablet = useCallback(() => {
    if (forStep) store.clear();
    setTabletRightOpen((open) => (forStep ? false : !open));
  }, [forStep, store]);
  const keep = useCallback(() => { if (rightCollapsed) toggleRightCollapsed(); }, [rightCollapsed, toggleRightCollapsed]);
  const keepTablet = useCallback(() => setTabletRightOpen(true), []);

  return { collapsed: rightCollapsed && !forStep, tabletOpen: tabletChoice || forStep, setTabletRightOpen, toggle, toggleTablet, keep, keepTablet };
}
