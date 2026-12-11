# Retire automatic Codex stall reminders

Run-ID: iterate-2026-12-11-retire-codex-stall-reminders
Status: implemented
Spec impact: MODIFY FR-01.74

## Acceptance criteria

- AC-1: A quiet Codex task, native or proxied, receives no automatic terminal status request and creates no stall-reminder Inbox entry. Native launch prompts no longer request a structured terminal status report.
- AC-2: Outside agent-owned campaigns, a Codex task still awaiting confirmation with a live quiet terminal gets the existing start warning after 90 seconds. It clears when the task becomes active or the terminal closes. For tasks in the active state with a live terminal, after 15 minutes without terminal input or output, a positive completion check still moves the task to Done; pending delivery and failed delivery remain distinct. The observer does not gain a new completion or delivery check for tasks whose transcript has already moved them to idle. No available completion check means no automatic close; manual close remains available. Native thread discovery, normal launch acknowledgement, explicit assistant answers, and manual terminal writes retain their behavior.
- AC-3: Codex Settings has no stall timeout control in any integration mode. The settings API ignores the obsolete key even when an older settings file or client sends it.

## Affected boundaries

Terminal input and output, task store, completion check, launch commands, Inbox API, persisted settings and the Settings view. No Stop guard changes and no removal of the native runtime in this iterate.

## Verification (medium+)

Web surface. Playwright on the isolated stack checks that the Settings timeout is absent, legacy settings are ignored and adjacent controls still work; server tests check quiet tasks and retained observer outcomes, and existing assistant answer tests protect the separate terminal write path.

## Confidence Calibration

- Boundaries touched: terminal, task state, settings API, Inbox, launch prompt.
- Empirical probes run: Chromium exercised actual Settings GET/PUT and Inbox refresh on the isolated stack (5 passed). The final WSL suite passed 13,049 tests, with 53 skipped and no failures. Targeted regression probes reproduced the notice lifetime faults before the fixes; afterward the observer and real Inbox route tests passed. Shell command tests preserve PowerShell's one-line transport.
- Test Completeness Ledger: quiet native and proxied tasks, retained launch and completion checks, event ownership, and warning lifetime (`codex-task-observer.test.ts`); delivery status and thread discovery (`codex-task-observer.delivery.test.ts`, `codex-task-observer.thread-discovery.test.ts`); native launch prompt and quoting (`launcher-codex.test.ts`); legacy settings and task-store loading (`settings.test.ts`, `settings-reader.test.ts`, `sdk-sessions-validate.runtime-backfill.test.ts`); Settings browser flow (`standalone-doors-and-settings.spec.ts`); existing explicit answer and terminal write coverage.
- Confidence-pattern check: deterministic activity-clock boundary checks at 90 seconds and 15 minutes, with long quiet sessions in both modes and an activity race during completion; browser round trip verifies API output and visible controls.
