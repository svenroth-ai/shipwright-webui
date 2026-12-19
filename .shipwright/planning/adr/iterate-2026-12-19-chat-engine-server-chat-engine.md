# Chat engine: a headless Claude process per task, as a third exception to "the server never starts Claude"

Run-ID: iterate-2026-12-19-chat-engine-server · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-19-chat-engine-server.md`

## Context

The embedded terminal is hard to use on a phone. The operator wants a chat view like the Claude apps, without the Agent SDK (he does not want the dependency or its licence terms to move under him).

This path was tried before. ADR-009 (2026-04-12) kept a persistent `claude` process on `--input-format stream-json`. ADR-034 (2026-04-19) removed it and made the server an observer, for four reasons: output had to be parsed by heuristics, the `@assistant-ui` library owned the conversation state, CLI upgrades kept breaking the coupling, and the subscription login did not work headless.

What is different now, measured on CLI 2.1.353 by the live contract test in this run:

- Every line is typed JSON (`system/init`, `stream_event`, `assistant`, `user`, `result`, `control_request`). No heuristics.
- Permission requests, questions (`AskUserQuestion`) and plan approval arrive as `control_request` / `can_use_tool` with `--permission-prompt-tool stdio` and are answered on stdin.
- The normal subscription login works headless.
- A slash command sent as the first user message runs as a command.
- No UI library is involved; the state model is ours.

What is NOT different: the control wire format is not a documented CLI contract. The documented contract is the Agent SDK, which speaks the same wire. The operator chose no dependency over a documented contract.

## Decision

1. The server may start `claude` for a chat: one headless child per task, argv array, no shell, from exactly one module (`server/src/chat/`). This is a third exception to architecture rule 1. It amends ADR-034's "webui owns no Claude subprocess"; every other ADR-034 rule stays (observer of the JSONL, no writes into it, stateless transcript reads).
2. Off by default. The engine is reachable only while Settings `taskView` is `chat`. The terminal stays the default and stays complete.
3. One writer per Claude session. A chat and a terminal never run on the same task at the same time; each side refuses the other at every entry point and re-checks right before its spawn.
4. `bypassPermissions` is never used, from any source: not from a client frame, not from the user's Claude settings (the argv always sets a mode), not from a CLI suggestion; a CLI that reports it is killed.
5. The CLI format lives behind one file (`chat-protocol.ts`). The server sends its own normalised model to the browser, so a later Codex adapter needs no client change.
6. The update risk is carried by: a live contract test against the installed CLI (manual, after a CLI update), a minimum and a verified CLI version with a visible notice, capability checks on `system/init`, and the terminal as fallback.
7. DO-NOT #3 (no chat composer) and its guard spec are NOT touched in this unit. They change in the unit that adds the UI.

## Alternatives rejected

- **Agent SDK.** Documented contract, same wire, same login rules. Rejected by the operator: no new dependency.
- **Hook route (HTTP PermissionRequest hook).** Documented, but `AskUserQuestion` is not offered to the model in that mode and a hook times out (default 600 s). Shipwright skills ask many questions.
- **Chat skin over the terminal (pty + screen scraping).** No new exception, but no streaming model, and input by typing into a TUI: the timing problem of the first attempt.
- **Observer-only chat (read the JSONL, send input through the pty).** Keeps rule 1, but permission prompts and questions exist only on the TUI screen.

## Consequences

- A CLI update can break the chat until `chat-protocol.ts` is adapted. The terminal is unaffected.
- After a hard server crash a chat child is not tracked by the next server. It ends when it notices stdin EOF, possibly after finishing its turn; in that window a terminal launch for the same task is not refused.
- A same-machine or tailnet caller that forges request headers can reach the chat routes, as with the other operator routes.
- A chat with no attached browser and no activity for 12 h is ended, even with a request pending (`SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS`).
- The session budget counts content bytes, not serialized size; content made mostly of control characters could exceed the client buffer on a slow link. Follow-up in the robustness unit.
- Dev mode through the Vite port is not yet proven against the own-origin guard; it is tested with a real browser in the unit that adds the UI.

## Review record

External plan review (two models), internal plan and architecture reviews, external architecture review (both approve), external code review (both "ship with fixes"), spec review, five code review rounds and two doubt reviews. The code reviews found real concurrency defects in rounds 1 to 3 (start cancelled by task end, sockets attached to a dropped session, an interrupted answer shown twice); all are fixed and pinned by tests. In one round the orchestrator had prescribed a reply format the recorder refused, and renamed two keys of the reviewer's reply to record it; the original is kept beside it.
