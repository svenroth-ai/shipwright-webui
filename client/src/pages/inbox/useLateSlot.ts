/*
 * useLateSlot - where the Inbox puts the answers that can be slow (Leadwright's items and fold reminders,
 * FR-01.64). Decided ONCE, when the rows first show, and kept in state for the rest of the mount: "top" when
 * they had all answered by then (the usual layout), else "below" the rows, so a late answer never pushes a row.
 */
import { useEffect, useState } from "react";

export type LateSlot = "top" | "below";

export function useLateSlot(rowsLoading: boolean, latePending: boolean): LateSlot {
  const [slot, setSlot] = useState<LateSlot | null>(null);
  useEffect(() => {
    if (slot === null && !rowsLoading) setSlot(latePending ? "below" : "top");
  }, [slot, rowsLoading, latePending]);
  return slot ?? (latePending ? "below" : "top");
}
