# Iterate Spec: 9b-edit-dialogs

Run-ID: iterate-2026-12-02-9b-edit-dialogs · Campaign: assistant-sessions, unit WU 9B ·
Status: implemented · Complexity: medium · Branch: iterate/campaign-9B-edit-dialogs (serial, off origin/main 7b6eeb375)

Real spec: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` rev 3
(AS-14, AS-9; decisions 2a.3 and 7; section 6). Unit spec:
`.shipwright/planning/iterate/campaigns/assistant-sessions/sub-iterates/9B-edit-dialogs.md`.

## Goal

Every setting on the assistant page gets an Edit that opens the same wizard step as a dialog:
job/skill (through the skill check), approver, wake + output, roots and budget. The stage is
switched directly on its row, and so is the status (Make inactive / Make active / Archive…, per
mockup 07; see Design Notes). Each save is one `leadwright state update --group <g> --if-match
<rev>` with the operator secret, sent server-side. A lost race shows 412 and the record as it is
now. The job card's single Edit opens the skill step. The control hint's Fix starts
`leadwright skill check-task create <id> --control on`.

## Contract (consumed from Leadwright; read-only)

Read from leadwright `origin/main` (99da696), never from the brief alone:

| What | Where | Shape used |
|---|---|---|
| `leadwright state update <id> --group <g> --if-match <rev> --stdin` | `lib/leadwright-cli-contract.ts`, `daemon/leadwright-cli-state.ts` | stdin `{operatorSecret, change}`; groups `skill` [skill], `approver` [approver], `wake-output` [wake, output], `stage`, `roots` [readRoots, writeRoots], `budget`, `status` (set-status rules, `archived` allowed); ok `{id, assistant, changed}`; stale rev = conflict exit 4 with `error.current` (the record now) |
| `leadwright wake options <id>` | same | `{id, options}`: the picker for an existing assistant (it never offers its own output) |
| `leadwright skill check-task create <assistant\|skill> [--control on]` | `daemon/leadwright-cli-skill.ts` | `{taskId, skill, assistant}`; the task lands on the board as a draft |
| `leadwright skill check <id\|folder>` | same | a folder target is confined to the daemon config's `skillRoots` (denied `skill-outside-roots`) |

## Acceptance Criteria

Frozen pre-build (`iterate-2026-12-02-9b-edit-dialogs/ac-record.jsonl`, owner FR-01.71, mode auto):

1. [x] Given the operator changes when an assistant wakes in the Edit dialog on its page and another
   writer changed that assistant first, when the operator saves, then Leadwright refuses the stale
   change, the dialog says so with 412 and shows the assistant's settings as they are now, and
   nothing the operator typed is written.
2. [x] Given the operator picks another skill for an assistant in the Edit dialog of its job, when
   the skill check has not run on that skill or its result has not been accepted, then the dialog
   cannot save, and the Command Center refuses a skill change for a skill it has not checked.
3. [x] Given the assistant page hints that the skill is not under control, when the operator clicks
   Fix, then Leadwright creates a skill-check task with control on for that assistant and the page
   says it is on the board; when control checks are not set up in Leadwright, Fix is not offered
   and the page says why.
4. [x] Given the skill check's model step was asked for and Leadwright's answer could not be read,
   when the operator looks at the button again, then it stays disabled and points to the board
   instead of inviting a second task; given the step is still waiting, the operator can stop
   waiting at any time.
5. [x] Given a skill check runs longer than its time limit, when the Command Center gives up on it,
   then the whole process tree of the check is ended, not only the Leadwright command.

## Spec Impact

- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.71: the assistant page's settings become editable (five new acceptance criteria above)
- **REMOVE:** none

## Design Notes

- Server: `POST /api/org/leads/:leadId/settings/:group` (`routes/org-assistant-edit.ts`). Guards:
  host allowlist, then the operator-route guard (Origin + audit, shared audit file), then the org
  write guard. Next come the group and body checks, then `requireChartLead`. The route re-reads the
  state file to build the group's change, so the operator only sends what that group names. The
  server takes the rev from the body (the page's `rev`, new on `AssistantPageView`). A conflict is
  412 `{error: "conflict", current}`, where `current` is the record projected through
  `settingsSnapshot` (no host paths beyond the record's own roots). A reply it cannot read is 502
  with `outcomeUnknown`.
- A skill change only counts after its check: the wizard's `GET skill-check` records every skill
  it reported in a process-memory ledger (`core/skill-check-ledger.ts`, 1 h TTL, 200 entries). The
  edit route refuses any other skill with 409 `skill_not_checked`. In the client, Save does not
  exist before a check result for the picked skill.
- Dialogs reuse the wizard's fields (`wizardFields.tsx`, now shared by WakeStep/PlaceStep) and its
  rules (`buildWake`, `budgetUsd`, `isAbsolutePath`). Wake + output form one dialog because they
  form one Leadwright group, and so do reads + writes. The wake picker for an existing assistant
  is `wake options <id>` (`GET wake-options?for=<id>`).
- **Design decision: status follows mockup 07, not an Edit dialog.** The unit spec lists status
  among the Edits, but the approved mockup 07 (marker 3, `frames/07-assistant.assistant-edit`)
  shows the Status row with inline "Make inactive" and "Archive…" and no Edit (marker 1's Edits
  are wakes, hands on, approved by, reads, writes and budget). The wizard also has no status step
  to open. So the row offers "Make inactive" (or "Make active" for an inactive assistant, which
  the mockup does not draw) and "Archive…", which asks once inline. Each is one `state update
  --group status` with If-Match; archiving leaves for `/org`. Raised by the Stage-1 spec review.
- The stage is switched on its row; raising it (more autonomy) asks once inline, like 14A's restore.
- Fix and the job Edit's "Run the model step as a task" share `CheckTaskButton` over the wizard's
  `POST skill-check-task` (`control: true` appends `--control on`). With control status failing
  as `skill-check-root-unset`, the page explains this and offers no Fix.
- Every save, failed ones included (a lost reply may have saved), invalidates `assistantKeys.page`.
  A skill save also invalidates `assistantKeys.skill` and `assistantKeys.control`. Fix re-reads
  control. Archive… (on the Status row) navigates to `/org`.
- Carry-overs closed: LaterButtons removed (14B); `pickSkill` checks `reply.skill` against the
  state file (14B); restore-preview 409 `changed_meanwhile` when the stage moved (14A doubt);
  OrgArchivedList maps 404 `leadwright_absent` (14A doubt). From the 9A final review: a wiring
  test covers four operator POSTs (wizard + edit) in one audit file with no `.1`; the
  outcome-unknown create stays disabled and points to the board; "stop waiting" is offered
  whenever pending; the timeout kills the process tree (win32 `taskkill /t /f` via spawn without
  a shell, POSIX group kill on a detached child); the skill-check task names its skill when another
  skill is picked later; mount.ts indentation and the double JSDoc are fixed.

## Known gaps (recorded, not fixed)

- "Stop waiting" while the model-step task is still pending relaxes 9A's AC3 (Finish waited for
  the task). This is deliberate (9A final review): the operator decides, the task stays on the board.
- NG items (non-goals) of the intent are display-only: Leadwright stores none of them (9A).
- Mockup 07's skill description and the "n of m" line are not taken (optional per 14B).
- `GET skill-check?target=<folder>` is not limited in the WebUI: Leadwright confines a folder
  target to the daemon config's `skillRoots` (`skill-outside-roots`), which is the safety boundary.
- The skill-check ledger is process memory: after a server restart a skill must be checked again
  before it can be saved (fail-closed). It is keyed by skill name, not by assistant or folder: a
  check of skill `x` lets any assistant be switched to `x` within the hour. The server enforces
  "the check ran and Leadwright answered ok" (a failed check is a CLI refusal and records
  nothing). "Its result was accepted" is the operator's "Use /x" click in the dialog, enforced in
  the client only. The ledger also binds only the WebUI: the Leadwright CLI with the operator
  secret can still set any skill.
- Leadwright does not refuse a second open skill-check task. The WebUI remembers a created or
  outcome-unknown task per assistant for the page session; a full reload forgets it.
- A timed-out check frees its concurrency slot when the CLI is given up on, while `taskkill /T`
  (or the POSIX group kill) is still ending the tree. POSIX Leadwright children are now spawned
  detached, so a Ctrl-C to the dev server's process group no longer reaches them; there is no
  shutdown sweep.
- Read and write roots accept any absolute folder, including a drive root or a UNC share.
  Leadwright is the boundary (absolute paths on the host OS); the WebUI adds no stricter rule.

## Out of Scope

Approve/Decline items (14D, 6); Fold (10); editing learning lines (14C); a watched-projects field
(LW 3); renaming or re-parenting an assistant (not a state-update group).

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `routes/org-assistant-edit.ts` (argv + stdin `{operatorSecret, change}`) | Leadwright CLI `state update` | CLI contract v1 |
| Leadwright CLI reply / conflict `error.current` | `routes/org-assistant-edit.ts` via `core/leadwright-cli-client.ts` | CLI contract v1 JSON |
| `routes/org-assistant-edit.ts` (`types/org-assistant-edit.ts`) | `client/src/lib/assistantEditApi.ts` | HTTP JSON, mirrored types (schema-sync test) |
| `routes/org-assistant-wizard.ts` `skill-check` | `core/skill-check-ledger.ts` -> edit route | in-process |

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** guards, If-Match/412, the projected snapshot and the stdin-only secret are sound. Gaps: duplicate-task protection reset on remount, a one-click raise to `acts`, "accepted" enforced only in the client, Leadwright budget defaults copied into the WebUI.
- **Findings:**
  - architecture/medium: the outcome-unknown/created state was local to one mounted button. **Fixed**: remembered per assistant for the page session (test: reopening the dialog offers no second task).
  - security/medium: the stage could be raised to `acts` in one click, while 14A's restore asks. **Fixed**: raising asks once inline; lowering stays one click.
  - completeness/medium: the server enforces "checked", not "accepted". **Disclosed** (Known gaps); AC2's server sentence says "checked".
  - architecture/medium: DEFAULT_BUDGET duplicated Leadwright's thresholds. **Fixed**: a new budget sends only `{window, usd}`. Leadwright's schema requires only `window`, defaults the thresholds and allows `usd: null`.
  - security/low: the body was read before its size check. **Fixed**: `bodyLimit` 32 KiB (413).
  - architecture/low: a stale rev cost a CLI spawn. **Fixed**: 412 with the record now, before spawning.
  - architecture/low: the ledger is keyed by name only and reused across assistants. **Disclosed**.
  - performance/low: the slot is freed before the tree dies; POSIX detached children have no shutdown sweep. **Disclosed**.
  - completeness/low: drive roots and UNC paths are accepted as roots. **Disclosed** (Leadwright is the boundary).
- **Known limitations:** the four disclosed items above.
- **Status:** 5 fixed, 4 disclosed

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium (verdict revise)
- **Summary:** build it; option A (one If-Match `state update` per group, change built server-side) is the smallest thing that meets AS-14; the in-memory ledger is a proportionate guard. Gap: "accepted" is client-only.
- **Findings:** completeness/medium "ledger records any readable check": rejected-with-reason. A failed check is a Leadwright refusal, `projected()` builds no view for it, and nothing is recorded. Only an ok reply counts; "accepted" is disclosed as client-only. security/low "the ledger is filled by a GET without the operator guard": disclosed. The GET refuses cross-site/same-site fetches (wizard read guard), and the write itself is operator-guarded. complexity/low "carry-overs widen the unit; AC5 under FR-01.71": accepted for this unit; a follow-up should move AC5 to the skill-check transport's FR.
- **Status:** 0 fixed, 2 disclosed, 1 declined

## External Plan Review (openrouter: glm approve, openai revise)
| Finding | Severity | Disposition |
|---|---|---|
| openai: process-wide ledger lets an old or other-assistant result authorise a save; bind the result to assistant + rev | high | rejected-with-reason: a check result describes the skill, not the assistant; the TTL bounds staleness; disclosed in Known gaps |
| openai: switching to a skill the assistant does not own could deadlock on the model task | high | rejected-with-reason: Save is gated on the synchronous `skill check` (runs on any skill or folder before assignment); the model step is offered afterwards from the same dialog |
| openai/glm: verify wake+output is one Leadwright group and conflict maps to 412 with a usable record | medium | accepted-and-fixed: checked against LW origin/main 99da696 (`UPDATE_GROUPS`, conflict `error.current`); route tests assert argv/stdin per group |
| openai/glm: Fix with `skill-check-root-unset`, duplicate task after outcomeUnknown | medium | accepted-and-fixed: no Fix and an explanation for that reason; disabled + board pointer, remembered across remounts |
| openai: folder-target skill-check GET lacks the operator guard | medium | rejected-with-reason: Leadwright confines folder targets to `skillRoots`; the GET refuses cross-site/same-site; recorded in Known gaps |
| glm: unknown group must be refused server-side | medium | accepted (already): `EDIT_GROUPS` whitelist, 400 `invalid_group`, tested |
| glm: ledger never expires | medium | rejected-with-reason: 1 h TTL, 200 entries (`skill-check-ledger.ts`) |
| glm: secret sent for every group | low | rejected-with-reason: Leadwright's `state update` requires the operator secret for every group |

## Architecture Review (external; glm revise, openai revise)
- **Verdicts:** glm revise, openai revise (no reject; the unit continues).
- **Smallest thing that would do (both):** option A with the dialogs built from the wizard's components. Both want the process-memory ledger dropped: glm enforces the rule in the client only, openai runs the skill check inside the skill save.
- **Reconciliation:** dialogs reuse the wizard's field components (`wizardFields.tsx`, shared with WakeStep/PlaceStep) and the wizard's `SkillPicker`/`IntentPanel`. Accepted. The ledger is **kept**. AC2 (frozen pre-build) requires that the Command Center refuse a skill change for a skill it has not checked, and a client-only gate does not meet a direct POST. Running the check inside the save turns a ~1 s write into a one-to-two-minute request (the skill's own tests run) and doubles every switch's cost. The ledger is about 45 lines, fails closed on restart, and its limits (name-keyed, WebUI-only, process memory) are disclosed in Known gaps. If it ever needs persistence, reconsider instead of growing it.

## Confidence Calibration

- **Boundaries touched:** the four pairs in Affected Boundaries.
- **Empirical probes run.** These used the real Leadwright CLI at origin/main 99da696, exported
  with `git archive` into a scratch folder, with a temp leads folder and a temp secrets folder.
  The tests are `server/src/routes/__tests__/org-assistant-edit.leadwright.test.ts`, gated by
  `SHIPWRIGHT_LEADWRIGHT_CHECKOUT` (5 tests, 79 s, green):
  1. Wake + output round trip through the route: the state file holds the new event wake and
     output name, `output.check` is kept, and the rev moved on. The reply rev equals the file's.
     No finding.
  2. Leadwright's own If-Match with a stale rev: exit 4 `conflict` whose `error.current`
     `settingsSnapshot` projects to a usable snapshot (rev, stage, output). Nothing was written.
     No finding.
  3. First budget: `{window, usd}` only. Leadwright accepts it and stores the window; `usd: null`
     (no cap) is accepted. No finding; this settled the plan reviewer's open contract question.
  4. Roots (absolute temp folder), approver = the superior, stage, then status archived, each as
     the route sends it: all 200 and in the file. No finding.
  5. Skill group with a ledger-recorded name. **Finding (boundary, not a code bug):** Leadwright
     stores a skill name it does not know. With no skill roots configured, it does not check
     that the name exists. So the WebUI's check-first ledger is the only guard for AS-14's
     "always through the skill check", which confirms why the ledger exists. The probe asserts
     this behaviour; a follow-up for Leadwright is in result.json.
  The finding needed no code change; probe 5 was re-run and now asserts it. Probes 1-4 found
  nothing, and two consecutive probes found nothing: asymptote reached.
- **Edge cases not probed:** a Leadwright busy (exit 8) refusal under a real concurrent writer
  (mapped by B2's tested table); the Windows `taskkill /T` against a real long-running check
  (unit-tested through the spawn seam; Leadwright's own `skill-check-process.ts` uses the same
  command); a real phone.

## Self-Review

1. Spec Compliance: pass. All five ACs are implemented and tested. Every binding carry-over (14B, 9A, 14A doubt, 9A final review) is closed or recorded in Known gaps.
2. Error Handling: pass. Every CLI outcome maps to a status: conflict 412 with a snapshot, validation 422 with Leadwright's sentence, denied as a slug, busy 409, failed or unreadable 502 with `outcomeUnknown`. Every save, failed ones included, re-reads the page.
3. Security Basics: pass. Host allowlist, operator-route guard (audited), org write guard, then a 32 KiB body cap, all before parsing. Chart membership is checked before any spawn. The secret goes on stdin only, and no host path or free CLI text reaches the browser except the record's own roots. The tree kill spawns without a shell.
4. Test Quality: pass. Route tests run the real B2 client over a scripted spawn, and the wiring test covers the real guard chain with one audit file. The jsdom page tests assert the exact request bodies, and the schema-sync test guards drift.
5. Performance Basics: pass. A stale rev costs no spawn. The wake picker loads only for the wake dialog. A skill check runs only on click, single-flight and capped.
6. Naming & Structure: pass. The route, the ledger, the dialog state and the dialogs each have their own module. The wizard fields are extracted once and shared, and no new file is over 300 LOC.
7. Affected Boundaries: pass. The argv and stdin per group are asserted against Leadwright's `UPDATE_GROUPS` (origin/main 99da696). The conflict `error.current` is projected and round-tripped into the client's restart. The server and client types are mirrored with a sync test.

## Review Findings

| Pass | Finding | Disposition |
|---|---|---|
| spec (opus), round 1 | Status row used an Edit dialog; mockup 07 marker 3 shows inline Make inactive / Archive… | accepted-and-fixed: inline actions, Archive asks once; design decision recorded |
| external code (openai) | a recent check of the same skill name authorises a save; wants a receipt bound to assistant + rev | rejected-with-reason: see Architecture Review reconciliation; disclosed in Known gaps |
| external code (openai) | another writer archived the record while the dialog was open: 403 instead of 412 | accepted-and-fixed: the stale-rev 412 is checked before the chart gate (tested) |
| external code (openai) | the Fix memory, keyed by assistant only, hides Fix after a switch to another skill | accepted-and-fixed: keyed by assistant + skill, read on every render |
| external code (openai) | a dropped response (NetworkError) left Fix enabled; a retry could duplicate the task | accepted-and-fixed: `writeOutcomeUnknown` counts a failed fetch; the text says so (tested) |
| external code (openai) | a non-skill save refreshed only the page; Fix only control | accepted-and-fixed: every save and Fix invalidates page, skill and control (14B carry-over) |
| external code (glm) | the skill dialog's "Start again" kept the old skill as its baseline | accepted-and-fixed: `currentSkill` adopts the snapshot's skill |
| external code (glm) | the pre-spawn 412 assumes rev strictly increases | rejected-with-reason: Leadwright bumps rev on every write; its If-Match stays the authority |
| external code (glm) | restore-preview compares `gated.stage ?? "watches"` with the preview's stage | rejected-with-reason: both sides read the same state-file record; the 409 errs on the safe side (asks again) |
| external code (glm) | schema-sync regex `[^}]*` would truncate an interface with a nested `}` | disclosed: today's interfaces have none; follow-up |
| external code (glm) | the Fix memory never clears when the skill comes under control | rejected-with-reason: once under control the hint and its Fix are not shown; a changed skill is a new key |
| code (opus) | every settings dialog read `wake options --new` | accepted-and-fixed: only the wake dialog reads it (test asserts none for budget) |
| code (opus) | the skill Edit showed a cached check result (shared key, staleTime Infinity) without running the check | accepted-and-fixed: every click runs the check (cache entry removed first); test asserts a second GET after reopening |
| code (opus) | dialog body hand-rolled its scroll (CLAUDE.md rule 24) | accepted-and-fixed: `ModalScrollBody` in a `flex min-h-0 flex-1 flex-col` wrapper |
| code (opus) | REASON_SLUG / CONTROL_RE duplicated | accepted-and-fixed: exported from the wizard route and imported |
| code (opus) | a failed save fetch claimed the server was unreachable | accepted-and-fixed: unknown-outcome wording |
| code (opus) | the detached intent task said "this skill" after another skill was picked | accepted-and-fixed: names its skill; a different skill gets its own create |
| code (opus) | the Fix memory is a module Map outside React/Query | disclosed: follow-up (since the doubt fix, Fix and the model step share a key; they are never on screen together, because the dialog is modal) |
| doubt (opus) | past the output cap every chunk spawned another tree kill (a taskkill storm on win32), and chunks were kept after settling | accepted-and-fixed: the kill is latched and chunks after settling are dropped (test: 20 chunks, one tree kill) |
| doubt (opus) | win32 kill had no fallback when taskkill starts but fails | accepted-and-fixed: after 2 s a still-running Leadwright process is killed directly (test with fake timers) |
| doubt (opus) | Fix and the dialog's model step had separate memory keys, so two tasks for one skill were possible | accepted-and-fixed: keyed by assistant + skill |
| doubt (opus) | a self-caused 412 on the stage/status rows read as "someone else" | accepted-and-fixed: worded neutrally ("changed since the page was read, by you or someone else") |
| browser (F0.5) | after Escape, focus did not return to the Edit button (the dialog unmounts with its root; the page re-read) | accepted-and-fixed: the frame refocuses its opener by test id (Playwright asserts it) |

## Verification (medium+)

F0 in WSL (full server + client vitest). F0.5: Vitest route tests drive the real edit and wizard
handlers with the real B2 client over a scripted spawn; jsdom page tests drive every dialog, the
stage switch and the Fix end to end through a stubbed fetch. The gated real-CLI probes (Confidence
Calibration) run the route against Leadwright itself in a temp folder. No real `~/.claude/leads`
is touched.
