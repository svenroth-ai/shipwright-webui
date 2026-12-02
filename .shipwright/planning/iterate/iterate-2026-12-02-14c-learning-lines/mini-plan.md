# Mini-plan: WU 14C, edit and remove learnings lines through the CLI; retire the generic file PUT (AS-11)

Run: iterate-2026-12-02-14c-learning-lines. Campaign assistant-sessions, WebUI unit 14C.
Spec: the campaign sub-iterate file `sub-iterates/14C-learning-lines.md` plus the brief (AS-11, section 5b).

## Goal
On the assistant page every line of "What it learned" can be edited (its words only) or removed through
`leadwright learning edit|remove --line <n> --if-match <hash>` with the operator secret on stdin; a stale line is a
412 that carries the current lines. After this no part of the Command Center writes an assistant's files through the
generic org file PUT.

## Contract consumed (read from Leadwright origin/main 0acb422, `daemon/leadwright-cli-learnings.ts`, `lib/leadwright-cli-contract.ts`, contractVersion 1)
- `learning list <id>` (read, any caller): `{ id, path, lines[{line, text, hash, valid, reason?, folded}], unfolded, listHash, remind, item, reminderError? }`.
  `hash` is the 16-hex If-Match of a line; `listHash` is the fold's.
- `learning edit <id> --line <n> --if-match <hash> --stdin` with `{ text, operatorSecret }`: `text` is the new WORDS only
  (date, tags and pointer are kept; one line, no hidden characters, finished line within 600 code points). Reply: the
  list after the change plus `line`, `changed`.
- `learning remove <id> --line <n> --if-match <hash> --stdin` with `{ operatorSecret }`. Same reply shape.
- Both are operator-only (`runWrite` gate "operator": the secret decides the identity; the audit entry `cli_write`
  names the operator, with `detail` = old/new line or the removed line). A line that changed or moved is exit 4
  `conflict` whose `error.current` is `{ lines, unfolded, listHash }` (no `remind`). Other exits: 3 validation, 5 denied,
  6 not-found, 7 invalid-state, 8 busy (a lock held; retry), 1 failed (`applied` false when the audit entry could not be written).
- The learnings file is resolved by Leadwright (`daemon/leadwright-cli-learnings-target.ts`): `.md` only, no symlink,
  confined below the leads root.

## Changes
1. Server: `routes/org-learning-lines.ts` mounts `POST /api/org/leads/:id/learnings/{edit,remove}` on the start router
   (same operator guard and audit sink as the fold route). The 412 body forwards Leadwright's `current` only through a
   projection (`pickCurrentLearnings`), never the CLI's message. `LearningLineView` gains `hash`; a line without one
   makes the whole list invalid (502). A conflicting fold forwards `current` too.
2. Server carried items: `answerCliOutcome` moved to `core/leadwright-cli-answer.ts` with a caller tag; the list route
   runs through the shared read limiter (coalesced per assistant, capped); `openSync` reaches the learnings routes;
   `leadLearningsReadCore` takes a required `learnings_path` relative to `<leadsRoot>/<id>/` and is confined to that
   folder (a junction cannot reach another assistant), `.md` rule kept and pinned to Leadwright's own refusal.
3. Windows orphans (9B doubt, medium): no taskkill for an exited CLI (PID reuse), pipes released so `close` can fire;
   `onClosed` reports the real end and the skill-check slot is held until then (cap on live processes, with a hold cap);
   the remaining gap (descendants of an exited CLI) is recorded as a Known gap in `leadwright-process.ts`. UNC and device
   skill-check targets are refused.
4. Client: `AssistantLearnedLine` (Edit with a words-only editor, Remove with an in-line confirm, `valid === false`
   marked "not read" and removable only); `AssistantLearned` runs one change at a time, a success replaces the list from
   the reply (no second `learning list`), a 412 replaces it from `current`. `FoldReminders` keeps a slow poll while Leadwright is absent.
   Wizard hardening carried from 9B: `CheckTaskButton` keyed by assistant, key travels with the click, unknown outcome
   for a non-JSON 5xx/2xx; the intent-task failure count is per task.
5. AC 3: `external/org/__tests__/no-leadsroot-file-put.test.ts` greps client and server, and pins the kept part: the
   secret-gated PUT stays for the five shared organisation documents (part of the external API contract), no assistant file.

## Tests
Server: route tests with a scripted spawn (args, stdin, 412 with current, guards, audit), process tests with fake
children, lead-doc-read, AC 3 scan, wiring. Client: line editor, mutation flows, 412, poll interval, wizard memory.
F0.5: API surface run of the new routes against the real Hono app; the live Leadwright suites stay gated and are not run.

## Deferred (recorded as follow-ups in result.json)
Leadwright validating a skill name itself (LW); `--if-match` for approve/decline (LW); Job Object for Windows
descendants; restore preview stage; skill-check ledger keyed by target; AssistantSettings rev after own save.
