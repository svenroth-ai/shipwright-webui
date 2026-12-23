/* A selected step that a new snapshot no longer holds (and no older section either) is no longer selected (FR-01.86). */
import { useEffect } from "react";

import type { ChatItem } from "../../types/chatWire";
import { useStepStore, useStepValue } from "../external/stepDetailSlot";

export function useForgetLostSelection(ready: boolean, items: ChatItem[], pages: ChatItem[][]): void {
  const store = useStepStore();
  const selected = useStepValue(store, (s) => s.selected);
  useEffect(() => {
    if (!ready || selected === null) return;
    const has = (i: ChatItem): boolean => i.id === selected;
    if (!items.some(has) && !pages.some((p) => p.some(has))) store.clear();
  }, [ready, selected, items, pages, store]);
}
