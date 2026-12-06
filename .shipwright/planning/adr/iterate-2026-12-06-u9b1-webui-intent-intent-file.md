# The Command Center intent file starts as assumptions

Run `iterate-2026-12-06-u9b1-webui-intent`, campaign `intent-pyramid-webui`, unit U9b1.

## Decision

`.shipwright/planning/intent.md` was written by `intent_write.py draft` from the content the operator accepted
(5 intent statements, 4 non-goals, 8 capabilities, 17 key scenarios), texts unchanged. Every element is
`assumption`. Confirmation records come from the operator dialog and its hook, after the branch is pushed.

The source's draft note and its `## Scenario paths` placeholder are not in the file: the parser rejects any
unknown section or non-element line. Scenario paths are a table in `spec.md` and follow in U9b2.

## Verification

Parser and `intent.schema.json` pass; id, name, text and status match the accepted source for all 34 elements.
Audit group P: P0, P4, P5, P6 pass; P1 advisory (no Capability column yet, 40 live FRs); P2, P3 not applicable.

## Self-Review

All eight items pass or do not apply (recorded in `reviews.json`).

## Architecture Review

External, both reviewers `approve`: one content file for readers that already exist, no new mechanism.

## External-Plan-Review-Findings

| Finding | Disposition |
|---|---|
| Records must be reconciled against all elements after the dialog (high) | accepted, owned by the orchestrator: `intent_write.py confirm` reports unresolved elements |
| Run audit group P explicitly (medium) | accepted-and-fixed: run, see Verification |
| Stage explicit paths and check the final diff (medium) | accepted-and-fixed |
| Record collision with the parallel campaign (medium) | rejected: records are separate files per confirmation and that campaign does not edit `intent.md` |
| Element counts could diverge from the accepted text (medium) | accepted-and-fixed: identity checked against the accepted text, not counts |

## External-Code-Review-Findings

| Finding | Disposition |
|---|---|
| No confirmation records in the diff (high) | rejected for this commit: the operator dialog runs after the push; an agent never writes a record |
| One `.gitignore` line from the worktree setup breaks "no other file changes" (medium) | accepted-and-fixed: reverted on the branch |
| Gate P evidence not visible in the diff (low) | accepted-and-fixed: recorded here |

## Internal review cascade

Stage 1 `spec-reviewer` PASS, Stage 2 `code-reviewer` no code or format defect; Stage 3 not applicable.
Four content findings concern wording the operator accepted, so the text is unchanged and they go to the
confirmation dialog:

| Elements | Finding against `01-adopted/spec.md` |
|---|---|
| SCN-11 (medium) | names a charter edit; FR-01.71 says the lead card no longer offers one |
| INT-02, CAP-02, SCN-02 (medium) | say questions are answered in the inbox; agent questions are answered in the task's terminal |
| CAP-03 (low) | names evidence as editable; editing is limited to Markdown (INT-03, FR-01.35) |
| SCN-16 (low, judgement call) | "what was assumed"; FR-01.51 shows what onboarding would write |
