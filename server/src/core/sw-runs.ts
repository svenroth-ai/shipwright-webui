/*
 * sw-runs.ts — the delivered changes of a Shipwright 2.0 project as the rows of
 * the 1.0 run log (Ship's Log, project card). Only what the status export names
 * is filled; anything it does not say stays empty, as an absent 1.0 field does.
 * The status parser does not check most of these fields, so each is checked here.
 */
import type { GateState, RunDataBundle, RunDataJoin, RunReview, RunTests } from "./run-data-types.js";
import { swReviewType } from "./sw-review-rows.js";
import type { SwChange, SwStatus } from "./sw-status-reader.js";

type ExportedChange = SwChange & {
  title?: unknown;
  /** A defect repair (`sw start --fix`). */
  fix?: unknown;
  observed_impact?: unknown;
  evidence?: unknown;
  /** The latest verdict per review step; null when not determinable; absent from an older core. */
  reviews?: unknown;
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

function testsOf(evidence: Record<string, unknown>): RunTests | null {
  const { passed, failed } = evidence;
  if (typeof passed !== "number" || typeof failed !== "number") return null;
  return { passed, total: passed + failed, skipped: null };
}

/**
 * Red for a failed result or a counted failure; green only for a verified one whose
 * counts show that tests ran and none failed; unknown otherwise.
 */
function testGate({ result, passed, failed }: Record<string, unknown>): GateState {
  if (result === "failed") return "fail";
  if (result !== "verified" || typeof passed !== "number" || typeof failed !== "number") return "unknown";
  if (failed > 0) return "fail";
  return passed > 0 ? "pass" : "unknown";
}

const isVerdict = (v: unknown): v is { step: string; verdict: string } =>
  typeof v === "object" && v !== null && text((v as RunReview).step) !== null && text((v as RunReview).verdict) !== null;

/** The recorded verdicts; null when the export cannot tell them (or not in a readable shape) or does not name them. */
function reviewsOf({ reviews }: ExportedChange): RunReview[] | null {
  if (!Array.isArray(reviews) || !reviews.every(isVerdict)) return null;
  return reviews.map(({ step, verdict }) => ({ step, reviewType: swReviewType(step), verdict }));
}

/** Red for any rejection, green only when every recorded step approved. */
function reviewGate(reviews: RunReview[] | null): GateState {
  if (!reviews?.length) return "unknown";
  if (reviews.some((r) => r.verdict === "rejected")) return "fail";
  return reviews.every((r) => r.verdict === "approved") ? "pass" : "unknown";
}

/** The requirement of each `FR-xx.yy/ACn` or bare `FR-xx.yy` identifier, once. */
function requirements(impact: unknown): string[] {
  if (!Array.isArray(impact)) return [];
  const ids = impact.flatMap((key) => (typeof key === "string" ? (/^FR-\d+\.\d+(?=$|\/)/.exec(key) ?? []).slice(0, 1) : []));
  return [...new Set(ids)];
}

function runOf(change: ExportedChange): RunDataJoin {
  const evidence =
    typeof change.evidence === "object" && change.evidence !== null ? (change.evidence as Record<string, unknown>) : null;
  const reviews = reviewsOf(change);
  return {
    runId: change.id,
    ts: text(change.delivery?.date),
    source: null,
    intent: change.fix === true ? "bug" : null,
    changeType: null,
    summary: text(change.title),
    description: text(change.intent),
    commit: text(change.delivery?.revision),
    specImpact: null,
    specImpactRaw: null,
    affectedFrs: requirements(change.observed_impact),
    newFrs: [],
    tests: evidence ? testsOf(evidence) : null,
    // The export names no security verdict per change.
    gates:
      evidence || reviews?.length
        ? {
            derived: true,
            test: evidence ? testGate(evidence) : "unknown",
            review: reviewGate(reviews),
            security: "unknown",
            ...(reviews ? { reviews } : {}),
          }
        : null,
    phaseDurations: null,
    campaign: null,
    subIterateId: null,
  };
}

const time = (run: RunDataJoin): number => Date.parse(run.ts ?? "") || 0;

/** Newest delivery first, as the 1.0 log. */
export function swRunBundle(status: SwStatus): RunDataBundle {
  const runs = status.changes
    .filter((change) => change.delivery?.status === "delivered")
    .map(runOf)
    .sort((a, b) => time(b) - time(a));
  return { runs, runCount: runs.length, gradeTrend: [], pipelinePhaseDurations: [], skippedLines: 0 };
}
