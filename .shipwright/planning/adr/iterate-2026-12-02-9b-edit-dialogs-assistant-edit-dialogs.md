# Assistant settings edited per Leadwright group, with If-Match and a check-first skill change

Run-ID: iterate-2026-12-02-9b-edit-dialogs · Campaign assistant-sessions, WU 9B (AS-14, AS-9) ·
Iterate spec: `.shipwright/planning/iterate/2026-12-02-9b-edit-dialogs.md`

## Context

Since WU 14B the assistant page showed every setting with a disabled Edit and Fix. The operator
could not change an assistant after creating it, and a freshly created assistant had no place to
run the skill check's model step. Leadwright (origin/main 99da696) offers
`state update <id> --group <g> --if-match <rev>` for seven groups, with a stale rev answered by
exit 4 and `error.current`.

## Decision

- One operator route, `POST /api/org/leads/:leadId/settings/:group`, makes one `state update`
  per save with the rev the dialog showed. The server builds the group's change from the dialog's
  fields plus the record it reads now; the output keeps its other fields, and a first budget sends
  only `{window, usd}`. A stale rev is 412 with the record projected to the dialog's fields, before
  any CLI spawn, including when another writer archived the record meanwhile.
- A skill change only follows a skill check. `core/skill-check-ledger.ts` (process memory, 1 h,
  200 entries) records every skill the wizard's `skill check` reported ok. The route refuses any
  other skill with 409, and the dialog offers Save only for the result it shows.
- The Edit dialogs reuse the new-assistant wizard's fields (`wizardFields.tsx`). Stage and status
  change on their rows, following mockup 07. Raising the stage and archiving each ask once inline.
- Fix and "run the model step" create a skill-check task (`--control on` for Fix). A created or
  outcome-unknown task, including a failed fetch, is remembered per assistant and skill for the
  page session.
- A Leadwright CLI that times out or floods output is tree-killed once (`taskkill /T /F` on win32,
  a process-group kill of a detached child on POSIX). If the process still runs after 2 s it is
  killed directly.

## Consequences

The operator edits every setting in the Command Center; a concurrent change is never overwritten.
The ledger binds only the WebUI: Leadwright stores any skill name it is given (real-CLI probe), and
a server restart requires the check again. The gaps are listed under Known gaps in the iterate spec.

## Rejected alternatives

- A: one write of the whole settings object, split server-side into several updates (no single
  If-Match).
- B: the client sends Leadwright's raw `change` (the shape check moves to the browser).
- C: re-running the wizard to replace the record (loses identity, no If-Match).
- D: client-only check-first rule (a direct POST skips it); running the check inside the skill
  save (a minutes-long write).
- E: a check receipt bound to assistant + rev (the check describes the skill, not the assistant).

## Internal Plan Review

opus-plan-reviewer, Ran: yes, medium. 5 fixed (remount-proof duplicate guard, inline confirm on
raising the stage, budget defaults left to Leadwright, body cap, stale rev without spawn),
4 disclosed. Details: iterate spec, same heading.

## Internal Architecture Review

architecture-internal-reviewer, Ran: yes, verdict revise (medium): build option A; the ledger
records only ok checks; "accepted" is client-side and disclosed.

## Architecture Review

External (openrouter): glm revise, openai revise, no reject. Both recommend option A with the
wizard's components (taken) and dropping the ledger. Kept: frozen AC 2 requires the Command
Center to refuse an unchecked skill, which a client-only gate cannot do. Running the check inside
the save costs one to two minutes per switch. The ledger fails closed, and its limits are
disclosed. Reconciliation in full: iterate spec, "Architecture Review".
