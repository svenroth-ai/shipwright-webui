# Iterate Spec: show the intent report, capabilities and key scenarios in the Ship's Log (U9a)

- **Run ID:** iterate-2026-12-06-intent-pyramid-webui-u9a
- **Type:** feature
- **Complexity:** medium
- **Status:** implemented
- **Campaign:** intent-pyramid-webui, unit U9a (brief: `.shipwright/planning/iterate/campaigns/intent-pyramid-webui/sub-iterates/U9a-intent-view.md` in the campaign worktree)

## Goal

The Shipwright side publishes `.shipwright/compliance/intent-report.json` (the dashboard's page one as data). The Command Center reads it, shows an "Intent" entry in the Ship's Log Documents panel that opens a page-one view (grade line, capability table, key scenarios, requirements without a capability, summary), and labels each logbook entry with the capabilities and scenarios its run touched.

## Acceptance Criteria

- [x] AC1 (reader): the reader returns the parsed report for a valid file, `not_applicable` for a missing file or `applicable: false`, a named `newer` state for an unknown (larger) `report_version`, and `invalid` with a reason otherwise; never a throw. Each case has a test (`server/src/core/intent-report-reader.test.ts`, route contract `server/src/external/intent-report-route.test.ts`).
- [x] AC2 (entry): the Intent entry appears in the Documents panel only when the report is `ok` (or `newer`, where the view explains it); a project without a report looks as before (`ShipsLogDocumentsPanel.intent.test.tsx`).
- [x] AC3 (view): the capability table lists one row per capability with the report's own numbers; the grade line shows the report's `grade.line` unchanged, including its contradiction text (`IntentReportDialog.test.tsx`).
- [x] AC4 (labels): each logbook entry shows the scenario labels of the scenarios whose path shares a requirement with the run, plus a capability label where such a scenario belongs to exactly one capability, and nothing when the report does not know the run (`intentLabels.test.ts`, `LogEntryList.intent.test.tsx`).
- [x] AC5: existing readers and the e2e specs A16 and A16b keep their behaviour; the existing component tests run unchanged apart from one hook mock in `ShipsLogPage.test.tsx`.

**Pre-build AC record (Step 2a):** frozen in `.shipwright/planning/iterate/iterate-2026-12-06-intent-pyramid-webui-u9a/ac-record.jsonl`. In `auto` mode the tool assigned the three criteria to FR-01.43, FR-01.66 and a new FR-01.81 (all `unconfirmed`); none of that is written into `spec.md` (see Spec Impact).

## Spec Impact

- **Classification:** none (deliberate deviation, see below)
- **ADD:** none written. The AC record proposes a new FR-01.81 and two criteria under FR-01.43 and FR-01.66.
- **MODIFY:** none written. The behaviour belongs under FR-01.60 (Ship's Log).
- **REMOVE:** none
- **NONE justification:** the campaign brief forbids editing `.shipwright/planning/01-adopted/spec.md` in this unit because three open `wake-session` branches edit it. The requirement text moves into the spec with U9b. Reported to the orchestrator as an open point.

## Out of Scope

- Migrating the webui's own spec and `intent.md` (U9b).
- Dropping `change-history.md` and `sbom.md` from the Documents list.
- Anything on the Shipwright side.

## Design Notes

- Reader `server/src/core/intent-report-reader.ts` sits next to `compliance-reader.ts`; wire types in `intent-report-types.ts`, verbatim client mirror `client/src/lib/intentReportApi.ts` (ADR-080) with a drift guard `server/src/test/intent-report-mirror-sync.test.ts`.
- The route `GET /api/external/projects/:projectId/intent-report` is served by the existing compliance router (`external/compliance/routes.ts`). It is not added to `external/routes.ts`, which is at its bloat-baseline cap.
- No JSON-Schema validator is a webui dependency: `validateIntentReport` is a hand-written structural check of exactly the fields the view reads; unknown keys are ignored (the contract is additive).
- Labels: the report lists per scenario the requirements on its path and their capabilities; a run lists the requirements it touched. A scenario is touched when the two share a requirement. A capability is labelled only when a touched scenario belongs to exactly one capability: the report has no requirement-to-capability list, and a scenario spanning several capabilities says nothing about which the run touched (internal plan and architecture reviewers both flagged the earlier over-attribution; fixed). A run touching only requirements that no scenario passes through gets no label (nothing guessed). Labels follow the current report, not the report at the time of the run.
- The label is one button after the entry (a sibling, not nested in the entry's own button), opening the same dialog as the Documents entry. The page owns the open state.
- Plain words in the view, no acceptance-criteria text unfolded. Reuses existing styles; one small CSS rule for the label.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| shipwright compliance plugin (`intent-report.json`) | `server/src/core/intent-report-reader.ts` | JSON, `report_version` 1 |
| `server/src/core/intent-report-types.ts` | `client/src/lib/intentReportApi.ts` | TypeScript wire types (mirror) |

## Confidence Calibration

- **Boundaries touched:** the report file (producer outside this repo), the server-to-client wire shape.
- **Empirical probes run:** the reader is run against a document built from the published schema's required keys (valid, `applicable: false`, newer version, wrong types, null score, extra key, EBUSY retry, ENOENT); the mirror-sync test compares server and client field by field.
- **Edge cases not probed:** a report produced by the real shipwright writer (not available in this worktree; the producer lives in the sibling repository); acceptable because the fixture follows the schema's required list and the reader ignores additive keys.

## Verification

- **Surface:** web
- **Runner command:** vitest for the touched server and client tests (via f0), plus a headless render of the Ship's Log with a seeded report.
- **Evidence path:** `.shipwright/runs/iterate-2026-12-06-intent-pyramid-webui-u9a/`