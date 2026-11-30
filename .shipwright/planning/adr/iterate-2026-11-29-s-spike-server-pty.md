# ADR (iterate-2026-11-29-s-spike-server-pty): assistant-sessions spike — verify before building

Campaign `assistant-sessions`, WebUI unit S. Findings: `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md`.

## Context
Brief section 8 listed six assumptions about the Claude Code CLI (2.1.332), the embedded terminal and the Leadwright CLI
on Windows that LW 4C, WU 4A1, WU 4A2, WU 11 and LW 12 build on. Nobody had run them.

## Decision
Run each question live once on the operator's machine, keep the probe scripts (`scripts/spike-*`, unwired, the live
server probe gated by `WEBUI_SPIKE_LIVE=1` and a per-run token), and record a verdict, the exact commands, raw excerpts
and a per-unit plan-change table in the findings document. No production code changes.

## Consequences
Disproved: `--permission-mode dontAsk` refuses AskUserQuestion, Write and Edit (LW 4C, WU 4A1); a console-less server
opens a visible cmd window per Leadwright CLI call (WU B2). Confirmed with sharp rules: menu answers are one raw digit
(WU 11, LW 12); a session can switch the guard off through `.claude/settings.local.json` (LW 4C); MCP connectors bypass
`--tools` (LW 4C). Partial: `control.py check` duration (LW 8); WebFetch absent in this CLI. Follow-up outside the
campaign: the shipped claim-executor perimeter refuses Write/Edit on this CLI.

## Rejected alternatives
- Build on the brief's assumptions and fix surprises in each unit (each surprise above would have landed in a unit
  that cannot change the launch contract it consumes).
- Run the full WebUI server from the worktree (it starts watchers that read the operator's `~/.claude` state; the
  harness exercises the same terminal modules without them).

## External-Plan-Review-Findings (codex leg; glm leg unavailable: openai package not installed)
| # | Finding | Disposition |
|---|---|---|
| 1 | Live runs need the WU 4A3 gate | rejected-with-reason: WU 4A3 depends on this unit and does not exist; the orchestrator authorised live runs for this unit only; the probes are not tests and no CI job runs them |
| 2 | Guard test could false-pass | accepted-and-fixed: hook log as positive evidence per call (incl. subagent identity), file states recorded, creation vs effect of settings.local recorded separately |
| 3 | Ambient operator state | accepted-and-fixed: inherited-state paragraph in the findings; env dump wrote only the two variables |
| 4 | Attach alone does not prove one process | accepted-and-fixed: process tree before/after attaches, input sent over the WS observed on the PTY |
| 5 | Window probe baseline | accepted: the real transport function from a parent spawned like deploy-swap.mjs |
| 6 | Diff allowlist | rejected-with-reason: Shipwright finalization records are mandatory and are not production code |

## Architecture Review
Verdicts: glm unavailable (openai package not installed), openai approve ("No findings"). No halt.

## External-Code-Review-Findings (codex leg; glm unavailable)
| # | Finding | Disposition |
|---|---|---|
| 1 | Live gate | rejected-with-reason (as plan finding 1); added an explicit `WEBUI_SPIKE_LIVE=1` opt-in |
| 2 | Unauthenticated `/spike/*` control routes | accepted-and-fixed: per-run token in a custom header (forces a CORS preflight) |
| 3 | Guard fixture and subagent Edit control missing | accepted-and-fixed: fixture documented; subagent Edit block/allow control run under the proposed launch |
| 4 | Stale window-probe results | accepted-and-fixed: unique file per run, tmp+rename, fail and kill the child on timeout |

## PR review repair (2026-11-30)
The required `PR Review` check blocked PR #642 on three points, and the record itself had a fourth problem; each is
fixed in the diff, none by sign-off:
- A CI scanner file (`scripts/ci/tests/semgrep_scan_surface.py`) had been edited only to classify `.mts`. The probes
  are now `.ts` (already a scanned extension), and the scanner edit is reverted, so no sensitive path is in the diff.
