# Iterate Spec: map every requirement to one capability and every key scenario to a requirement path (U9b2)

- **Run ID:** iterate-2026-12-06-u9b2-capability-map
- **Type:** change
- **Complexity:** medium
- **Status:** implemented
- **Campaign:** intent-pyramid-webui, unit U9b2 (brief: `.shipwright/planning/iterate/campaigns/intent-pyramid-webui/sub-iterates/U9b2-capability-map.md` in the campaign worktree)

## Goal

Connect the Command Center's requirements to its confirmed `intent.md`: a `Capability` column in the FR tables, a `## Scenario paths` table, and the Intent-view criteria that U9a built but could not write into the spec.

## Acceptance Criteria

- [x] AC1: every one of the 40 live FR rows names exactly one `CAP-01..08` of `intent.md` (intent audit P1, P2 clean).
- [x] AC2: all 17 key scenarios have a path of live FRs and every capability is reached by one (P3, P4, P5 clean; P6 reports 0 scenarios without a path). SCN-11's missing part (editing a skill) is written under the table.
- [x] AC3: the shipwright FR-table reader and the webui fold-map parser read the same 40 rows and 39 folds as before; apart from FR-01.59 no name, description, priority, layers or basis cell changed.
- [x] AC4: the three Intent-view criteria stand under FR-01.59; the U9a tests' `@covers` tags name FR-01.59.

**Pre-build AC record (Step 2a):** `.shipwright/planning/iterate/iterate-2026-12-06-u9b2-capability-map/ac-record.jsonl` (three `add` items, owner FR-01.59, decided by rule, unconfirmed by the operator).

## Spec Impact

- **Classification:** modify
- **ADD:** none (no FR-01.81)
- **MODIFY:** FR-01.59 (three criteria, one sentence in the row). All other rows gain the `Capability` cell only.
- **REMOVE:** none

## Decision on the U9a criteria

U9a's tool proposed FR-01.43, FR-01.66 and a new FR-01.81. All three go under **FR-01.59**, the live owner of the folded FR-01.60 (Ship's Log project home): FR-01.43 is the grade badge on the Projects list and board header, FR-01.66 is the Mission tab of a task, and "keeps working when the report is bad" is a property of the same view, not a new function. The wording follows the shipped code, which is narrower than U9a's record on log labels (a capability label only for a single-capability scenario).

## Judgement-call assignments

Listed when a second capability was plausibly defensible.

| FR | Chosen | Alternative |
|---|---|---|
| FR-01.02 task detail viewer | CAP-03 | CAP-01 |
| FR-01.03 project registry and setup wizard | CAP-05 | CAP-01 |
| FR-01.06 settings | CAP-08 | CAP-06 |
| FR-01.33 campaigns lane | CAP-04 | CAP-01 |
| FR-01.45 design-gate review | CAP-02 | CAP-04 |
| FR-01.48 design system | CAP-08 | CAP-01 |
| FR-01.50 glossary and empty states | CAP-08 | CAP-04 |
| FR-01.64 motion system | CAP-08 | CAP-01 |
| FR-01.70 leads org route | CAP-07 | CAP-08 |
| FR-01.72 assistant question in the inbox | CAP-02 | CAP-07 |
| FR-01.74 Codex runtime | CAP-01 | CAP-06 |
| FR-01.78 wake tasks | CAP-07 | CAP-01 |
| FR-01.79 approved watcher answer | CAP-02 | CAP-07 |
| FR-01.80 approvals-in-a-row hint | CAP-07 | CAP-02 |
| FR-01.66 Mission view | CAP-01 | CAP-04 |

**Possible gap in `intent.md` (reported, not changed):** no capability names look, feel and legibility, so FR-01.48, FR-01.50 and FR-01.64 sit under CAP-08 as the nearest fit.

## Internal reviews (plan and architecture)

Both ran (opus), no reject. Applied: SCN-02 also passes FR-01.02, SCN-12 FR-01.10, SCN-13 FR-01.71; the Layers writer was dry-run against the new column order. Recorded: U9a's frozen record named FR-01.43, FR-01.66 and a new FR-01.81 (all unconfirmed); this run puts all three under FR-01.59 and leaves that record as history. Declined: setting FR-01.59 Layers to a bare `unit` (it would turn an advisory binding into a hard gate); rewording a code comment in `fold-map.ts` (no product code in this unit).

## Code review (cascade)

Spec review passed. Code review: one low finding, fixed: the second FR-01.59 criterion named a condition the code never evaluates ("the report does not know the run"); it now says "touched no requirement on any key scenario". The AC record was re-frozen with the corrected text (one superseded line). Doubt review not applicable.

## External-Code-Review-Findings

| Finding | Disposition |
|---|---|
| Judgement calls and the U9a owner decision are not in the reviewed diff | rejected: both are in this spec (excluded from the review payload) and in `result.json` |
| No disposition for U9a's FR-01.66 criterion (high) | rejected: that criterion is the log-label one, now the second line under FR-01.59; U9a had no Mission-view criterion |
| SCN-04, SCN-16 and SCN-17 share one requirement | rejected: they are the New, Adopt and Grade doors of FR-01.51 |
| No parser-compatibility proof in the diff | rejected: probes and intent audit ran (Confidence Calibration) |
| `.gitignore` line is out of scope | rejected: written by the worktree setup, see Design Notes |

## Out of Scope

- Any change to `intent.md`.
- Product code; the Ship's Log document list.

## Design Notes

- `Capability` sits directly after `Area`, the position `shared/fr-authoring.md` names; both readers pick columns by header name.
- `## Scenario paths` sits between the FR tables and `## FR-Fold-Map`.
- The first commit of the branch (`.gitignore` gains the generated `sbom.cdx.json`) was written by the worktree setup, not by this unit's work; it stays because the finalize step would otherwise leave that file untracked.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `01-adopted/spec.md` FR tables | shipwright `fr_table_reader`, `scripts/ci/promote_fr_layers*`, `server/src/core/mission-context/fold-map.ts` | Markdown table |
| `01-adopted/spec.md` scenario table | shipwright `scenario_paths`, intent audit group P | Markdown table |

## Confidence Calibration

- **Boundaries touched:** the two tables above.
- **Empirical probes run:** (1) shipwright reader, base against head: 40/40 rows, 0 rejects, only FR-01.59's description differs; same with BOM and LF endings. (2) webui `parseFoldMap`, base against head: 40 entries and 39 folds identical. Both without finding. (3) intent audit group P on the worktree: P0-P5 clean.
- **Writer probe (after the internal architecture review):** `scripts/ci/promote_fr_layers_io.rewrite_spec_row` dry-run on all 40 rows: each rewritable (Layers is still the last cell), capability, name, text and basis preserved. No finding.
- **Edge cases not probed:** none known for the two table formats.

## Verification

- **Surface:** none
- **Justification:** spec tables and test comment tags only; nothing startable changes.
- **Runner command:** F0 (client and server vitest) via `scripts/f0.py`.
