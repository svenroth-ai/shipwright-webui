import type { UsageResponse } from "../../lib/orgApi";

/** List-price equivalent of measured calls, independent of plan or allowance. */
export function usageLabel(usage: UsageResponse): string {
  return usage.measured ? `${usage.windowDays}-day API estimate` : "API estimate";
}

/**
 * `measured: true` + `anyNotMeasured` is a PARTIAL total (some sessions in
 * the window measured, some didn't) — it must read differently from a
 * complete one, never as a confident number. `costUsd: 0` is a real
 * measured value and must render as "$0.00", never as "not measured" —
 * the branch is on `.measured`, never on the number's truthiness.
 */
export function usageValueText(usage: UsageResponse): string {
  if (!usage.measured) return "not measured";
  const amount = `$${usage.costUsd.toFixed(2)}`;
  return usage.anyNotMeasured ? `${amount} (partial)` : amount;
}

/** Current snapshots include subagents. Legacy reports have no coverage marker. */
export function usageNoteText(usage: UsageResponse): string | null {
  if (!usage.measured) return null;
  const parts = [(usage.anyNotMeasured ? "Partial window. " : "") +
    "USD at API list prices. This is not an invoice. Older reports may omit subagent spend."];
  if (usage.unpricedCallsTotal !== undefined && usage.unpricedCallsTotal > 0) {
    parts.push(`${usage.unpricedCallsTotal} unpriced call${usage.unpricedCallsTotal === 1 ? "" : "s"} estimated at fallback rates.`);
  }
  return parts.join(" ");
}
