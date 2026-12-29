/*
 * triage.ts — TS shapes verbatim from `shared/scripts/triage.py` wire format.
 *
 * Canonical origin: `shared/scripts/triage.py` STATUSES / SEVERITIES /
 * KINDS enums + the resolved-view `read_all_items()` return shape.
 *
 * Drift protection: `core/triage-store.test.ts` parity test reads the
 * Python-generated fixture (`server/src/test/fixtures/triage-resolved.json`)
 * and asserts `readAllItems()` produces deep-equal output. When triage.py
 * adds/removes a field, regenerate via
 * `uv run server/scripts/regen-triage-fixtures.py` and update the types
 * here in lockstep.
 */

export type TriageStatus = "triage" | "promoted" | "dismissed" | "snoozed";
export type TriageSeverity = "critical" | "high" | "medium" | "low" | "info";
export type TriageKind =
  | "bug"
  | "feature"
  | "improvement"
  | "compliance"
  | "maintenance";
export type TriagePriority = "P0" | "P1" | "P2" | "P3";

/** Resolved item shape (one entry per triage id, last-status-wins by file order). */
export interface TriageItem {
  /** A Shipwright 2.0 row: nothing can be launched from it; a "notice" row has no action at all. */
  sw?: "finding" | "notice";
  id: string;
  ts: string;
  originalTs: string;
  source: string;
  severity: TriageSeverity;
  kind: TriageKind;
  title: string;
  detail: string;
  evidencePath: string | null;
  runId: string | null;
  commit: string | null;
  dedupKey: string | null;
  /**
   * Producer-generated ready-to-paste block (slash command + context +
   * URL) introduced by shipwright iterate-2026-05-20-triage-launch-surface
   * (PR #41). Frozen at first append by the producer. Legacy producers
   * may omit the field entirely; iterate-2026-05-20-triage-launch-surface-webui
   * surfaces it in the Triage Detail modal as a copy-into-Claude block.
   * Optional in the type so legacy on-disk events still load.
   */
  launchPayload?: string | null;
  status: TriageStatus;
  suggestedPriority: TriagePriority;
  suggestedDomain: string;
  // Status-event overlay fields (null when no status event has fired)
  statusBy: string | null;
  statusReason: string | null;
  promotedTaskId: string | null;
  /** The change that fixed the finding; set only on a card closed as fixed. */
  fixRef: string | null;
  /**
   * FR-01.33 server-side enrichment (NOT a triage.py wire field): when a
   * campaign in this project has `expandsTriage == this item's id`, the GET
   * /api/triage route annotates the item with that campaign's slug + lifecycle
   * status. Drives the Triage "Start Campaign" action. Optional — null/absent
   * for non-campaign items. Derived per request; never persisted to
   * triage.jsonl, so `readAllItems()` (the parity-tested resolver) never sets it.
   */
  campaignSlug?: string | null;
  campaignStatus?: "draft" | "active" | "complete" | null;
  /**
   * Mirror of the monorepo `triage_cli.py list --json` wire field
   * (shipwright PR #177, trg-e2a0ebb3), set per request by the GET
   * /api/triage route via `enrichPendingDelivery` — NOT a `read_all_items`
   * wire field, so `readAllItems()` (the parity-tested resolver) never
   * sets it. `true` iff the item's `append` lives ONLY in the gitignored
   * per-tree `triage.outbox.jsonl` buffer (TRACKED-PREFERRED: present in
   * both files → false): the item ships with the next iterate's sweep.
   * Optional in the type for store-level absence; the list route always
   * emits a concrete boolean.
   */
  pendingDelivery?: boolean;
  /**
   * Monorepo P2.03 (iterate-2026-08-01-triage-defer-lifecycle,
   * CONTRACT_VERSION 2) parked-entry lifecycle — mirrors upstream
   * `read_all_items`'s `revisitAt`/`revisitDue` overlay, which every item
   * gains (not just `snoozed` ones): the day a parked entry returns
   * (`YYYY-MM-DD`), or `null` when the item isn't parked, or is parked with
   * no date set (the WebUI's own Snooze action leaves this unset unless the
   * operator fills in the optional Revisit-date field — "parked-not-due").
   */
  revisitAt: string | null;
  /**
   * Computed, never stored: has this entry's park come due? Always `false`
   * for a non-`snoozed` item. A `snoozed` item whose date has arrived is
   * ALREADY resolved back to `status: "triage"` by the time this is set
   * (see `core/triage-defer.ts`), so within an actually-parked
   * (`status === "snoozed"`) view this reads `false` by construction — it
   * exists so a consumer never has to parse the date itself to answer
   * "did this just return?".
   */
  revisitDue: boolean;
  /**
   * Amend-event overlay (iterate-2026-08-08-triage-amend-reader, mirrors
   * `lib/triage_amend.AMENDED_BY_FIELD`/`AMENDED_AT_FIELD`): who/when this
   * item was last corrected in place via an `amend` event. `null` until a
   * valid amend lands. Unlike `status`/`statusBy`, `ts` itself is NOT
   * touched by an amend — it still means "time of the last status decision".
   */
  amendedBy: string | null;
  amendedAt: string | null;
}

/** On-disk status event line shape. */
export interface TriageStatusEvent {
  event: "status";
  id: string;
  ts: string;
  newStatus: TriageStatus;
  by: string;
  reason: string | null;
  promotedTaskId: string | null;
  /**
   * Park semantics (monorepo P2.03) — present ONLY on a `newStatus:
   * "snoozed"` event; absent (never `null`) on every other status, mirroring
   * the monorepo wire format where the field simply doesn't exist there.
   */
  revisitAt?: string;
  /** Present only on a `dismissed` event written by `triage_cli.py resolve`. */
  fixRef?: string;
}

/**
 * On-disk amend event line shape (iterate-2026-08-08-triage-amend-reader,
 * mirrors `lib/triage_amend.build_amend_event`). Every amendable field is
 * OPTIONAL — a real event always carries at least one (writer-enforced;
 * `has_amend_content` on the Python side), but the wire type itself does not
 * encode that constraint.
 */
export interface TriageAmendEvent {
  event: "amend";
  id: string;
  ts: string;
  by: string;
  title?: string;
  detail?: string;
  severity?: TriageSeverity;
  kind?: TriageKind;
}

/** Wire shape for promote/dismiss/snooze response bodies. */
export interface TriageActionResponse {
  triageId: string;
  newStatus: TriageStatus;
}

export interface TriagePromoteResponse extends TriageActionResponse {
  task: { taskId: string; promotedFromTriageId?: string };
  newStatus: "promoted";
  /** True when the route reused an existing back-ref task (idempotent retry). */
  recovered: boolean;
  /** The CLI's resolved post-transition item; never reconstituted by the route. */
  item: TriageItem | Record<string, unknown>;
}
