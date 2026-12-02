# WU 11 — watcher answer route (iterate-2026-12-02-11-answer-route)

Spec: campaign `assistant-sessions` sub-iterate 11 (brief rev 3, section 4a, 5a, 5c; spike WU S verdicts, binding).
Complexity: medium (floor). Owner requirement: FR-01.10 (an assistant task's session in its terminal; 4A1-4A3 put AS-1 there).

## Consumed contract (read from leadwright origin/main 99da696, never from the brief alone)

- **Watch assignment**: `<leadsRoot>/leadwright.json` → `watchedBy["<taskId>"] = { assistant, setBy: "operator", at }`
  (`schemas/leadwright-state.schema.json` `$defs/WatchedBy`, key pattern `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`;
  written only by `leadwright watch set <taskId> --assistant <id>` / `watch clear <taskId>`, operator only,
  `schemas/leadwright-cli-contract.json`). The vendored WebUI copy is identical for this part (compared 2026-12-02), so
  no re-vendor. Read through WU B1's reader, which gains a validated `watchedBy` slice (as `outputs` / `items`).
- **Daemon token**: `schemas/secrets-contract.json` v2: header `x-leadwright-daemon-token`, file `daemon.token`,
  re-read on every verification, SHA-256 + timingSafeEqual, missing/unreadable denies. Reused unchanged from WU 4A1
  (`core/leadwright-daemon-token.ts`).
- **Assistant record**: `assistants[<id>].stage` (missing = watches) and `.status`; brief 3a: only an `acts` assistant
  answers a watched session.

## Published contract (for LW 12)

`server/src/contracts/answer.contract.json`: `POST /api/external/tasks/:id/answer`, daemon token only, body
`{ assistant, turnRef, answer }`, success fields (incl. `writtenHash`, `landed`), every refusal (409 `answer_refused`
with a `reason` from a closed list), and how `turnRef` is read from the transcript. A contract test pins it.

## Plan

1. `pty-manager`: `lastInputAt` per pty, stamped by operator writes only; `write(..., "server")` for the route and the
   Codex nudge. Kept inside the file's bloat budget (ADR-101 exception, `current` 1366).
2. `external/assistant-answer/`: `answer-text.ts` (sanitise, prefix, cap, bracketed paste, hash), `transcript-turn.ts`
   (sync tail read: turnRef, pending AskUserQuestion, landed), `answer-screen.ts` (permission prompt / trust dialog /
   menu / prompt from the headless mirror), `answer-audit.ts` (own JSONL audit; brakes), `answer-route.ts` (POST + GET
   lines for Mission activity). Wired on the start router in `assistant-start/wiring.ts`.
3. Final checks (turnRef, typing, screen) and the audit line and the write happen in ONE synchronous block under a
   per-task in-process lock, so nothing can interleave between check and write.
4. Client: `AssistantAnswerLines` inside `MissionActivityFeed`, one line per sent answer; renders nothing when there are
   none (a WebUI without Leadwright sees nothing new: the GET answers `[]` when leadwright.json is absent).
5. Gated live test of the one-digit menu answer (manifest + proof), not run here (runners never start claude).

## Gaps between brief and code (code wins, recorded)

- `core/terminal-prompt-detect.ts` (May 2026) says Claude Code journals an AskUserQuestion `tool_use` only together with
  its `tool_result`, after the answer. If that still holds on CLI 2.1.332, the transcript never shows a pending question,
  and every menu answer is refused (`menu_not_in_transcript`): fail closed, never a wrong keystroke. The gated live test
  is the proof; until it runs, menu answers are an unproven path.
- The brief counts brakes in `leadwright.json` `runtime`; the route deliberately uses its OWN audit
  (`<registryDir>/assistant-answer-audit.jsonl`), as the brief requires for independence from the daemon.
- Browser auto-replies (focus events, terminal reports) travel the same WebSocket input path as keystrokes and count as
  operator input: conservative (a later answer, never an answer over the operator).
