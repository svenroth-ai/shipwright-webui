# iterate-2026-12-01-9a-wizard — new-assistant wizard through the Leadwright CLI

Campaign assistant-sessions, unit WU 9A (AS-13). Run-ID `iterate-2026-12-01-9a-wizard`, branch `iterate/campaign-9A-wizard`.
Sub-iterate spec: `.shipwright/planning/iterate/campaigns/assistant-sessions/sub-iterates/9A-wizard.md` (campaign worktree).
Mini-plan: `.shipwright/planning/iterate/iterate-2026-12-01-9a-wizard/mini-plan.md`.

## Consumed contract

Leadwright origin/main 03c35ea, vendored byte-for-byte under `server/src/vendor/leadwright/`:
`leadwright-cli-contract.json` (contract version 1) commands `contract`, `wake options --new`, `skill check <id|folder>`,
`skill check-task create <assistant|skill>` (operator), `skill check-task result <taskId>`, `state create <id> --stdin`
(operator, stdin `{record}`); `leadwright-state.schema.json`, `beat-step.schema.json`, new `beat-output.schema.json`.
The state schema now uses `maxItems`, so the in-repo schema subset learned it; the beat-step mirror learned the
`output` effect. The task-list fields `leadTaskKind` / `skillCheckSkill` / `skillCheckControl` keep loading.

## Code vs brief (the code wins)

- The brief names `server/src/core/leadwright-preflight-transport.ts` as the write transport. WU B2 already added
  `runLeadwrightCli` / `runLeadwrightOperatorCli` (configured checkout, fail closed when unset, exit codes via
  `leadwrightCliHttp`); 9A deletes the pre-flight transport with the legacy wizard, so those two are its successors.
- `skill check-task create` needs a non-archived assistant that owns the skill: for a new skill folder the intent
  step cannot run before Finish (it runs from the assistant page, WU 9B).
- Leadwright stores neither step 1's "what should it do" nor the NG items the operator ticks; the UI says so.
- There is no CLI to list or create skills: the wizard offers existing assistants' skills or an absolute folder
  (Leadwright limits a folder to its configured skillRoots).
- Leadwright's daemon re-reads leadwright.json every tick (daemon/scheduler.ts), so a new assistant is picked up
  within about a minute, not at a restart.

## Known gaps (accepted)

- Stop waiting for an unreadable intent task: after three failed reads polling stops and step 3 offers "Read its
  state again" or "stop waiting" (the task stays on the board, no second one is offered).
- An intent-task create whose outcome is unknown leaves no task id, so Finish does not wait for that task.
- Answers live in memory: a reload starts over.
- The skill-check cap of two counts Leadwright CLI processes; a timed-out check's test processes may outlive it on
  Windows (Leadwright bounds them at 120 s).
- The client treats `/x` as absolute on any host; Leadwright on Windows refuses it and the 422 names the field.

## Internal Architecture Review (architecture-internal-reviewer, opus)

