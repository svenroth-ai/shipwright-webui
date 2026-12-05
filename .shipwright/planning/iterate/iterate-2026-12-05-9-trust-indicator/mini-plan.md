# Mini-plan: trust indicator on the assistant page (FR-01.80)

## Goal
For an assistant in stage `proposes`, the assistant page shows "N proposals in a row approved" next to the stage. N counts the assistant's most recent operator-decided proposal items; the first declined one stops the count. A hint for the operator's own switch to `acts`: read only, no button, nothing switches.

## Contract consumed
Leadwright `origin/main` 4e1c4b3 (unit 5, PR 194; includes 3A, 3B, 4A, 4B, 4C, 6), read from `lib/leadwright-state-schema.ts` and `lib/item-dispatch.ts`, not from the brief alone:
- The operator's own decision is `decidedBy: "you"` (`OPERATOR_APPROVER`); the brief's word `operator` is wrong. A Go in the session is `operator-turn:<turn>`. Any other value is an assistant approver.
- A decided item has state `approved`, `declined`, `executing`, `done` or `failed`. The vendored schema (e5ea56f) lacks the last three, so a state file holding one reads as `itemsInvalid`. Both vendored files are therefore re-vendored as byte copies of 4e1c4b3.
- An item has `at` (when opened) and no decision time. "Most recent" is by `at`, newest first, ties by item id.

## Steps (TDD)
1. Re-vendor `leadwright-state.schema.json` and `leadwright-cli-contract.json` from 4e1c4b3; record the revision; widen `LeadwrightItemState`.
2. `server/src/external/org/trust-run.ts`: pure `approvedInARow(items, assistantId)`. Counts kinds `task_proposal`, `watcher_answer` (not a `notice`), `message`, `output_approval`; operator decisions only; approved, executing, done, failed count as approved; declined stops; open, gone, other kinds and assistant-approver decisions are skipped.
3. `assistant-page-view.ts`: new field `approvedInARow` (number for `proposes`, null for another stage or when the items slice is invalid), mirrored in `client/src/lib/assistantApi.ts`.
4. `AssistantApprovedRun.tsx`: a status line in the Stage row, shown for a count of 1 or more; no control.

## Rejected alternatives
- A new Leadwright command or a stored counter: the brief forbids it; the count is derivable from the state file the page already reads.
- Counting declines by an assistant approver: they say nothing about the operator's trust.
- Showing "0 in a row": noise; shown only from 1.

## Risks
Ordering by `at` is the opening time; an old item decided late sorts by when it was opened. Acceptable for a hint.
