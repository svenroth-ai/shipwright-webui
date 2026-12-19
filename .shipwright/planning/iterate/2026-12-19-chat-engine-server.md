# Iterate Spec: chat-engine-server

- **Run ID:** iterate-2026-12-19-chat-engine-server
- **Type:** feature
- **Complexity:** medium (classifier said `small`; raised on Repo Scout evidence: third exception to Architecture rule 1, new long-lived child process class, new WebSocket surface, ADR superseding part of ADR-034)
- **Status:** draft
- **Series:** unit 1 of 4 of the native-chat feature (1 server engine, 2 chat UI, 3 task integration + Settings switch, 4 hand-over between chat and terminal in the right info panel + restart recovery). Serial iterates, one PR each, no campaign (operator decision 2026-12-19).

## Goal

Give the server a chat engine: for one task it runs the Claude Code CLI as a headless child process, relays what Claude says and asks to the browser over a WebSocket, and takes the user's messages, permission decisions and answers back. No user-visible screen changes in this unit; the engine is switched off by default.

## Background (why now, what is different from ADR-009 / ADR-034)

ADR-009 (2026-04-12) already drove a persistent `claude --input-format stream-json` process; ADR-034 (2026-04-19) removed it because of heuristic NDJSON parsing, `@assistant-ui` state ownership, CLI upgrade churn and the subscription-vs-API-key constraint. A throwaway spike (2026-12-19, CLI 2.1.353, clone `shipwright-webui-spike-chat`, not merged) showed: every stdout line is a typed JSON object; permission requests, AskUserQuestion and plan approval arrive as `control_request` / `can_use_tool` and are answered with `control_response`; interrupt, `set_model` and `set_permission_mode` are control requests; it runs on the operator's normal subscription login; event order was stable. What remains from 2026-04 is upgrade churn: the control wire format is not a documented CLI contract. This unit answers that with a contract test, capability detection and the terminal staying the default.

## Assumptions (operator decisions, 2026-12-19)

