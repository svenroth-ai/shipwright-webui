import { blockDigest } from "./orgBlockDigest";
import { ORG_API } from "./orgApi";
import type { ProposedDecisionEntry } from "./orgDecisionsApi";

export interface OriginalObservation {
  provenance?: "work-outcome";
  text: string;
  source?: "claude" | "codex";
  context?: string;
  project?: string;
  truncated?: boolean;
  contextTruncated?: boolean;
}

export async function fetchOriginalObservation(
  { leadId, timestamp, block }: Pick<ProposedDecisionEntry, "leadId" | "timestamp" | "block">,
  signal: AbortSignal,
): Promise<OriginalObservation | null> {
  const response = await fetch(ORG_API + "/decisions/observation-evidence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ leadId, timestamp, digest: blockDigest(block) }),
    cache: "no-store",
    signal,
  });
  if (!response.ok) return null;
  const body = await response.json();
  return body?.available === true && typeof body.observation?.text === "string" ? body.observation : null;
}

type ObservationProblem = "not_configured" | "access_revoked" | "unsupported_format" | "source_changed" | "read_failed" | "capacity_reached";

export interface ObservationSourceStatus {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastReviewAt?: string | null;
  pending: number | null;
  excluded: number | null;
  problem: ObservationProblem | null;
}

export interface HistoricalObservationStatus {
  queued: number;
  working: number;
  ready: number;
  incomplete: number;
  unavailable: number;
}

export type ObservationWakeStatus = { at: string; state: "started" | "unconfirmed" | "refused"; problem?: "folder_untrusted" | "start_failed" };

export type CodexObservationCoverage = {
  direct: number;
  outsideScope: number;
  unverified: number;
  automatic: number;
  excluded: number;
};
export type HistoricalSessionStatus = {
  client: "claude" | "codex";
  label: string;
  state: keyof HistoricalObservationStatus;
  lastAttemptAt: string | null;
  coverage?: CodexObservationCoverage;
  problem?: NonNullable<ObservationSourceStatus["problem"]>;
  replay?: true;
  active?: boolean;
  scanOnly?: boolean;
  reviewed?: number;
};

type ObservationStatus = Record<"claude" | "codex", ObservationSourceStatus | null> & {
  wake?: ObservationWakeStatus;
  sessions?: HistoricalSessionStatus[];
  historical?: Record<"claude" | "codex", HistoricalObservationStatus | null>;
};

export async function fetchObservationStatus(id: string, signal: AbortSignal): Promise<ObservationStatus> {
  const response = await fetch(ORG_API + "/leads/" + encodeURIComponent(id) + "/observation-status", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Observation status unavailable");
  return response.json();
}
