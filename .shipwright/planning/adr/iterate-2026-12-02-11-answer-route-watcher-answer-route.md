# Watcher answer route: one answer into a watched Claude Code session

Run: iterate-2026-12-02-11-answer-route (campaign assistant-sessions, unit 11). Spec: `.shipwright/planning/iterate/campaigns/assistant-sessions/sub-iterates/11-answer-route.md`; brief sections 4a, 5a, 5c; spike WU S verdicts (binding).

## Context

A Leadwright assistant in stage `acts` that the operator put on a task as its watcher (`leadwright watch set`, `watchedBy` in leadwright.json) should answer that task's running Claude Code session, but never over the operator's typing, never into a permission prompt or the trust dialog, never twice for one turn and never more than three times an hour per session, even when the daemon is wrong. The terminal lives only in the WebUI server.

## Decisions

1. **Route**: `POST /api/external/tasks/:id/answer` (`server/src/external/assistant-answer/`, wired in `assistant-start/wiring.ts`), daemon token only (`x-leadwright-daemon-token`, re-read and compared timing-safe on every call). No browser path. Body `{assistant, turnRef, answer}`, at most 64 KiB (a larger announced Content-Length is refused before reading).
2. **Who**: `watchedBy[taskId].assistant` read through B1's validated reader (`core/leadwright-state-watched-by.ts`; a broken watch list is 503 `watched_by_invalid`, an absent leadwright.json 404), active and in stage `acts`, task not done. Re-checked right before the write, so a watch cleared or a stage lowered during the transcript lookup stops it; a state that disappears or breaks then answers its own 404/503.
3. **Typing clock**: `PtyManager.write(taskId, data, from = "operator")` stamps `lastInputAt` for operator input only; the answer route and the Codex nudge pass `"server"`. Input within 30 s refuses `typing` (checked before the await and again in the write block). Browser terminal auto-replies (focus, size reports) count as operator input: conservative.
4. **Turn**: `turnRef` is the uuid of the transcript's last non-sidechain user/assistant entry, or a pending AskUserQuestion's tool_use id (`transcript-turn.ts`, synchronous tail read, 64 KiB doubling to 8 MiB; a partial last line is `turn_moved`). A last entry calling any other tool is `tool_pending` (running, or waiting for permission; independent of the screen mirror). Free text needs the last entry to be an assistant reply (`not_waiting` otherwise).
5. **Screen** (`answer-screen.ts`, headless mirror, the same cues as 4A2's liveness): trust dialog and permission prompt refuse; a menu takes only a menu answer; free text needs the input box line positively empty (`input_not_empty` for an unsent draft or no box found).
6. **Menu answer** (spike): only for a single-question, single-select pending AskUserQuestion whose options contain the answer exactly and whose picker shows the question and that exact option (a whole label must end there, "Red" never matches "Redwood"): exactly one raw digit 1-9, no paste, no CR. After writing, the route waits up to 15 s for the question's tool_result and reports `landed`; never retried.
7. **Text answer**: NFC, CR/CRLF to LF, C0 (except LF/TAB), DEL and C1 removed, trimmed, refused above 4000 characters; `ESC[200~` + `(from <assistant name>) ` + text + `ESC[201~` + one CR. `writtenHash` = sha256 of prefix + text (menu: the digit).
8. **Brakes** from the route's own audit `<registryDir>/assistant-answer-audit.jsonl` (0600), independent of leadwright.json runtime: one answer per turn under any of its names (`turnKeys`), three per task's session per rolling hour (a damaged time counts as recent). The sent line is appended BEFORE the pty write; a failed append writes nothing (503 `answer_audit_unavailable`), a failed pty write keeps the slot spent, adds a `landed:false` line and answers 503 `answer_write_failed`. The whole check-audit-write block is synchronous under a per-task in-process lock.
9. **Mission activity**: `GET /api/external/tasks/:id/answers` (empty without leadwright.json) feeds `AssistantAnswerLines` in `MissionActivityFeed`: one line per answer with the purple assistant pill, marked when a write was not seen in the transcript. Plain fetch with a 15 s poll (the feed renders without a query client).
10. **Contract**: `server/src/contracts/answer.contract.json` (v1) for LW 12, checked by `answer.contract.test.ts` against the real route and a source scan of the error codes.
11. **Live proof**: `answer-route.live.test.ts` (gated, in the manifest) drives a real `claude` to an AskUserQuestion and answers it through the route. NOT run in this unit.

## Accepted risks and known gaps

- **Menu path unproven**: if Claude Code journals the AskUserQuestion tool_use only together with its result (as `terminal-prompt-detect.ts` says), no question is ever pending and every menu answer is refused `menu_open`. Fail closed; the gated live test is the proof.
- **/clear or /resume inside the same terminal** starts a new transcript; the route keeps reading the task's `sessionUuid` transcript, whose turn stays frozen. Typing, screen and empty-box checks still apply. In the contract's knownGap.
- **Mirror lag**: the screen is read from an asynchronously fed mirror; the transcript-side guards (tool_pending, not_waiting) do not depend on it.
- Text `writtenHash` against the journaled user entry is not proven live; menu answers are identified by tool_use id + tool_result, not by hash.
- The audit is never rotated and is parsed per request and per 15 s Mission poll (low volume: at most 3 per session per hour).
- `lastInputAt` is in memory; ptys die on restart too.
- **Write failures are only partly accounted** (3f-bis doubt review): `answer_write_failed` and its `landed:false` line fire only when `PtyManager.write` throws synchronously. A free-text answer over one chunk (512 bytes) goes through `ChunkedPtyWriter`, whose chunk errors abandon the burst asynchronously: the route has already answered 200 `sent`, nothing records the failure, and the bracketed paste can stay open (D4), so the operator's next keystrokes land inside it. Follow-up: a completion/abandon callback that closes the paste and records `landed:false`, or one-chunk free-text answers.
- The audit append starts a fresh line when the file ends mid-line (a torn record after a crash), so a torn line never swallows the next sent record and frees a brake slot (3f-bis doubt review).
- GET `.../answers` has the posture of the other `/api/external` reads (no token).

## Guards added by the reviews

Plan review (opus-plan-reviewer) and the doubt review added, before merge: one answer per turn under any of its names (`turnKeys`), `input_not_empty`, `tool_pending`, `not_waiting`, the watch/stage re-check inside the write block, `answer_write_failed`, `session_busy` ("esc to interrupt" on screen), `pty_busy` (`PtyManager.writeIdle`: an answer is never queued behind a draining burst), `menu_input_active` (the picker highlight must sit on an option row, never on "Type something"), quoted interior `(from ` lines, and the exact-option-plus-question screen match.

## Internal Plan Review (opus-plan-reviewer: changes requested)

| Finding | Disposition |
|---|---|
| turnRef alias defeats the per-turn brake (medium) | accepted-and-fixed: turnKeys in the audit, brake matches any name |
| an unsent draft is submitted with the answer (medium) | accepted-and-fixed: input_not_empty |
| free text trusts a lagging denylist screen (medium) | accepted-and-fixed: transcript-side tool_pending |
| /clear switches the conversation in the same pty (medium) | rejected-with-reason: no reliable signal without false refusals for the operator's other sessions in the same folder; contract knownGap, follow-up |
| watch/stage not re-checked after the await (low) | accepted-and-fixed |
| menu writtenHash over-promises (low) | accepted-and-fixed: consumer rule names tool_use id + tool_result |
| pty write throw leaves a sent line (low) | accepted-and-fixed: 503 answer_write_failed + landed:false line |
| audit read per request, GET without token (low) | rejected-with-reason: volume is tiny; same posture as other /api/external reads; follow-up |

## Internal Architecture Review (architecture-internal-reviewer: approve)

Option A justified; stage/status check, audit-before-write and daemon-token-only were already in the route. Audit growth and CLI-version coupling carried as follow-ups.

## External-Plan-Review-Findings (glm: revise, openai: revise)

| Finding | Disposition |
|---|---|
| menu path may be dead on arrival (glm medium, openai high) | accepted: fail closed, contract knownGap, gated live test is the proof (not run here by order) |
| mirror dependency implicit / stale (glm medium, openai high) | accepted-and-fixed: menu needs transcript AND screen; tool_pending, not_waiting, session_busy guards |
| TOCTOU claim must be concrete (glm medium) | accepted: every check in the write block is a synchronous read; typing re-checked there |
| audit-write failure semantics (openai high) | accepted-and-fixed: audit before write, failed append writes nothing, failed write stays counted |
| sanitiser framing (openai high) | accepted-and-fixed: C0/C1/ESC stripped, prefix from the validated record, interior origin lines quoted |
| GET answers authorisation (openai medium) | rejected-with-reason: same posture as the other /api/external reads; read-only |
| refused answers not visible to the operator (glm low) | rejected-with-reason: refusals are logged; follow-up |

## External Architecture Review (glm: approve, openai: approve)

Both: Option A is the smallest thing that would do. Keep the gated live test as the CLI-upgrade check.

## External-Code-Review-Findings (glm: revise, openai: revise)

| Finding | Disposition |
|---|---|
| gate failure mid-flight mapped to an unknown 409 reason (glm medium) | accepted-and-fixed: its own 404/503, tested |
| /clear session switch (openai high) | rejected-with-reason: see above, knownGap |
| append between last check and write (openai high) | rejected-with-reason: the block is synchronous and microseconds long; Claude can append at any time, even right after the write |
| "Red" matches "Redwood", question not checked (openai high) | accepted-and-fixed: whole label must end, question text on screen |
| live test trust write counts as typing (openai medium) | accepted-and-fixed: from "server" |
| failed write shown as sent in Mission (openai medium) | accepted-and-fixed: landed:false line |
| task switch keeps old lines (openai medium) | accepted-and-fixed + test |
| GET answers with broken state (glm low) | rejected-with-reason: the audit is the WebUI's own record |

## Code Review (code-reviewer: pass) and Doubt Review

Code review medium (free text mid-turn) fixed with `not_waiting`; Content-Length checked before buffering. Doubt review D1-D3 and D6 fixed; D4 (an async chunk failure leaves bracketed paste open) and D5 (mouse reports are not operator input: readers send them too, pickers are keyboard-driven) documented in the contract knownGap.