1. No Agent SDK dependency (`@anthropic-ai/claude-agent-sdk` must not be added).
2. The terminal stays fully working and is the default; chat is opt-in.
3. One process per task at a time: a chat process and a terminal for the same task never run together (DO-NOT #5: two writers on one session lose messages).
4. A server restart ends chat processes; history is rebuilt from the session JSONL in unit 4. In this unit the conversation lives in server memory only.
5. Permission modes offered: default, acceptEdits, auto, plan. `bypassPermissions` is never accepted.
6. Proxy mode (Codextender) exists only for Codex-runtime tasks (`runtime-chokepoint.ts:90`, task field `codexIntegrationMode` is stored only when `runtime === "codex"`). Codex-runtime tasks, proxy mode included, are refused in this unit; Claude-runtime tasks never go through the proxy, so nothing is bypassed. Chat for Codex tasks is the later Codex phase.
7. The operator released the series for autonomous execution on 2026-12-19 ("Du kannst die iterates autonom starten und durchziehen ... Braucht mein go nicht"); the approval gate of each unit is covered by that statement. The Settings switch (unit 3) goes under "Remote access".

## Acceptance Criteria

Agent-verified (F0.5 runs them against an isolated server with a scripted stand-in for the CLI; AC-11 runs against the real CLI as a gated live test):

- [ ] **AC-1 off by default.** With `taskView` absent or `"terminal"` in settings, the WebSocket upgrade `GET /api/chat/:taskId/ws` is rejected and no child process is started.
- [ ] **AC-2 start.** With `taskView: "chat"`, opening the WebSocket for a draft Claude task and sending `{type:"send", text}` starts exactly one child process with an argv array (no shell) that contains `-p`, `--input-format stream-json`, `--output-format stream-json`, `--permission-prompt-tool stdio`, the task's pre-bound `--session-id <uuid>`, `--name <title>`, `--add-dir <cwd>` and every stored plugin dir; a second WebSocket for the same task attaches to the same process.
- [ ] **AC-3 stream.** Text deltas from the CLI reach the client as incremental updates of one assistant item, and the turn ends with a `turn_end` event carrying usage; item ids are stable across updates.
- [ ] **AC-4 permission.** A `can_use_tool` request appears as a pending permission item; `{type:"permission", id, decision:"allow"}` sends an allow `control_response` with the original input, `"deny"` sends a deny with a message; the item is marked decided; an unanswered request never times out.
- [ ] **AC-5 question.** An AskUserQuestion request appears as a pending question item with its questions and options; `{type:"answer", id, answers}` sends `updatedInput` with `questions` and `answers` keyed by question text; ExitPlanMode appears as a pending plan item answered with approve or keep planning.
- [ ] **AC-6 replay.** A WebSocket that connects (or reconnects) to a running chat receives one snapshot with the whole conversation so far, including still-pending permission, question and plan items, then live updates.
- [ ] **AC-7 stop and mode.** `{type:"stop"}` sends an interrupt and the session stays usable for the next message; `{type:"set_mode", mode}` and `{type:"set_model", model}` are forwarded while idle and the snapshot reflects the values the CLI confirms; `mode: "bypassPermissions"` is refused with `invalid_mode` and nothing is sent to the CLI.
- [ ] **AC-8 one writer per session.** Chat start for a task that has a live terminal answers `terminal_session_running` and starts nothing; while a chat process is live, the terminal launch for that task answers 409 `chat_session_running` and no shell is created for it.
- [ ] **AC-9 refusals.** Chat start is refused, with a distinct code and without spawning, for: a task claimed by an assistant, a Codex-runtime task, a task in state `done`, a folder Claude has not been trusted in, a disallowed WebSocket origin, an unknown task.
- [ ] **AC-10 lifecycle.** Server shutdown ends every chat process (process tree); a chat process that exits on its own marks the session ended and tells attached clients why; a chat process idle with no client attached for the idle limit is ended.
- [ ] **AC-11 CLI contract (live, not in CI).** Against the installed CLI, a gated live test proves: two turns in one process, a `can_use_tool` request answered allow and deny, AskUserQuestion answered through `updatedInput`, interrupt, `set_permission_mode`, and that a slash command sent as the first user message is executed as a command. A failure names the step.
- [ ] **AC-12 unknown input is safe.** A stdout line that is not JSON, or a JSON object of an unknown type or subtype, never crashes the session: it is counted, kept as a bounded diagnostic item and the stream continues.
- [ ] **AC-13 image.** `POST /api/chat/:taskId/paste-image` stores an image through the existing paste helper (same size cap, same magic-byte check, same storage location rule) and returns the saved path; it types nothing anywhere.

Operator check (optional, does not gate): none in this unit; there is no screen.

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl` before the build; wording in product language, see Spec Impact.

## Spec Impact

- **Classification:** add, modify
- **ADD:** FR-01.86 Chat with Claude inside a task (TRM, CAP-01). MINT, not FOLD: a new way for the user to work with a session, with its own reader (someone on a phone who does not want a terminal) and its own test setup (no pty). Layers `unit, integration` are covered in this unit; `e2e` follows with the screen in unit 3, so the cell is written `unit, integration, e2e (inferred)`.
- **MODIFY:** FR-01.28 Embedded terminal: the sentence "it will never start Claude itself" stays true for the terminal; add that a task with a running chat gets no terminal at the same time.
- **REMOVE:** none

## Out of Scope

- Any client code beyond the mirrored settings type (unit 2: chat UI; unit 3: Settings switch, task screen integration, amending DO-NOT #3 and guard spec 35).
- Hand-over between chat and terminal, history after a server restart (unit 4).
- Codex chat adapter (later phase). Hosting chat processes in the PTY host so they survive a restart.
- Remembering permission rules beyond what the CLI's own "accept edits for this session" suggestion does.

## Design Notes

No UI in this unit. Wire format of the WebSocket (client-facing) is our own normalised model, not the CLI's: `snapshot`, `item_added`, `item_updated`, `status`, `turn_end`, `error`. Items: `user`, `assistant_text`, `thinking`, `tool` (use + result paired by id), `permission`, `question`, `plan`, `notice`. The CLI's format stays behind one module (`chat-protocol.ts`) so a CLI change touches one file and the contract test.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Claude CLI stdout | `chat/chat-protocol.ts` parse + normalise | NDJSON (stream-json, undocumented control subset) |
| `chat/chat-protocol.ts` encode | Claude CLI stdin | NDJSON user message + `control_response` + `control_request` |
| `chat/chat-session.ts` | browser (unit 2) | JSON WebSocket frames (own model) |
| `core/settings` validate | `chat/routes.ts` gate | `settings.json` field `taskView` |

`touches_io_boundary` applies: round-trip tests on recorded CLI fixtures and on the settings field are required.

## Confidence Calibration

- **Boundaries touched:** the four rows above.
- **Empirical probes run:** live contract test against CLI 2.1.353 (11 of 11 steps, twice: before the build and after fix round 1 with the production argv): flags accepted, two turns, permission allow and deny, question via updatedInput, plan approval, interrupt, mode change, model change, slash command as first message executed, exit on stdin EOF. Finding 1: a slash command sent as a chat message runs as a command (open risk closed). Finding 2: headless mode shows no trust dialog, so the engine's own trust check is the only gate. Finding 3: a browser WebSocket upgrade arrives without fetch metadata, so the request guard decides on the server's own origin. Round trip of both NDJSON directions against recorded, sanitized CLI output; settings field round trip through the real settings route; F0.5 over a real WebSocket on the isolated production build.
- **Test Completeness Ledger:** one row per AC-1..AC-13 and E-1..E-22, all `tested`; evidence per row in the builder reports (test file and test name), machine-readable block in the F5 results. AC-11 and E-21 are tested by the gated live test (run locally twice, not in CI).
- **Confidence-pattern check:** depth: the three review rounds before the build and the two external code reviews each found new defect classes, the last round (external code review) found lifecycle races; a further adversarial pass (doubt review) follows before the commit. Breadth: every entry point of the one-writer rule has a refusal test; not covered by any automated test: a real phone, a real browser page (no UI in this unit), a hard server crash with a live chat child.

## Deviations found during build and review (disclosed)
- **E-9:** a refused WebSocket upgrade carries only an HTTP status in this framework, no body. Status: 403 setting off or request guard, 404 unknown task or unusable folder, 403 untrusted folder. The code is available from a plain GET of the same route; tests assert both.
- **E-13 / AC-6:** when a session exceeds 8 MiB, content is replaced by stubs marked as truncated, oldest first, in this order: finished tool results, then the payloads of answered permission / question / plan items (input, suggestions, plan text, questions), then finished text items, then the inputs of finished tools. A reconnect snapshot therefore carries the whole conversation up to that budget, and past it an answered request can appear without the content that was approved or asked; pending requests and the running message are never dropped.
- **E-5:** the assistant-work route keeps its published error code (`start_failed`) for a card with a live chat; the branch refuses without a spawn and is tested. The other entry points answer 409 `chat_session_running`.
- **E-12:** any kill of a task's terminal processes also ends its chat, with reason `stopped`; close, delete and backlog use `task_closed`.
- **E-11 / AC-4 (doubt review):** a chat nobody is attached to and that shows no activity for the idle limit (12 h) is ended even when a request is still pending; within that time a pending request waits without expiring. The session budget stays 8 MiB, the client send buffer cap is 24 MiB so a full snapshot always fits. Switching the setting away from chat ends every live chat; a client can end its chat with an `end` frame.
- **Doubt review (advisory, all addressed in fix round 3):** snapshot larger than the client buffer cap -> fixed · decided request payloads and reducer buffers outside the budget -> fixed · chat with a pending request never reaped, setting switched off leaves an unreachable chat -> fixed (idle ceiling, end on switch, `end` frame) · crash-orphan wording -> corrected above · stop before init -> fixed · request id namespace -> fixed · inbound frame queue -> fixed · version cache after an in-place CLI update -> fixed · assistant start route answered 500 for a chat refusal -> fixed.
- **AC-7 (stop before the first init):** while the status is still `starting` (child spawned, no init line yet) `stop` does not send an interrupt, because there is no turn to interrupt: it kills the child and ends the chat with `stopped`, the sockets are closed, and the conversation held in memory (the first message) is gone; a reconnect starts from an empty snapshot. With a turn running, `stop` interrupts and the session stays usable, as the criterion says. `end` and `stop` are handled ahead of a socket's queued frames.
- **Doubt re-check on the final state (advisory, fix round 5):** stop lost on a restart after an end -> fixed (a revived session is `starting` until its first init) · a decision read its payload after the eviction that could stub it -> fixed (payload copied first) · setting not re-checked at start -> fixed · single kill with no retry and no stdin EOF -> fixed · the four low code-review findings on the urgent `end` / `stop` path -> fixed.
- **Known low findings from the last code review, deferred to unit 2 (chat UI):** a resumed start sends `idle` and then `starting` in the same tick (a client could flicker); the kill retry covers only chats ended through `endTask`, not a child killed after a fatal CLI signal while a client stays attached; an entry past the idle limit is killed twice in one sweep.
- **Rebutted, not fixed (snapshot vs client buffer):** the session budget counts raw content bytes, not the serialized size. Content made mostly of control characters (six times larger when escaped) could push a snapshot past the 24 MiB client buffer on a slow link. Accepted for now: tool results are capped at 64 KiB each and terminal colour codes are a small share of real output; the claim in E-13 is therefore limited to ordinary text. Measuring by serialized size is a follow-up for unit 4 (robustness).
- **AC-7:** mode and model changes are refused with `turn_running` while a turn runs (the criterion says "while idle"); an invalid mode is always `invalid_mode`.

## Verification (medium+)

- **Surface:** api
- **Runner command:** `node client/e2e/isolated-stack.mjs client/e2e/flows/chat-engine-ws.spec.ts` (WebSocket driven from Playwright against the isolated production build, CLI replaced by the scripted stand-in through the documented test seam)
- **Evidence path:** `.shipwright/runs/iterate-2026-12-19-chat-engine-server/`

## Engineering criteria added by the plan reviews (binding for the build)

These refine the acceptance criteria above; each needs a test. Where they sharpen an AC, the sharper text wins.

- **E-1 full argv (AC-2).** Fixed flags: `-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --replay-user-messages --permission-prompt-tool stdio --permission-mode <mode>`; `--permission-mode` is ALWAYS passed (default `default`), so a `defaultMode` in the user's settings can never decide it.
- **E-2 fresh, resume, fork (AC-2).** Decided at spawn time by whether `<uuid>.jsonl` exists (filename-first discovery): absent -> `--session-id <uuid>`; present -> `--resume <uuid>` without `--session-id`; a never-started fork task -> `--resume <parent> --fork-session --session-id <uuid>`. Plugin dirs are re-passed on every path. One shared argv builder (`core/launcher-argv.ts`) feeds the terminal command strings and the chat argv.
- **E-3 task state.** A chat start marks the task launched exactly like the ordinary launch route does (same store method, `proper-lockfile` path), so a later terminal Launch resumes instead of re-creating the session.
- **E-4 mode allowlist (AC-7).** `set_mode` accepts only `default | acceptEdits | auto | plan`; anything else is `invalid_mode`. If the CLI's init event ever reports `bypassPermissions`, the child is killed and the session ends with `bypass_detected`.
- **E-5 one writer, every entry point (AC-8).** A live or starting chat refuses, with 409 `chat_session_running`: terminal WS upgrade, prewarm, terminal paste-image, launch / resume / relaunch / fork, `start-in-terminal`, `assistant-work`. The pty create gate is COMPOSED (assistant verdict AND chat verdict), never replaced, and the Claude-spawn routes that skip the gate check the chat manager explicitly. Chat start refuses with `terminal_session_running` when a pty for the task exists, is stopping, or may be stranded in the terminal host (`ptyManager.preflight`). "Terminal running" means "a pty exists", fail closed.
- **E-6 race windows (AC-8).** The manager registers a `starting` entry synchronously before its first await; it re-checks the pty state synchronously after the last await, immediately before spawn; `isLive` stays true until the child's `exit` event. One race test per window.
- **E-7 session busy elsewhere.** Chat start is refused with `session_maybe_live_elsewhere` when the session JSONL was modified within the last 30 s and the last writer was not this server's own, already exited chat child (covers a session running in the user's own terminal).
- **E-8 request guard (AC-9).** WS upgrade and `paste-image` pass the same checks as operator routes (`lib/operator-route-guard.ts` semantics: `Sec-Fetch-Site` same-origin when present, own origin otherwise, missing Origin refused), and chat is refused outright while the trusted-origin policy trusts any Origin (`open` profile, `HONO_HOST` wildcard). Both routes are gated by the `taskView` setting.
- **E-9 when a refusal is sent.** At upgrade (HTTP refusal): setting off, request guard, unknown task, untrusted cwd. At start, as an `error` frame with a code and re-evaluated on every start: everything else.
- **E-10 answers.** Accepted only for a pending id of the matching kind in the current process; first answer wins, a second gets `already_decided`; the outcome goes to every attached client; a failed stdin write re-opens nothing and ends the session with `process_ended`.
- **E-11 idle (AC-10).** Idle = no client attached AND no activity (no CLI output, no client frame, no detach) for the limit; a pending request or a turn flagged running does not exempt the chat (changed by the doubt review, see Deviations). Default limit 12 h (`SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS`), the terminal's value.
- **E-12 task lifecycle (AC-10).** Close, delete, backlog and the project-delete cascade end the task's chat process (process tree: `taskkill /T /F` on win32, process group elsewhere, same helper as `core/cli-child-spawn.ts`) and tell attached clients why.
- **E-13 caps.** Tool-result body per item 64 KiB with a truncation marker; images referenced, never inlined; per-session budget 8 MiB, oldest tool bodies become stubs; stdout line cap 4 MiB (oversize -> diagnostic, resync at next newline); stderr ring 16 KiB; inbound frame 256 KiB checked before parse; a client whose send buffer stays over 4 MiB is closed. Frames carry a per-session sequence number; the snapshot names the sequence it includes.
- **E-14 pipes.** `error` listeners on stdin, stdout, stderr and the child; writes queue behind `drain`; a write after exit is a typed `process_ended`; stdout decoded with `StringDecoder`, split on LF, trailing CR stripped.
- **E-15 child env.** `buildSpawnEnv` (terminal strips) plus removal of the proxy token, Leadwright and Shipwright secrets; Claude login variables are kept; the env is never logged. A table test pins kept and stripped names.
- **E-16 trust.** `external/assistant-start/folder-trust.ts` on the realpath of the cwd; test with mixed case and forward slashes.
- **E-17 CLI version.** Below the version the contract test was proven on (`CHAT_MIN_CLI = 2.1.353`), chat start is refused with `chat_cli_unsupported`; when the installed version differs from `CHAT_VERIFIED_CLI`, the snapshot carries a notice that this CLI version is not verified for chat. An init event without the expected shape ends the session with `chat_cli_incompatible`.
- **E-18 test seam.** Unit and integration tests inject the spawn function in-process. The environment seam for F0.5 is honoured only when `SHIPWRIGHT_E2E_ISOLATED=1`, the bind host is loopback, and the value is `[node, <absolute path inside server/src/chat/fixtures>]`; otherwise it is ignored with a boot warning.
- **E-19 fixtures.** Synthetic or sanitized: placeholder paths, synthetic UUIDs, minimal content. A test fails on a drive-letter path or a user-profile path in any fixture.
- **E-20 paste (AC-13).** Calls `savePastedImage` directly with the central data dir rule; no pty exists afterwards; the pastes directory is passed to the child as `--add-dir`.
- **E-21 live contract (AC-11) also proves:** plan approval, `set_model`, that the CLI exits on stdin EOF, and that every fixed flag of E-1 is accepted.
- **E-22 docs and guards.** Rule 1 names three exceptions within the line limit; DO-NOT #17 and #19 wording follows; no new scanner suppression; `launcher.ts` and `_shared/helpers.ts` stay under 300 lines (new code in new files).

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** Sound direction; one-writer rule, request guard, explicit permission mode, resume selection, caps and crash-safe pipes had to be specified before the build.
- **Findings:** create gate is single-slot and skipped for Claude spawns (architecture, high, fix: E-5) · race windows (architecture, high, fix: E-6) · "live terminal" ambiguous, external terminal (architecture, high, fix: E-5, E-7) · origin check too weak for a process starter (security, high, fix: E-8) · test seam gate (security, medium, fix: E-18) · bypass via settings (security, high, fix: E-1, E-4) · proxy mode contradicts Codex refusal (completeness, high, fix: Assumption 6 rewritten, proxy mode out of scope) · resume vs fresh, task state (completeness, high, fix: E-2, E-3) · argv incomplete (completeness, medium, fix: E-1) · unbounded memory and frames (performance, high, fix: E-13) · stdin pipe error can crash the server (architecture, high, fix: E-14) · lifecycle edges (architecture, medium, fix: E-11, E-12; orphan after a hard crash disclosed) · child env (security, medium, fix: E-15) · trust in headless mode (security, medium, fix: E-16) · upgrade vs start refusals, multi-tab answers (architecture, medium, fix: E-9, E-10) · capability detection (completeness, medium, fix: E-17) · repo guards and limits (completeness, medium, fix: E-22) · fixtures carry machine data (security, medium, fix: E-19) · paste must not create a pty (completeness, low, fix: E-20)
- **Known limitations:** after a hard server crash chat children are not tracked by the next server. The orphan ends when it notices stdin EOF (E-21), possibly after finishing its current turn; in that window a terminal Launch for the same task is NOT refused (E-7 guards chat starts only). A deliberate caller on the same machine or tailnet can forge request headers; same limit as every operator route today.
- **Status:** 19 fixed, 2 disclosed (both below high)

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build option A; add criteria for resume, idle with a pending request, and CLI version range.
- **Findings:** necessity (low, fix: ADR states the exception is one module, argv, no shell) · smallest option is A, SDK would be the documented contract (low, fix: one sentence in the ADR) · resume vs session-id (medium, fix: E-2) · idle vs pending request (medium, fix: E-11) · external terminal as second writer (low, fix: E-7) · mode allowlist, shared guard (low, fix: E-4, E-8) · contract drift between manual runs (medium, fix: E-17) · approval quoted inside the spec (low, decline: the operator's message in the session is the record; the line stays as a pointer)
- **Known limitations:** none
- **Status:** 7 fixed, 1 declined

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-19-chat-engine-server/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed (option A, opt-in, terminal default)
- **Findings:** contract check depends on the maintainer remembering it (ownership, medium/low) -> accepted-and-fixed: E-17 notice for an unverified CLI version, one documented command in `docs/live-tests.md`.
- **Reconciliation:** the mini-plan had rejected B (no streaming, types into the TUI), C (measured: questions unavailable in hook mode, hook timeout) and D (operator constraint); both reviewers reached A without seeing those reasons.

## External Plan Review (glm approve, openai revise)
- reaper vs pending permission (medium) -> fixed E-11 · snapshot race (medium) -> fixed E-13 sequence numbers · WS auth (medium/high) -> fixed E-8 · ADR file missing in the plan (low) -> the ADR is written at finalization as a decision drop, repo convention · tree-kill on Windows (low) -> fixed E-12 · memory bound (low) -> fixed E-13 · launch race chat vs terminal (high) -> fixed E-5, E-6 · contract test misses plan approval and model change (medium) -> fixed E-21 · conflicting decisions from two clients (medium) -> fixed E-10 · recovery after child exit (medium) -> fixed E-2 · idle reaper kills useful work (medium) -> fixed E-11
