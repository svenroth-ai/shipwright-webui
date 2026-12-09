/*
 * useLateSlot - where the Inbox puts the answers that can be slow (Leadwright's non-watcher items and fold reminders,
 * FR-01.64). Decided ONCE, when the rows first show, and kept in state for the rest of the mount: "top" when they had
 * all answered by then, else "below" the rows, so a late answer never pushes a row. Not decided while the app is away
 * (offline): nothing is pending then, and a latch taken now would put the later answers on top.
 */
import { useEffect, useState } from "react";

export type LateSlot = "top" | "below";

export function useLateSlot(rowsLoading: boolean, latePending: boolean, away = false): LateSlot {
  const [slot, setSlot] = useState<LateSlot | null>(null);
  useEffect(() => {
    if (slot === null && !away && !rowsLoading) setSlot(latePending ? "below" : "top");
  }, [slot, away, rowsLoading, latePending]);
  return slot ?? (latePending ? "below" : "top");
}
