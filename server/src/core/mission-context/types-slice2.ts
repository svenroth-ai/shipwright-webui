/*
 * core/mission-context/types-slice2.ts — the Tests · Review · Decisions wire
 * shapes (campaign 2026-07-18-mission-artifacts, Slice 2; CONTRACT §6 rows 3–5).
 *
 * Its OWN module rather than more lines in `types.ts`: that file is at 203 LOC
 * against a 300 ceiling, and these three artifacts carry the richest detail
 * shapes in the feature. `types.ts` imports the union members from here, so
 * there is still exactly one `ArtifactDescriptor`.
 *
 * These are the SoT the client mirrors verbatim (ADR-080 / DO-NOT #7 — the two
 * workspaces never import each other), so the producers in `traceability.ts` /
 * `review-state.ts` import the shapes from here rather than declaring twins.
 */

import type { ArtifactBase, MissionTests } from "./types.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/** How a test file moved in the run's own commit. */
export type TestChangeKind = "added" | "modified" | "removed";

/**
 * A requirement a test covers, WITH its fold provenance.
 *
 * `mappedFrom` is set only when the manifest resolved a folded source tag to a
 * surviving parent — a test tagged `covers(FR-01.44)` filed under `FR-01.28`
 * renders "mapped from FR-01.44" (Slice-2 AC2, covers monorepo `trg-5f6a4f74`).
 *
 * `acIds` is a PURE READ of the v4 manifest's optional `ac_id` on each test
 * link — every distinct value seen across this file's cases for this FR,
 * unioned and deduped the same way `mappedFrom` is carried. `[]` means no
 * case for this file+FR carried an `ac_id` — the common case in this repo
 * today (0/33 requirements tag `ac_id` as of iterate-2026-09-09), and MUST
 * read as "not yet tagged", never as "covers no AC". This reader computes
 * no AC binding of its own — it only relays what the manifest already says.
 */
export interface TestFrRef {
  frId: string;
  mappedFrom: string | null;
  acIds: string[];
}

export interface TestRow {
  /** Repo-relative POSIX path. */
  path: string;
  kind: TestChangeKind;
  /**
   * `unit` / `e2e` / … — from the manifest when it knows the file, otherwise
   * inferred from the path, otherwise null. A REMOVED file is never in the
   * manifest (that is what removal means), so its layer is always inferred.
   */
  layer: string | null;
  frs: TestFrRef[];
  /** Test cases the manifest records for this file; null when unknown. */
  caseCount: number | null;
  /**
   * Set only when `frs` is empty because the manifest — read successfully —
   * simply has no entry for this file yet (typically: the file is `added` in
   * this run's own commit, newer than the last manifest regen). Distinct from
   * a genuinely-zero-links file, which cannot occur: every manifest entry that
   * exists carries at least one requirement link. `null` whenever `frs` is
   * either resolved or the absence is already explained at the artifact level
   * (`manifestStatus: "unavailable"`, or a `removed` file, never in the
   * manifest by definition). The UI must render this instead of a bare dash —
   * an unindexed file must never read as "proven to cover no requirement".
   */
  unresolvedReason?: string | null;
}

/**
 * The rows for ONE acceptance criterion — the same file-level rows the RTM
 * table already shows, regrouped by `(frId, acId)` rather than by file. A
 * VIEW, not a second store: every file here already appears in `rows` above.
 */
export interface AcTestGroup {
  frId: string;
  acId: string;
  files: { path: string; kind: TestChangeKind }[];
}

