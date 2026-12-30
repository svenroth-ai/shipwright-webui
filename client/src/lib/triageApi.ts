/*
 * triageApi.ts — fetch wrappers for /api/triage/*. Mirrors externalApi.ts
 * shape so hooks layer caching/polling without duplicating endpoint
 * strings.
 *
 * SoT for the wire shape: server/src/types/triage.ts (which itself
 * mirrors shared/scripts/triage.py).
 */

export const TRIAGE_API = "/api/triage";

export type TriageStatus = "triage" | "promoted" | "dismissed" | "snoozed";
export type TriageSeverity = "critical" | "high" | "medium" | "low" | "info";
export type TriageKind =
  | "bug"
  | "feature"
  | "improvement"
  | "compliance"
  | "maintenance";
export type TriagePriority = "P0" | "P1" | "P2" | "P3";
export type TriageComplexityHint = "small" | "medium" | "large";

export interface TriageItem {
  /** A Shipwright 2.0 row: only "Fix now" acts on a finding; a "notice" row has no action at all. */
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
   * Producer-generated ready-to-paste block — see header on
   * server/src/types/triage.ts (verbatim mirror). Optional so legacy
   * append events without the field still load cleanly.
   */
  launchPayload?: string | null;
  status: TriageStatus;
  suggestedPriority: TriagePriority;
  suggestedDomain: string;
  statusBy: string | null;
  statusReason: string | null;
  promotedTaskId: string | null;
  /** The change that fixed the finding; set only on a card closed as fixed.
   *  Optional here because no client code reads it (the board lists no closed cards). */
  fixRef?: string | null;
  /**
   * FR-01.33 server-side enrichment (see server/src/types/triage.ts). When a
   * campaign has `expandsTriage == this item's id`, its slug + lifecycle
   * status; null/absent otherwise. Drives the Triage "Start Campaign" action.
   */
  campaignSlug?: string | null;
  campaignStatus?: "draft" | "active" | "complete" | null;
  /**
   * Server-side enrichment mirroring `triage_cli.py list --json` (see
   * server/src/types/triage.ts): true iff the item's append lives only in
   * the gitignored per-tree outbox buffer — not yet swept into the tracked
   * log; it ships with the next iterate PR. The list route always emits a
   * concrete boolean; optional here so un-enriched fixtures stay valid.
   */
  pendingDelivery?: boolean;
  /**
   * Monorepo P2.03 parked-entry lifecycle (see server/src/types/triage.ts):
   * the day a parked entry returns (`YYYY-MM-DD`), or `null` when not
   * parked, or parked with no date set ("parked-not-due").
   */
  revisitAt: string | null;
  /** Computed: has this entry's park come due? Always `false` when not parked. */
  revisitDue: boolean;
  /**
   * Amend-event overlay (see server/src/types/triage.ts): who/when this
   * item was last corrected in place via an `amend` event. `null` until a
   * valid amend lands. `ts` is NOT touched by an amend — it still means
   * "time of the last status decision".
   */
  amendedBy: string | null;
  amendedAt: string | null;
}

/**
 * Origin drift metadata (additive, from GET /api/triage/:projectId). Drives the
 * staleness banner: `available` = the delivered-origin snapshot was unioned into
 * the board read; `behind` = commits the local checkout is behind its upstream.
 * Absent on an older server → treated as degraded ({ available:false, behind:null }).
 */
export interface TriageOrigin {
  available: boolean;
  behind: number | null;
  /**
   * iterate-2026-08-08-triage-amend-reader (AC9): true when a status/amend
   * write right now would route to the per-tree outbox (idle main). False
   * means the write lands on the TRACKED store instead — the Edit UI uses
   * this to disclose that BEFORE the operator submits. Optional/absent-safe
   * (older server, or a degraded read) — treat as unknown, not as `false`.
   */
  writesRouteToOutbox?: boolean;
  /** The Python CLI that exclusively owns triage transitions. */
  write?: {
    available: boolean;
    /** The server is probing the CLI; the client re-polls quickly while true. */
    checking?: boolean;
    reason?: string;
    repairCommand?: string;
  };
}

export interface TriageListResponse {
  items: TriageItem[];
  origin: TriageOrigin;
}

const DEGRADED_ORIGIN: TriageOrigin = { available: false, behind: null };

