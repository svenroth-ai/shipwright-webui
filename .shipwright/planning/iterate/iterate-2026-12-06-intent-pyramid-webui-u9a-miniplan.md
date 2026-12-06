# Mini-plan: intent view in the Ship's Log (U9a)

Run: iterate-2026-12-06-intent-pyramid-webui-u9a. Complexity medium. Spec: `.shipwright/planning/iterate/iterate-2026-12-06-intent-pyramid-webui-u9a.md`.

## Work breakdown
1. Server: `core/intent-report-types.ts` (wire types), `core/intent-report-reader.ts` (four states: ok / not_applicable / newer / invalid; hand-written structural validation; ENOENT means not_applicable; one retry on EBUSY/EPERM/EACCES), route `GET /api/external/projects/:id/intent-report` added to the compliance router (the main external router is at its bloat cap).
2. Client: verbatim mirror `lib/intentReportApi.ts` + drift guard test; `hooks/useIntentReport.ts`; pure `lib/intentLabels.ts`; `IntentReportDialog` (grade line verbatim, capability table, scenario list, unassigned, summary); `Intent` group in `ShipsLogDocumentsPanel` (only when report is ok or newer); labels under `LogEntryList` entries as a sibling button; `ShipsLogPage` owns the open state.
3. Tests first for each unit (see spec ACs).

## Test strategy
Reader states and the route contract (server vitest); labels, dialog, panel entry, entry labels (client vitest); mirror drift guard. Existing A16/A16b e2e behaviour unchanged (the Intent group renders only with a report).

## Alternative approach considered
Show the JSON as a document row in the viewer: rejected because it would not give the page-one view or per-entry labels the brief asks for.