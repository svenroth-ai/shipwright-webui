# iterate-2026-12-05-4-wake-task: wake tasks (FR-01.78)

Campaign wake-session, unit 4. Producer contract consumed: Leadwright `origin/main` 4a927cc (unit 2B, PR 184): `task-launch-spec` for kind `wake`, CLI contract version 2, `schemas/leadwright-cli-contract.json`. Read from merged `origin/main` (`git show 4a927cc:schemas/...`); all eight vendored schema/contract files are parsed-JSON identical to it.

## Answers recorded (spec questions)
- **Does create or start require a project or a backlog entry? No.** A wake create takes no project and no cwd (project `unassigned`, cwd defaults to the leads folder); the start route reads only the claim and the row's kind. Before this change `POST /api/external/tasks` had no credential check at all and no middleware checked a token on create (the external API relies on same-origin/loopback); the wake kind is the first create that verifies the daemon token, in the route handler (`external/tasks/wake-create.ts`).
- **Pruning decision for done wake tasks:** hidden at once from every list (server: `GET /api/external/tasks` leaves wake rows out unless `?kind=wake`); on the next wake create, done wake tasks of the same assistant beyond the newest 60 are removed (row only, never a transcript). 60 = three days at the daily brake of 20 wakes. Pruning frees the idempotency key of a removed row; the daemon's retry window is minutes, far inside the kept 60.
- **Stuck rule:** a wake task that is not done, has no live terminal in this server and is 3 minutes old or older. Younger ones read as "starting".
- **Minimum compatible Leadwright revision:** 4a927cc (CLI contract version 2), recorded in `server/src/types/leadwright-vendor-revision.ts`. An older CLI is refused at runtime by `runLeadwrightCli` (contract mismatch) and the start route (launch-spec grammar).

## Gaps between spec and code (code wins)
- The spec named `wake-close-route.ts`; the close route is `assistant-start/wake-close.ts`.
- Leadwright's daemon reads `sdk-sessions.json` directly, so hiding wake tasks is a server list rule, not a store rule.

## Architecture Review
- External (GLM approve, second reviewer revise): the one revise asked for server-side hiding (taken: list route filter) and noted the idempotency key for any kind and the pruning's effect on keys (kept: the spec says any kind; recorded above).
- Internal (architecture-internal-reviewer): approve; same server-side filter finding (taken), stuck grace (shortened to 3 minutes, recorded), `wake:` keys only with the daemon token (already enforced: `idempotency_key_kind_mismatch` for a non-wake create, 403 for a wake create without the token).

## External-Plan-Review-Findings
| Finding | Disposition |
|---|---|
| Prune only on create leaves old done rows (GLM, medium) | rejected-with-reason: done rows are hidden at once; lazy pruning avoids a timer to keep correct (reviewers agreed) |
| Token-less `/close` can now end a wake terminal (GLM medium, second reviewer high) | rejected-with-reason: the in-session `lwcli task done` calls `/close` without a token (Leadwright contract) and `/close` already marks any task done; the daemon-only `wake-close` is the authenticated path. Recorded as accepted risk. |
| 1.5 s delayed kill is racy (GLM) | partly accepted: `wake-close` is idempotent and ends a lingering terminal; no startup sweep added |
| Stuck grace of 10 minutes too long (GLM, second reviewer) | accepted-and-fixed: 3 minutes |
| Pruning deletes the idempotency key (second reviewer, high) | rejected-with-reason: retry window is minutes, 60 rows is days |
| Verify LW 2B in origin/main, compatibility check (second reviewer) | accepted-and-fixed: checked against `git show 4a927cc`; `leadwright-vendor-revision.ts` and its test |
| Live test omits first-turn cost (second reviewer) | evidence gap recorded: the gated live test measures start time; cost is read by the operator |