export interface TriageCountsResponse {
  counts: Record<string, number>;
  total: number;
  /**
   * Cross-project count of parked (status:snoozed) items — additive,
   * optional so an older server response stays valid. Lets the page tell
   * "nothing to look at" apart from "nothing OPEN, but items are parked"
   * (iterate-2026-08-05-triage-deferred-envelope).
   */
  deferredTotal?: number;
}

export interface PromoteBody {
  triageId: string;
  priority: TriagePriority;
  domain: string;
  complexityHint?: TriageComplexityHint;
  tags: string[];
}

export interface PromoteResponse {
  task: { taskId: string; promotedFromTriageId?: string };
  triageId: string;
  newStatus: "promoted";
  recovered: boolean;
}

export interface PromotePartialResponse {
  error: "promote_partial";
  taskId: string;
  triageId: string;
  code: string;
  message: string;
}

export type PromoteResult =
  | { kind: "ok"; data: PromoteResponse }
  | { kind: "partial"; data: PromotePartialResponse }
  | { kind: "error"; status: number; body: unknown };

export interface StatusFlipBody {
  triageId: string;
  reason?: string | null;
  /**
   * Snooze-only (monorepo P2.03 parity): an optional `YYYY-MM-DD` the item
   * should return on. `dismissTriageItem` never sends this — the server
   * rejects it there with `400 revisitAt_not_permitted`.
   */
  revisitAt?: string | null;
}

export async function fetchTriage(projectId: string): Promise<TriageListResponse> {
  const res = await fetch(`${TRIAGE_API}/${encodeURIComponent(projectId)}`);
  if (!res.ok) {
    if (res.status === 404) return { items: [], origin: DEGRADED_ORIGIN };
    throw new Error(`triage list failed: ${res.status}`);
  }
  const body = (await res.json()) as { items: TriageItem[]; origin?: TriageOrigin };
  return { items: body.items, origin: body.origin ?? DEGRADED_ORIGIN };
}

export async function listTriageItems(projectId: string): Promise<TriageItem[]> {
  return (await fetchTriage(projectId)).items;
}

export async function getTriageCounts(): Promise<TriageCountsResponse> {
  const res = await fetch(`${TRIAGE_API}/counts`);
  if (!res.ok) {
    throw new Error(`triage counts failed: ${res.status}`);
  }
  return (await res.json()) as TriageCountsResponse;
}

export async function promoteTriageItem(
  projectId: string,
  body: PromoteBody,
): Promise<PromoteResult> {
  const res = await fetch(
    `${TRIAGE_API}/${encodeURIComponent(projectId)}/promote`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (res.status === 201) {
    return { kind: "ok", data: (await res.json()) as PromoteResponse };
  }
  if (res.status === 207) {
    return {
      kind: "partial",
      data: (await res.json()) as PromotePartialResponse,
    };
  }
  const errorBody = await res
    .json()
    .catch(() => ({ error: "unknown_error" }));
  return { kind: "error", status: res.status, body: errorBody };
}

export async function dismissTriageItem(
  projectId: string,
  body: StatusFlipBody,
): Promise<{ ok: true } | { ok: false; status: number; body: unknown }> {
  const res = await fetch(
    `${TRIAGE_API}/${encodeURIComponent(projectId)}/dismiss`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const b = await res.json().catch(() => ({ error: "unknown_error" }));
    return { ok: false, status: res.status, body: b };
  }
  return { ok: true };
}

export async function snoozeTriageItem(
  projectId: string,
  body: StatusFlipBody,
): Promise<{ ok: true } | { ok: false; status: number; body: unknown }> {
  const res = await fetch(
    `${TRIAGE_API}/${encodeURIComponent(projectId)}/snooze`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const b = await res.json().catch(() => ({ error: "unknown_error" }));
    return { ok: false, status: res.status, body: b };
  }
  return { ok: true };
}

export interface AmendBody {
  triageId: string;
  title?: string;
  detail?: string;
  severity?: TriageSeverity;
}

export async function amendTriageItem(
  projectId: string,
  body: AmendBody,
): Promise<{ ok: true } | { ok: false; status: number; body: unknown }> {
  const res = await fetch(
    `${TRIAGE_API}/${encodeURIComponent(projectId)}/amend`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const b = await res.json().catch(() => ({ error: "unknown_error" }));
    return { ok: false, status: res.status, body: b };
  }
  return { ok: true };
}

export function filterTriage(items: TriageItem[]): TriageItem[] {
  return items.filter((it) => it.status === "triage");
}
