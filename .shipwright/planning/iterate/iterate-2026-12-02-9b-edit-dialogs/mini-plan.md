# Mini-plan: WU 9B edit dialogs (iterate-2026-12-02-9b-edit-dialogs)

Spec: `.shipwright/planning/iterate/2026-12-02-9b-edit-dialogs.md`.

## Problem

Since WU 14B the assistant page shows every Edit and the control Fix as disabled placeholders.
Once an assistant is created the operator cannot change it, and a freshly created assistant has
nowhere to run the skill check's model step.

## Approach

1. Server write route `POST /api/org/leads/:leadId/settings/:group`, one Leadwright group per
   request, `--if-match <rev>`, with the secret on stdin through `runLeadwrightOperatorCli`. The
   guards match the wizard's operator routes. The route builds the change server-side from the
   group's fields plus the current record (output keeps its other fields; budget merges).
2. 412 carries a projected snapshot of the record now. The client shows it and offers "Start again
   from this state" (new rev + fields).
3. Skill: a ledger of skills the skill check reported (process memory). The route refuses any
   other skill (409). The client gates Save on a result for the picked skill.
4. Client dialogs reuse the wizard's fields, extracted into `wizardFields.tsx`. The stage is a
   radio group of buttons on its row.
5. Fix / model step: `CheckTaskButton` over the existing wizard route, plus a `control` flag.
6. Carry-overs (14A/14B/9A reviews) as listed in the spec.

## Alternatives considered

- One generic `PATCH /settings` with all fields: rejected. Leadwright's groups are the atomic unit
  and a combined write would need several CLI calls without one If-Match.
- Client-sent `output` object: rejected. The server merges the name into the record's output so a
  stale client cannot drop fields.
- Persisting the skill-check ledger: rejected. Process memory fails closed, and Leadwright's own
  check is the source of truth.
- Trusting the client's "I checked it": rejected. AS-14 says a skill change always runs through
  the check, so the server enforces it.

## Risks

- Group/field mapping drift against LW: covered by the per-group route test that asserts argv + stdin.
- The process-tree kill on Windows: `taskkill` via spawn without a shell (Semgrep spawn-shell-true).
- Concurrent saves from two dialogs: If-Match makes the second one 412, never a silent overwrite.