## Internal-Plan-Review-Findings (opus-plan-reviewer)
| Finding | Disposition |
|---|---|
| Write/Edit rule grammar may not match Claude Code's `//` absolute syntax (medium) | rejected-with-reason: the form checked is exactly what Leadwright 4a927cc emits (`lib/task-launch-spec.ts:49,61`, `Write(<folder>/**)`), which this repo may not change; whether Claude Code honours it on Windows is unmeasured, an evidence gap for the operator's live run (start-route.wake.live.test.ts) |
| Token-less `/close` ends a wake terminal (medium) | rejected-with-reason as above: the in-session `task done` has no token; accepted risk, recorded |
| Inbox notices offer a restart of an interrupted or idle wake (medium) | accepted-and-fixed: `assistantSessionNotices` skips wake rows; the operator's page cannot start a wake (409 `wake_start_daemon_only`) |
| Pruning could delete a done row whose terminal still runs (medium) | accepted-and-fixed: such a row is never pruned |
| Idempotency is atomic only within one process (medium) | rejected-with-reason: one WebUI server serves the daemon (single-server assumption, as the start route's own claim handling); recorded |
| Failed persist on create leaves a row in memory (low) | accepted-and-fixed: the row is taken out and 409 `task_list_locked` answered; pruning runs after the save |
| Stuck threshold differs between plan and code (low) | accepted-and-fixed: 3 minutes everywhere; stuck reads the local terminal only (single-server assumption) |
| First-turn cost not recorded; create route not used in the live test (low) | evidence gap, recorded in result.json |
| `leadwrightCompatibility` only called from its test (low) | accepted: runtime refusal is the contract mismatch; the helper names the revision for the operator; release order is Leadwright first |
| phaseTaskId etc. on a wake create (low) | rejected-with-reason: only the daemon can send them |
| Output after a viewer's resize resets lastActivityAt (low) | recorded; not measured |

## External-Code-Review-Findings
| Finding | Disposition |
|---|---|
| `assistant-task.ts` not extended (GLM, high) | rejected-with-reason: its classifier already marks any claimed or kind-carrying row as an assistant task (line 29), `isAssistantTask` in liveness accepts a claimed row of a known assistant; no change needed |
| `lastActivityAt` depends on PtyManager timestamps absent from the diff (GLM, medium) | rejected-with-reason: `getLastDataAt` and `lastInputAt` already exist on PtyManager (pty-manager.ts:457,650); tsc proves the names |
| First-turn cost not recorded (both, medium) | evidence gap for the operator's gated run |
| Idempotency across several WebUI instances (GLM, medium) | rejected-with-reason: one server serves the daemon; recorded |
| Live fixture's plain first prompt is refused by the launch check; fixture bypasses create (second reviewer, high) | accepted-and-fixed: the live tests use a one-skill fixture plugin and a valid skill call; creating through the HTTP create route stays an evidence gap |
| Equal retry sees a row that is still being saved (second reviewer, high) | accepted-and-fixed: creates with a key are serialized; test added |
| Token-less `/close` (second reviewer, high) | rejected-with-reason (see above) |
| Close during start can be followed by a spawn (second reviewer, high) | accepted-and-fixed: start re-reads the row after the launch spec and refuses a done task |
| Vendored files absent from the diff (second reviewer, high) | rejected-with-reason: the reviewed diff excluded vendor files; all eight are parsed-JSON identical to 4a927cc |
| `Number.isFinite` guard in lastActivityMs (GLM, low) | accepted: noted, pty timestamps are Date.now values |
| Prune save failure swallowed (GLM, low) | accepted: best effort by design, warned |

## Stage-2 and Stage-3 Review Findings
Code review (opus): wake-contract test missing, no route test for /close ending a wake terminal, no direct test of the verified caller, live answer matched the prompt echo, open-only wake list, small readability items - all accepted-and-fixed; writeRoots plain-form compare and the client-side duplicate hide rule kept (fails closed / defence in depth). Leadwright's `lib/webui-start-client.ts:70` sends the daemon token on both start and liveness (confirmed by the spec reviewer's note).

Doubt review (opus):
| Finding | Disposition |
|---|---|
| wake-close undo after a failed save can overwrite a claim that landed meanwhile (medium) | accepted-and-fixed: the undo runs for any save failure and only while the row still reads done |
| Idempotency keys of other kinds need no token, so a local process could claim a key first (medium) | rejected-with-reason for this unit, flagged for unit 5 and the operator: the create route is local-only and unauthenticated by existing design; requiring a token for every keyed create would break creators that do not send it today |
| Create undo only on ELOCKED (low) | accepted: rare; the next save makes the row durable |
| A concurrent save can write the new row before ELOCKED, so a retry duplicates it (low) | accepted: low-probability edge, recorded |
| Contract v2 bump affects every Leadwright-backed route (low) | accepted: Leadwright first (release order recorded) |
| A wake whose start is refused for good stays open and polled (low) | accepted: closing it is the daemon's orphan sweep, bounded by the open-only list |

## Self-Review
1. Spec compliance: pass; every AC has a test (create gate, idempotency, start grammar, close, liveness, hiding, stuck, pruning, vendor).
2. Error handling: pass; locked list answers 409 retryable, a failed pty kill never throws.
3. Security basics: pass; the daemon token is compared in constant time by the existing check, a wake create without it stores nothing, no secret or settings path reaches a reply, rules are checked against a closed grammar.
4. Test quality: pass; refusal paths and restart reload tested, argv round trip through node-pty's own Windows command-line builder.
5. Performance: pass; one list scan per wake create.
6. Naming and structure: pass; new logic in new modules, grandfathered files do not grow.
7. Affected boundaries: pass; `sdk-sessions.json` idempotency fields round-trip through save and reload, the vendored contract round-trips against Leadwright's `4a927cc`, the argv against node-pty's command-line builder.

## Confidence Calibration
Boundaries: the task list file (idempotency fields), the pty argv on Windows. Probes: reload of a task list that holds idempotency fields (no finding), node-pty `argsToCommandLine` round trip of a rule with a space and a comma (no finding). Two consecutive no-finding probes: asymptote reached. Not probed: a real `claude` accepting the rule grammar and the `dontAsk` mode (gated live test, not run by the runner).
