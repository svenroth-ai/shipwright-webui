/*
 * triage-status-overlay.ts — how ONE `status` event changes a resolved item.
 * Mirror of the status branch of Python `read_all_items`
 * (`shared/scripts/triage.py`); the pass that orders events lives in
 * `triage-store.ts`.
 */

import type { TriageStatus } from "../types/triage.js";

export const STATUSES: ReadonlySet<TriageStatus> = new Set([
  "triage",
  "promoted",
  "dismissed",
  "snoozed",
]);

export function applyStatusEvent(
  item: Record<string, unknown>,
  raw: Record<string, unknown>,
): void {
  const newStatus = raw.newStatus;
  if (typeof newStatus === "string" && STATUSES.has(newStatus as TriageStatus)) {
    item.status = newStatus;
    // The reference of the fixing change belongs to the dismissal that named
    // it: every other status clears it. An unknown status leaves it alone.
    // (Python skips such an event as a whole; the fields below still apply it.)
    item.fixRef =
      newStatus === "dismissed" && typeof raw.fixRef === "string" ? raw.fixRef : null;
  }
  // Per-field overlay is byte-identical to the pre-union single-pass port. The
  // typeof guards keep the webui's stricter `TriageItem` type contract (ts:
  // string; promotedTaskId: string | null) intact for malformed-but-tolerated
  // status events, where Python's verbatim `raw.get(...)` would leak a
  // non-string through.
  const overlayTs = raw.ts;
  if (typeof overlayTs === "string") {
    item.ts = overlayTs;
  }
  item.statusBy = (raw.by as string | null | undefined) ?? null;
  item.statusReason = (raw.reason as string | null | undefined) ?? null;
  // A valid `snoozed` flip takes its supplied revisit date; any other flip
  // (un-park/dismiss/promote) clears it, even if a hand-edited event
  // illegally carries park semantics on a non-snoozed status.
  const revisit = raw.revisitAt;
  item.revisitAt =
    newStatus === "snoozed" && typeof revisit === "string" ? revisit : null;
  const promoted = raw.promotedTaskId;
  // Only a non-null promotedTaskId overrides (null/absent keep the prior
  // value); non-strings are coerced to preserve the string|null contract.
  if (promoted !== undefined && promoted !== null) {
    item.promotedTaskId =
      typeof promoted === "string" ? promoted : String(promoted);
  }
}