export interface TestsArtifact extends ArtifactBase {
  kind: "tests";
  detail: {
    type: "tests";
    /**
     * Pass/total the run RECORDED (`work_completed.tests`, the same shape
     * `MissionContext.tests` carries) — the reliable CORE signal, present for
     * 182/374 real rows even when the worktree flow shipped `commit:""` and no
     * per-file diff could be built. `null` only when the run recorded no counts
     * at all. The `rows` below are the ENRICHMENT: they exist only when a real
     * commit diff resolved, and are never a precondition for showing the card.
     */
    results: MissionTests | null;
    rows: TestRow[];
    counts: { added: number; modified: number; removed: number };
    /** Aggregate per layer, e.g. `[{layer:"unit",count:4},{layer:"e2e",count:1}]`. */
    byLayer: { layer: string; count: number }[];
    /** True when the row list was capped — the UI must say so, not imply completeness. */
    truncated: boolean;
    /**
     * `unavailable` means the traceability manifest could not be read, so the
     * requirement links on these rows are MISSING, not empty. The rows
     * themselves are still real (they come from git).
     */
    manifestStatus: "ok" | "unavailable";
    evidence?: { status: "available" | "unavailable"; verifiedBehaviors: string[]; completeness: { tested: number; testable: number; untestedTestable: number } | null; note: string | null };
    /**
     * `tagged: false` means no row's manifest link carried an `ac_id` — the UI
     * must render that as "not yet tagged by AC", never as an empty coverage
     * table. `groups` is derived purely from `rows[].frs[].acIds`; it adds no
     * binding this artifact did not already have.
     */
    acCoverage: { tagged: boolean; groups: AcTestGroup[] };
  } | null;
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

/**
 * The five PINNED passes — plus whatever else the producer records.
 *
 * `self` was added once the producer began recording it
 * (`iterate-2026-07-22-mission-review-record`): at trivial and small complexity
 * the Self-Review is the ONLY review that runs, so omitting it showed nothing
 * for the commonest case.
 *
 * The `(string & {})` arm is load-bearing, not laziness
 * (`iterate-2026-07-31-review-record-tolerant-reader`): a record may carry a
 * pass this build has never heard of — the producer's Stage-1 spec-compliance
 * gate is the first — and the reader now renders it instead of reporting the
 * whole record as corrupt. The five literals stay written out because they are
 * still the pinned contract order and still what every label knows by name; the
 * idiom keeps them in autocomplete while admitting the strangers.
 */
export type ReviewType = "self" | "plan" | "code" | "doubt" | "external_code" | (string & {});

/**
 * `not_run`        — a record EXISTS saying the pass did not run.
 * `not_applicable` — it did not APPLY at this size or change shape. Kept
 *                    distinct from `not_run`: "we chose to skip it" and "the
 *                    rules never asked for it" are different facts, and the
 *                    disposition should not have to re-explain which one it was.
 * `unavailable`    — no readable record either way. NOT the same as "clean".
 */
export type ReviewStatus = "completed" | "not_run" | "not_applicable" | "unavailable";

/**
 * How well the reviewer's own output could be itemized.
 *
 * `unstructured` is the load-bearing one: the review RAN and its prose could not
 * be split into findings, so `findingsCount` is 0 for a review that may have
 * found plenty. Rendering that as "0 issues" is the fabrication the whole
 * artifact exists to prevent, which is why this is a field the UI can branch on
 * rather than a sentence buried in `note`.
 */
export type ReviewParseStatus = "structured" | "partial" | "unstructured";

/** Where a row came from — the UI's honesty copy differs per source. */
export type ReviewSource = "record" | "marker";

export interface ReviewFinding {
  severity: string | null;
  /** The finding text itself. */
  title: string;
  /** `path/to/file.ts:42`, pre-joined server-side; null when not located. */
  location: string | null;
  suggestion: string | null;
}

export interface ReviewRow {
  reviewType: ReviewType;
  status: ReviewStatus;
  /** Real count; null when there is no readable record, or none yet. */
  findingsCount: number | null;
  /**
   * Per-finding detail. Populated from the per-run review record; ALWAYS empty
   * on the `marker` path, which records a COUNT only. The UI must never render
   * `[]` as "no findings were found" — see `source`.
   */
  findings: ReviewFinding[];
  provider: string | null;
  completedAt: string | null;
  /** The reviewer's own prose disposition, when one was recorded. */
  disposition: string | null;
  /** Plain-language reason the status is not `completed`. */
  note: string | null;
  /** Null on the marker path and for internal passes, which are not parsed. */
  parseStatus: ReviewParseStatus | null;
  source: ReviewSource;
  /** The finding list was capped — the UI must say so, not imply completeness. */
  truncated: boolean;
}

export interface ReviewArtifact extends ArtifactBase {
  kind: "review";
  detail: {
    type: "reviews";
    /**
     * ALWAYS the five pinned types, in contract order (AC4) — followed by any
     * pass the producer recorded that this build does not know by name, in the
     * record's own key order. "All five, in order" is still guaranteed; "only
     * five" no longer is.
     */
    rows: ReviewRow[];
  } | null;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

/**
 * Where a decision was read from — and therefore how far along it is.
 *
 * `decision_log` — aggregated at release time, so it HAS a sequential ADR number.
 * `drop`         — written at the iterate's F3 as
 *                  `decision-drops/<run_id>_NNN.json`. Real, recorded, and NOT
 *                  yet numbered: `/shipwright-changelog` assigns the number when
 *                  it folds the drop into the log. Measured 2026-07-19, this is
 *                  the state of EVERY unreleased run in this repo (18 of 18).
 */
export type DecisionSource = "decision_log" | "drop";

export interface DecisionEntryView {
  /**
   * `ADR-070` once a release aggregation numbered it; **null** while the
   * decision lives only as a drop. Never fabricated — a plausible
   * next-in-sequence number is one a reader could cite.
   */
  adrId: string | null;
  title: string;
  /** The ADR block's own Markdown — the SECTION, never the whole 639 KB log. */
  markdown: string;
  source: DecisionSource;
}

/**
 * One documentation update of the run (events-drop-files S5b): an entry of
 * `## Architecture Updates` / `## Convention Updates` anchored on the run id
 * (`folded` — already in the doc) or the run's bullet drop file that no release
 * has folded yet (`pending`). Never an ADR: bullets carry no ADR number.
 */
export interface DocUpdateView {
  /** `learnings` only appears on a routed note (its line lands in `conventions.md`). */
  target: "architecture" | "conventions" | "learnings";
  /** `architecture.md` | `conventions.md` (under `.shipwright/agent_docs/`). */
  doc: string;
  /** The one-line Markdown bullet as written. EMPTY for a routed note that was applied: its text is not shown. */
  text: string;
  state: "folded" | "pending";
  /**
   * The doc-inbox routing record of this note (agent-docs B1), when one exists and is answered:
   * what the note became and who answered. `applied: false` = answered, the release has not
   * filed it yet (the bullet is still `pending`).
   */
  routing?: { answer: "rule" | "check" | "constitution" | "delete"; answeredBy: string; applied: boolean };
}

export interface DecisionsArtifact extends ArtifactBase {
  kind: "decisions";
  detail: {
    type: "decisions";
    entries: DecisionEntryView[];
    truncated: boolean;
    /**
     * Drop files that matched this run but could not be read or validated. A
     * half-written drop must not take the artifact down, but it must not vanish
     * either — the UI states the count.
     */
    malformedCount: number;
    /** The run's documentation updates, folded + pending (S5b). */
    docUpdates: DocUpdateView[];
    /** Pending updates held back because another one holds their anchor with other text. */
    docUpdateConflicts: number;
  } | null;
}