approve. Medium findings: the intent-task routes carry most of the cost (kept: AS-13 asks for the step); both
writes need the operator guard (done) with operator answers on stdin only (done); the task lifecycle was
under-specified (resolved: failed/done unblock, unreadable after polling stops may be let go, recorded above).
Low: presence exception only on strict absence (done, reader's `absent`); contract check only on the absent path
(done); distinct create failure copy (done); re-vendor in its own commit (not split: one PR, the drift test gates it).

## Internal Plan Review (opus-plan-reviewer, opus)

| Finding | Severity | Disposition |
|---|---|---|
| Unreadable write reply reported as "nothing was written" | medium | accepted-and-fixed: 502 `outcomeUnknown`, client copy keyed on it |
| Intent task can block Finish with no way out | medium | accepted-and-fixed: polling stops after 3 failed reads, re-read or let go |
| Process-spawning GETs without cross-site/concurrency guard | medium | accepted-and-fixed: Sec-Fetch-Site + client header, single-flight, cap 2 |
| Intent task sent the skill name, not the chosen assistant | medium | accepted-and-fixed: assistant id + warning copy |
| Success copy said "next restart" | low | accepted-and-fixed |
| NG ticks discarded silently | low | accepted-and-fixed: UI says they are not stored |
| No body limit | low | accepted-and-fixed: 64 KB `bodyLimit` |
| Budget accepts 1e999 | low | accepted-and-fixed: plain decimal only |
| Task result GET skipped the broken-state gate | low | accepted-and-fixed |
| Skill check stale after an upgrade commit | low | accepted-and-fixed: invalidated on done + skillCommit |
| `changed[]` not capped | low | accepted-and-fixed: 20 |

## Architecture Review (external, glm + openai)

Both approve. glm: name what happens to an orphaned check task (answered: it stays a board task, visible there; no
reaper); drop the proposal digest (done: the digest-guarded flow is deleted). openai: no findings.

## External-Plan-Review-Findings (glm revise, openai revise)

| Finding | Severity | Disposition |
|---|---|---|
| Client-chosen folder reaches `skill check` | high | rejected-with-reason: Leadwright refuses a folder outside skillRoots (probed live: `denied`); plus cross-site guards |
| Pre-flight transport deletion vs the brief's rule | medium | accepted-and-fixed: consumers checked (none), successors named above |
| Wedged intent task / reload | medium | accepted-and-fixed: see Known gaps |
| Re-entry re-runs the check | low | rejected-with-reason: the query is keyed by target, re-entry reuses it |
| Contract check on the nav path without a timeout | low | rejected-with-reason: the CLI client has a deadline; only the absent path asks |
| workDir / controlHint not surfaced | low | accepted: deliberately omitted from views (host paths) |
| check-task needs an existing assistant (openai) | high | accepted as gap (above), carried over to WU 9B |
| Purpose and NG choices have no effect (openai) | high | accepted as gap; the UI says so |
| Late result race after changing skill (openai) | medium | rejected-with-reason: queries keyed by target and task id |
| 422 message may echo a path (openai) | medium | accepted: kept only for a validation refusal of the operator's own record |

## External-Code-Review-Findings (glm revise, openai revise)

The diff sent excluded `server/src/vendor/` and the deleted legacy wizard for size, so both reviewers reported the
re-vendor and the deletion as missing: rejected-with-reason (both are in the PR; drift test green).

| Finding | Severity | Disposition |
|---|---|---|
| "Stop waiting" let Finish run while a task runs | high | accepted-and-fixed: only after polling stops |
| Next during a pending create loses the task id | high | accepted-and-fixed: Next disabled; create owned by the wizard root |
| NG ticks not stored | medium | accepted as gap, UI says so |
| Server `path.isAbsolute` rejects Windows paths on POSIX | medium | accepted-and-fixed: win32 or posix |
| Availability network error shown as "not set up" | medium | accepted-and-fixed: retry line |
| Step 5 gives no escape | low | accepted-and-fixed: blocker names step 3 |
| E2E option not label-checked | low | accepted-and-fixed |
| busy copy not write-aware | low | accepted-and-fixed |

## Internal cascade

Stage 1 spec-reviewer (opus): REJECT twice on AC3's second half (same-skill re-pick cleared the task; Back during a
pending create lost the task id), PASS on round 3. Stage 2 code-reviewer (opus): FAIL round 1 (refused write lost
`outcomeUnknown`; GETs over plain-http Tailscale; duplicate middleware note; stale comment; second task after
detaching), FAIL round 2 (HEAD requests skipped the read checks), PASS round 3 at db81b107. Stage 3 doubt-reviewer
(opus, advisory) OBJECT at db81b107: polling counted failures cumulatively (fixed: in a row); a write Leadwright said
it applied was shown as "try again" and a retry said "nothing was written" (fixed: own copy, org chart refreshed); a
contract mismatch in a write's reply lost `outcomeUnknown` and passed `actual` through (fixed); the skill-check cap
counts CLI processes, not their test children after a timeout (accepted gap). The doubt fixes landed after the
reviewed commit, so the orchestrator's 3f-bis re-reviews them.

Also fixed on request of campaign unit 10: `learnings_path` is `learnings.md`, relative to the assistant's own folder
(Leadwright resolves it below `<leadsRoot>/<id>/`), pinned by a test.

## Self-Review

1. Spec Compliance: pass. 2. Error Handling: pass. 3. Security Basics: pass. 4. Test Quality: pass.
5. Performance Basics: pass. 6. Naming & Structure: pass. 7. Affected Boundaries: pass (CLI reply -> views; server
types -> client mirror; vendored contract -> drift test). 8. Test Hygiene Probe: pass (only missing_file entries for
deleted tests). Details: `self-review-payload.json` in the run directory.

## Confidence Calibration

- Boundaries: Leadwright CLI replies -> wizard views; wizard record -> Leadwright state validation; server view types
  -> client mirror; vendored contract -> Leadwright origin/main.
- Probe 1 (real Leadwright CLI, origin/main 03c35ea exported to a temp dir, temp leads root): `contract` answers
  (cli_ready path); `wake options --new` projects through `wakeOptionsView`; `skill check` on a folder outside
  skillRoots is refused `denied`. No finding.
- Probe 2 (operator create): `secrets init` under a redirected HOME worked, but Leadwright refuses a secrets folder
  derived from a HOME that is not the account's, so a real `state create` was not probed without touching the
  operator's real home. Covered by faked route tests; not probed live.
- Probe 3 (round trip): records built by `buildAssistantRecord` (acts planner, proposes publisher waking on
  output_approved from the planner with approver you, watcher with no approver) written to a temp leadwright.json:
  the WebUI reader accepts them and Leadwright's own parser loads them; `wake options --new` then labels
  "content plan approved — Content planner", the AC's label. Finding: a posix root (`/x`) passes the client but
  Leadwright on Windows refuses it (422 names the field) — accepted.
- Probe 4: no-intent skill reply -> empty intent instead of 502 (route test). No finding.
- Edge cases not probed: real `state create` / `check-task create` (needs the operator's real secrets), a running
  intent task (would start an assistant).

## Re-vendor at finalization (2026-12-02)

Leadwright origin/main moved after 9A first vendored its schemas (output approval and item approve/decline, trust set/clear, the `approve_output` beat effect). `beat-output.schema.json` and `leadwright-cli-contract.json` were re-copied byte-for-byte from origin/main; `leadwright-state.schema.json` and `beat-step.schema.json` still matched. The changes are additive, the contract version stays 1, and no WebUI type or route changed. The drift and contract tests pass against an export of origin/main (`SHIPWRIGHT_LEADWRIGHT_CHECKOUT` set).