- `/spike/start` took a raw command and unchecked `extraFlags` that were typed into a shell. Both fields are gone
  (an unknown field is now refused): the start request types only the shipped template of an `actionId`, with `shell`
  and `env` keys from fixed allowlists and `cwd`, `title`, `description` from quote-free sets that cannot start with a
  dash. A token holder can still reach the shell in other ways the product also has (a running claude's `!` bash
  mode is refused as text, but keys and the `/ws` data frames remain); the boundary is loopback plus the per-run
  token, which now guards every route including the `/ws` upgrade, and `/spike/write` takes input only while
  `claude.exe` runs in that task's PTY.
- Raw PTY logs defaulted to `.spike-logs/` inside the repo; they now default to a fresh folder under `os.tmpdir()`.
- (Not raised by the check) the AC record was `invalid` (an exemption claimed while `scripts/spike-*` count as
  observable); it now records an added AC for the probes' gated, unwired contract.

How this was re-reviewed: with the scanner file out of the diff, the `PR Review` workflow's tier step no longer
finds a sensitive path and, for an internal PR, records "Step 8 already reviewed" instead of running the Tier-3
reviewer. The green check is therefore that policy's skip, not a second look by the same reviewer; the repaired head
was reviewed by the 3f-bis cascade (opus spec, code and doubt reviewers, several rounds, each finding fixed).

Production follow-up found by the 3f-bis code review (outside this unit): the shared launch escapers
(`server/src/core/shell-quote.ts`) do not cover the PowerShell Unicode single quotes (`qPs`) or cmd.exe
metacharacters (`qCmd`); WU 4A1's start route will build commands from server-side input and must not rely on them
as they are (also a row in the findings' plan-change table).

## Semgrep finding spawn-shell-true (2026-11-30)
Semgrep OSS flagged `scripts/spike-server-pty.ts` (`ptyManager.spawn(taskId, { cwd, shell, env })`) as
`javascript.lang.security.audit.spawn-shell-true` (code-scanning alert 461, review thread on PR #642). Checked by
hand: it is a false positive. The rule matches any `$X.spawn(..., {shell: $Y})`; here `spawn` is the in-house
`PtyManager.spawn` (`server/src/terminal/pty-manager.ts`), whose `shell` field is the shell binary to start, not
Node's `child_process` `shell: true` option. The value comes from the probe's fixed `SHELLS` allowlist and
`PtyManager.spawn` re-checks it against the ADR-067 basename allowlist and throws otherwise; no caller text reaches
a shell parser through this call. The probe is unwired (no import, no npm script, no CI job) and loopback plus
per-run token only. Resolution: the alert is dismissed in GitHub code scanning as `false positive` with this
reasoning, and the review thread is answered and resolved, the same way earlier `PtyManager.spawn` alerts were
handled (alerts 352-354, 175-177). An inline `nosemgrep` was tried and rejected: inline suppressions are pinned in
`scripts/ci/tests/test_semgrep_inline_suppressions.py` (two required checks fail on an unpinned one), and widening
that pinned set for an unwired probe is a CI-policy change this spike should not carry. Operator-authorized
2026-11-30 after the check above.

## Internal cascade (opus)
Spec review: reject then pass after four fixes (claim-executor follow-up mapped, third spawn site, 6a verdict, 6b to
LW 8). Code review: pass, ten low/medium findings fixed. Doubt review: six doubts, all addressed in the plan-change
table (permission-prompt risk of default mode, guard gaps left open, multiSelect, every launch path from the guarded
spec, windowsHide caveat, Task and Agent both allow-listed).

## Self-Review
1. Spec Compliance — pass: six questions with verdicts and excerpts, plan-change table, no production code.
2. Error Handling — pass: unwired probes fail loudly.
3. Security Basics — pass: loopback, token, opt-in env, no secrets in findings.
4. Test Quality — pass: no shipped behaviour; server suite green (5472 passed, 16 skipped).
5. Performance Basics — pass: n/a for probes; timings are a deliverable.
6. Naming & Structure — pass: `scripts/spike-*`, each under 300 lines, oxlint clean.
7. Affected Boundaries — pass: no serialized format produced or consumed by shipped code changes.
