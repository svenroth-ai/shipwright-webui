# Iterate Spec: 10-fold-learnings

Run-ID: iterate-2026-12-01-10-fold-learnings · Campaign: assistant-sessions, unit WU 10 ·
Status: implemented · Complexity: small (floor; Step 3.4 kept small) · Branch: iterate/campaign-10-fold-learnings (serial, off origin/main 03e214463)

Real spec: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` rev 3 (AS-16; decision 2a.10
"fold learnings only on the operator's click, the inbox reminds from 5 lines"; 5a `items`, 5b, 5c). Approved
mockup: PR #639, `origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html`
(the `.ax-fold` row: primary button "Fold into the skill" + "A skill change: the skill check reviews it, you confirm.").
The Inbox mockup (`01-inbox.html`) has no fold row; the reminder reuses the Inbox's existing banner look.

## Goal

The Fold button under What it learned (placed disabled by WU 14B) folds the assistant's unfolded learnings through
the Leadwright CLI with the operator secret, showing a pending state while the CLI runs; the list then reads folded.
Nothing folds automatically. The Inbox shows a reminder, with a link to the assistant's page, for every assistant
whose open `learning_fold` item says it has five or more unfolded lines.

## Contract (consumed from Leadwright; read-only)

Read from leadwright `origin/main` (LW 10, 320be4b, #161; tick reconcile from LW 3, 98c4d44 #170), never from the brief:

| What | Where | Shape used |
|---|---|---|
| `leadwright learning list <id>` | `schemas/leadwright-cli-contract.json` `commands["learning list <id>"]` + reply arm `command: "learning list"`; `daemon/leadwright-cli-learnings.ts` | read, any caller; `{contractVersion: 1, ok, command, id, lines[{line, text, hash, valid, reason?, folded}], unfolded, listHash, remind, item, reminderError?, path}`; reconciles the one `learning_fold` item |
| `leadwright learning fold <id> --if-match <listHash>` | same contract, `commands["learning fold <id> --if-match <listHash>"]`; `daemon/leadwright-cli-learnings.ts` | operator only (secret in stdin `operatorSecret`); reply as list plus `folded[]`, `changed`; a list that changed since it was read = conflict exit 4 (`error.current` carries the lines); the open `learning_fold` item is approved |
| hashes | LW `lib/learnings-lines.ts` `LINE_HASH_RE = /^[0-9a-f]{16}$/`, `foldListHash` | `listHash` = 16 hex of the unfolded lines |
| reminder item | vendored `server/src/vendor/leadwright/leadwright-state.schema.json` `$defs.Item` (`kind: learning_fold`, `state: open\|gone\|approved\|declined`); LW `lib/learning-fold-reminder.ts` | exactly one open per assistant while `unfolded >= 5` (`LEARNING_FOLD_REMIND_AT`); reconciled by `learning list\|edit\|remove\|fold` and by the daemon's tick (`daemon/tick.ts`, LW 3) |
| `learnings_path` | LW `lib/assistant-org.ts` `assistantLearningsRelPath` | relative to `<leadsRoot>/<id>/` (found by the empirical probe; see Confidence Calibration) |

The vendored CLI contract already lists the learnings commands (WU B2 vendored it); nothing is re-vendored and
`server/src/vendor/leadwright/` is untouched.

## Acceptance Criteria

Frozen pre-build (`iterate-2026-12-01-10-fold-learnings/ac-record.jsonl`, owner FR-01.71):

1. [x] Given an assistant with five lines it learned that are not folded into its skill yet, when the operator opens
   the Inbox, then a reminder to fold them shows with a link to that assistant's page; given four such lines, no
   reminder shows.
2. [x] Given the assistant page lists what the assistant learned, when the operator clicks Fold into the skill, then
   the button shows that Leadwright is working, Leadwright folds the lines the operator saw, and the list then reads
   folded; nothing is ever folded without that click.

## Spec Impact

- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.71 — What it learned folds on the operator's click; the Inbox reminds from five unfolded lines
- **REMOVE:** none

## Design Notes

- Routes (`server/src/routes/org-learnings.ts`): `POST /api/org/leads/:id/learnings/list` (no secret; a POST because
  the command reconciles Leadwright's item, and no new GET spawns the CLI; host allowlist + `orgWriteGuard`),
  `POST /api/org/leads/:id/learnings/fold` (operator: host allowlist + `orgWriteGuard` + the unchanged operator-route
  guard; `runLeadwrightOperatorCli`), `GET /api/org/learning-fold-reminders` (B1's reader, no CLI). The fold route is
  registered on the 4A1 start router in `external-routes-wiring.ts`, sharing ONE operator-route audit sink with the
  start route (a second sink over the same file would rotate the first one's live file), so the grandfathered
  `external/routes.ts` is unchanged.
- The CLI's host `path` is never forwarded; refusals reach the browser as status, code and slug reason only
  (`answerCliOutcome`, extracted from 14B's `cliRead`, which now uses it).
- Reader: `items` validated on its own (`core/leadwright-state-items.ts`), like 14B's outputs; a damaged items subtree
  answers 502 on the reminder route only.
- Client: `components/org/assistant/AssistantLearned.tsx` (lines with a "folded" tag, caption "N not folded yet" /
  "all folded", primary button per mockup, "Folding…" + `aria-busy` while running; off while the list is read again
  so a stale hash is never sent; list `staleTime` 30 s, no retry). After a fold (or a failure) it invalidates
  `["org","lead-learnings",id]` (the list key sits under it) and the reminder key. When the CLI cannot list, the
  file is shown read-only through the existing route and Fold is off with the reason; a failed re-read never
  leaves the old list (or its hash) foldable.
- The raw read `GET /api/org/leads/:id/learnings` now resolves `learnings_path` below `<leadsRoot>/<id>/`, as
  Leadwright does (probe 1 below); the shared test fixture's default `learnings_path` is `learnings.md`.
  Inbox: `pages/inbox/FoldReminders.tsx` above the project groups, counted in "(N open)", polled every 30 s;
  404 `leadwright_absent` shows nothing, a damaged state file is said, a request that never reached the server adds
  no banner.

## Out of Scope

- Approve / Decline / Discuss on the reminder (WU 14D) and the general items aggregator (WU 6).
- Folding the lines into the SKILL.md itself (the skill check, a later step); the fold only marks lines folded.
- The plain-http Tailscale case for the operator guard (WU 4A3 extends the guard; not changed here).

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Leadwright CLI `learning list` / `learning fold` (stdout) | `server/src/routes/org-learnings.ts` `pickLearningList` via `core/leadwright-cli-client.ts` | JSON reply, contract v1 |
| `server/src/core/leadwright-cli-client.ts` `runLeadwrightOperatorCli` (stdin) | Leadwright CLI | one JSON object `{operatorSecret}` |
| Leadwright `lib/learning-fold-reminder.ts` (`leadwright.json` `items`) | `server/src/core/leadwright-state-items.ts` / `foldReminders` | JSON, vendored schema `Item` |
| `routes/org-learnings.ts` | `client/src/lib/learningsApi.ts` | JSON views (`types/org-learnings.ts`, schema-sync test) |

## Self-Review

1. Spec Compliance — pass: both frozen ACs implemented and tested (unit + gated real-CLI test).
2. Error Handling — pass: every CLI outcome maps through `leadwrightCliHttp`; 412 re-reads; broken state is said, absent hides.
3. Security Basics — pass: secret only on stdin; fold behind the operator-route guard; list behind `orgWriteGuard`; id gated before any spawn; no host path or CLI message reaches the browser.
4. Test Quality — pass: route, wiring (shared audit sink), schema-sync, client page/sheet/Inbox tests, and a real-CLI test of both ACs.
5. Performance Basics — pass: list spawns once per page view (30 s stale time, no retry); the Inbox reads the state file only (mtime cache).
6. Naming & Structure — pass: new files under 300 lines; the reader kept at exactly 300.
7. Affected Boundaries — pass: producer/consumer pairs above; a real round trip (5 / 4 lines, stale hash 412, fold, reminder closes) ran against the Leadwright CLI.

## Confidence Calibration

- **Boundaries touched:** the four pairs above.
- **Empirical probes run:**
  1. Real CLI `learning list` via the route with a fixture `learnings_path` at `<leadsRoot>/planner/learnings.md`:
     zero lines. Finding: Leadwright resolves `learnings_path` below `<leadsRoot>/<id>/`. Test fixtures corrected,
     and (after the external code review named the same gap in the fallback) the raw read
     `GET /api/org/leads/:id/learnings` resolves it the same way.
  2. Real CLI, file at `<leadsRoot>/planner/planner/learnings.md`: 5 lines -> `remind: true`, the reminder route lists
     the item Leadwright wrote (validates against the vendored `Item`); 4 lines -> no reminder. No finding.
  3. Real CLI full round trip with a temp secrets folder (`secrets init --config`): stale hash -> 412 `{error:"conflict"}`;
     right hash -> 200, all lines folded, no secret path in the body; list again -> 0 unfolded; reminder closed;
     operator-route audit `passed,passed`. No finding.
  Two consecutive probes without a finding after the fix: asymptote reached. Probes 2 and 3 are kept as
  `server/src/routes/__tests__/org-learnings.leadwright.test.ts` (runs with `SHIPWRIGHT_LEADWRIGHT_CHECKOUT`).
- **Edge cases not probed:** a CLI killed mid-fold (outcome unknown): the client re-reads the list on any failure, and
  Leadwright's own audit records what was folded; plain-http Tailscale (guard refuses; 4A3).
- **Test Completeness Ledger:**

  | # | Testable behavior | Disposition | Evidence |
  |---|---|---|---|
  | 1 | List route runs `learning list <id>` without a secret and projects lines/unfolded/listHash/remind, no host path | tested | org-learnings.test.ts::runs `learning list <id>` with no secret |
  | 2 | List route refuses malformed replies (502) and an unset checkout (503) | tested | org-learnings.test.ts::refuses a reply without a usable list hash |
  | 3 | No CLI for archived/unknown/malformed ids | tested | org-learnings.test.ts::never runs the CLI for an archived |
  | 4 | List route behind orgWriteGuard (cross-site/same-site 403, non-JSON 415) | tested | org-learnings.test.ts::is mounted on the /api/org router behind its write guard |
  | 5 | Fold runs `learning fold <id> --if-match <hash>`, secret on stdin only, reply reads folded, audited | tested | org-learnings.test.ts::folds exactly the list the operator saw |
  | 6 | Stale list -> 412 conflict without the CLI message | tested | org-learnings.test.ts::a list that changed since the operator saw it |
  | 7 | Fold refused without same-origin + trusted Origin, before the CLI, audited | tested | org-learnings.test.ts::refuses without a same-origin browser request |
  | 8 | Fold refuses bad hash/body, non-chart id, disallowed host | tested | org-learnings.test.ts::refuses a missing or malformed list hash |
  | 9 | Secret unavailable -> 503 without the file name | tested | org-learnings.test.ts::says the operator secret is unavailable |
  | 10 | Reminder route: open item shown, gone/approved not | tested | org-learnings.test.ts::shows the open learning_fold item |
  | 11 | Reminder route: only learning_fold, non-archived, oldest first | tested | org-learnings.test.ts::lists only learning_fold items |
  | 12 | Reminder route: absent 404, damaged items 502, org chart still loads | tested | org-learnings.test.ts::answers 404 leadwright_absent |
  | 13 | Fold route mounted with ONE shared audit sink | tested | external-routes-wiring.test.ts::mounts the fold route on the start router |
  | 14 | Server/client view types in sync | tested | org-learnings-schema-sync.test.ts (4 cases) |
  | 15 | Fold click: pending state, folds the shown hash, list reads folded, invalidates | tested | AssistantLearned.test.tsx::folds exactly the listed lines |
  | 16 | 412: said, list re-read, Fold off until the fresh list arrives | tested | AssistantLearned.test.tsx::a list that changed since it was shown |
  | 17 | Fold off when nothing to fold | tested | AssistantLearned.test.tsx::keeps Fold off when nothing is left |
  | 18 | CLI cannot list: file read-only, Fold off with reason | tested | AssistantLearned.test.tsx::shows the file read-only |
  | 19 | Plain-words refusal texts | tested | AssistantLearned.test.tsx::names the guard, the secret and a busy file |
  | 20 | Inbox: reminder with link, counted; none -> empty Inbox | tested | FoldReminders.test.tsx (AC1 cases) |
  | 21 | Inbox: absent hides, broken said, offline adds no banner | tested | FoldReminders.test.tsx (presence cases) |
  | 22 | Real CLI: 5 lines remind, 4 do not, an open reminder closes at 4; fold round trip | tested | org-learnings.leadwright.test.ts (3 cases, gated, run locally against LW 320be4b+) |
  | 23 | Assistant page renders the list (no disabled Fold placeholder) | tested | AssistantPage.test.tsx::names the settings |
  | 24 | 412 then a failed re-read: old hash never foldable, file shown read-only | tested | AssistantLearned.test.tsx::after a 412 whose re-read fails |
  | 25 | Raw file unreadable in the fallback is said | tested | AssistantLearned.test.tsx::says when the file cannot be read either |
  | 26 | Inbox drops reminders it showed once state is absent or broken | tested | FoldReminders.test.tsx::drops a reminder it showed |
  | 27 | Raw read resolves learnings_path below the assistant's folder | tested | org-docs.test.ts::serves the file the assistant's learnings_path names below its own folder |
  | 28 | Inbox quiet (no warning, no polling) when the server refuses Org routes off loopback | tested | FoldReminders.test.tsx::stays quiet when the server is bound beyond loopback |
  | 29 | Backslashes in learnings_path read the same file as Leadwright; schema refusals pinned | tested | org-docs.test.ts::reads a learnings_path written with backslashes; ::refuses an absolute or non-.md |
  | 30 | Real browser: Inbox reminder link, read-only fallback, Folding… then folded | tested | client/e2e/flows/fold-learnings.spec.ts (2 cases) |

- **Confidence-pattern check:** depth — one finding (probe 1), then two clean probes; breadth — 30 rows, 0 untested-testable.

## Verification

Browser Verify (frontend changed): `client/e2e/flows/fold-learnings.spec.ts` plus the 14B assistant-page and Org page
specs through the isolated stack (ephemeral HOME, no production server), 11 passed:
`iterate-2026-12-01-10-fold-learnings/evidence/f05-playwright-fold.log`.

## External-Plan-Review-Findings

Plan review (glm revise, openai revise); architecture review approve / approve (option A).

| # | Finding | Disposition |
|---|---|---|
| 1 | Cite the consumed Leadwright contract (both) | accepted-and-fixed: Contract table above, read from LW origin/main 320be4b |
| 2 | Inbox-first visit: who creates the reminder item (both) | rejected-with-reason: Leadwright's daemon tick reconciles it too (LW 3, `daemon/tick.ts`), besides `learning list/edit/remove/fold`; the Inbox stays a reader of Leadwright's state (Contract table) |
| 3 | List POST spawns per render / focus refetch (both) | accepted-and-fixed: no retry, `staleTime` 30 s |
| 4 | Keep Fold off until a fresh list arrives after a fold or 412 (openai) | accepted-and-fixed: `!list.isFetching`, and a failed re-read hides the old list; ledger rows 16, 24 |
| 5 | Audit must not log argv/env; no stderr leak (glm) | rejected-with-reason: the audit records outcome, route and origin only (B2's guard, unchanged); refusals reach the browser as code and slug reason only (`answerCliOutcome`, tested) |
| 6 | Broadcast invalidation to other tabs (glm) | rejected-with-reason: another tab's stale hash is refused 412 by Leadwright and re-read; the reminder polls every 30 s |

## External-Code-Review-Findings

Code review (glm approve, openai revise).

| # | Finding | Disposition |
|---|---|---|
| 1 | Inbox empty state can flash before the reminder query answers (glm, low) | rejected-with-reason: gating the whole Inbox on an optional Leadwright read delays it for every user and breaks the Inbox's existing synchronous empty state; the reminder appears on its first answer |
| 2 | Raw-file read failure in the fallback not said (glm, low) | accepted-and-fixed: "could not be read either" note; ledger row 25 |
| 3 | NaN sort on an unparseable `at` (glm, low) | rejected-with-reason: the items slice is validated against the vendored `Item` schema before use, whose `at` pattern admits only a valid ISO timestamp |
| 4 | Stale reminders kept after an absent/broken refetch (openai, medium) | accepted-and-fixed: a server refusal empties the list; ledger row 26 |
| 5 | Failed re-read after 412 re-enables the old hash (openai, medium) | accepted-and-fixed: `list.isError` hides the old list and shows the read-only fallback; ledger row 24 |
| 6 | Fallback reads a different file than Leadwright (openai, medium) | accepted-and-fixed: the raw read resolves below `<leadsRoot>/<id>/`; ledger row 27 |

## Internal Review Cascade

- Stage 1 spec-reviewer (opus): PASS at 2836b6ff, two info notes (reminder depends on Leadwright's reconcile; real-CLI test gated).
- Stage 2 code-reviewer (opus): PASS at 84d77a68, four lows fixed in e747f07 (unreachable path check dropped, fold
  count from the click, warn spy restored, reminderError logged); the reminder-close live case added.
- Stage 3 doubt-reviewer (opus): PASS at e747f07; medium (host_not_allowed turned into a standing Inbox warning) and
  two lows (backslash parity, schema-pinned confinement) fixed in 970260aa.
