/*
 * sw-review-rows.ts — the recorded reviews of a Shipwright 2.0 change as the
 * review rows of the task page.
 */
import type { ReviewFinding, ReviewRow } from "./mission-context/types.js";
import type { SwReviewRecord } from "./sw-change-reader.js";

export const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** A value that is nothing but a commit or content digest: an identifier, never shown to the operator in a row. */
export const isDigest = (v: string): boolean => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(v);

const REVIEW_TYPES: Record<string, string> = {
  "review-plan": "plan",
  "review-code": "code",
  "review-doubt": "doubt",
  "review-cross": "external_code",
  "review-plan-cross": "plan_cross",
  "review-architecture": "architecture",
  "review-approval": "approval",
};

/** The review kind of a step the WebUI has a label for; null otherwise. */
export const swReviewType = (step: string): string | null => (Object.hasOwn(REVIEW_TYPES, step) ? REVIEW_TYPES[step] : null);

/** One row per review kind, as the view has; several records of a kind are read together. */
export function swReviewRows(reviews: SwReviewRecord[]): ReviewRow[] {
  const rows = new Map<string, SwReviewRecord[]>();
  for (const r of reviews) {
    const name = text(r.step);
    if (!name) continue;
    const type = REVIEW_TYPES[name] ?? name;
    rows.set(type, [...(rows.get(type) ?? []), r]);
  }
  return [...rows].map(([reviewType, records]) => {
    const findings: ReviewFinding[] = records.flatMap((r, i) =>
      (Array.isArray(r.findings) ? r.findings : []).map((f) => ({
        severity: f?.blocking ? "blocking" : "note",
        // With several records in one row, each finding says which one it came from (the note lists them in order).
        title: records.length > 1 ? `Review ${i + 1}: ${text(f?.text)}` : text(f?.text),
        location: null,
        suggestion: null,
      })),
    );
    const notes = records.map((r) => {
      const verdict = text(r.verdict);
      const revision = text(r.checked_revision).slice(0, 8);
      const each = Object.entries(r.verdicts ?? {}).map(([id, v]) => `${id} ${text(v)}`).join(", ");
      return [verdict && `Verdict: ${verdict}`, each, revision && `checked at ${revision}`].filter(Boolean).join(", ");
    });
    const unread = records.filter((r) => !Array.isArray(r.findings)).length;
    return {
      reviewType,
      status: "completed",
      findingsCount: findings.length,
      findings,
      provider: [...new Set(records.map((r) => text(r.reviewer_model)).filter(Boolean))].join(", ") || null,
      completedAt: null,
      disposition: null,
      note: notes.filter(Boolean).join("; ") || null,
      parseStatus: unread === records.length ? "unstructured" : unread ? "partial" : "structured",
      source: "record",
      truncated: false,
    };
  });
}
