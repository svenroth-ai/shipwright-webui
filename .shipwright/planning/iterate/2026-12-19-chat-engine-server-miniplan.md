# Mini-Plan: chat-engine-server

- **Run ID:** iterate-2026-12-19-chat-engine-server
- **Spec:** `.shipwright/planning/iterate/2026-12-19-chat-engine-server.md`
- **Reference (not merged, read-only):** spike clone `C:\01_Development\shipwright-webui-spike-chat`, `server/src/spike-chat/{session,routes,types,config}.ts`, `spike/probe*.mjs`, `spike/ws-test.mjs`, `spike/ws-free.mjs`.

## 1. Files

New, all under 300 lines, server only:

| File | Purpose |
|---|---|
| `server/src/chat/chat-types.ts` | Client-facing model: items, frames, status, error codes |
| `server/src/chat/chat-protocol.ts` | Parse one CLI stdout line into a typed event (unknown -> diagnostic); encode user message, control_response, control_request (interrupt, set_model, set_permission_mode). The ONLY file that knows the CLI wire format |
| `server/src/chat/chat-argv.ts` | Build the argv array from the task (session id or resume, name, add-dir, plugin dirs, mode, model) and the child env (strip session markers and credentials like `terminal/spawn-env.ts` and `assistant-work/launch.ts`) |
| `server/src/chat/chat-process.ts` | Spawn (`shell:false`, argv array, tree-kill, drain stderr), line splitter over stdout, serialised stdin writer |
| `server/src/chat/chat-session.ts` | Reducer: CLI events -> item list + status; pending requests; snapshot; subscribers |
| `server/src/chat/chat-manager.ts` | Registry by taskId, single-flight start, pre-start checks, idle reaper, `killAll()`, `isLive(taskId)` |
| `server/src/chat/chat-ws.ts` | WebSocket handlers: snapshot on open, frames in/out, heartbeat (`terminal/ws-heartbeat.ts`) |
| `server/src/chat/routes.ts` | `createChatRoutes(deps)(app)`: WS upgrade with all refusals inside the factory; `POST paste-image` |
| `server/src/chat/fixtures/*.ndjson` + `fake-claude.mjs` | Recorded CLI lines (from the spike probes) and a scripted stand-in CLI for tests |
| `server/src/chat/*.test.ts` | Unit + integration tests per step below |
| `server/src/chat/chat-cli-contract.live.test.ts` | AC-11, gated, listed in `scripts/live-test-manifest.ts` + `docs/live-tests.md` |
| `client/e2e/flows/chat-engine-ws.spec.ts` | F0.5: drives the WS against the isolated stack |

Edited:

| File | Change |
|---|---|
| `server/src/index.ts` | One call `createChatRoutes(...)` next to `createTerminalRoutes`, `chatManager.killAll()` in shutdown. Grandfathered file: minimal forced lines + `note` in the bloat baseline |
| `server/src/core/launcher.ts` (or new `core/launcher-argv.ts`) | Export a structured argv builder so chat and terminal share one source for session/resume/name/plugin-dir rules; `buildCopyCommands` output stays byte-identical (pinned by existing tests) |
| `server/src/types/settings.ts`, settings validator, `client/src/types/settings.ts` mirror | Optional `taskView?: "terminal" \| "chat"`, default terminal, write-on-touch |
| `server/src/terminal/pty-create-gate.ts` wiring + launch route | Refuse shell / launch while `chatManager.isLive(taskId)` (409 `chat_session_running`) |
| `server/src/external/_shared/helpers.ts` (`withLiveSession`) | Overlay `liveChat: boolean` on task reads (needed by units 3 and 4; additive) |
| `CLAUDE.md` rule 1 | Third exception, one line, <= 700 chars |
| `.shipwright/agent_docs/regression_guards.md`, `architecture.md` section 1 + Standing rules | Mechanics and rationale |
| `.shipwright/planning/01-adopted/spec.md` | FR-01.86 row + AC block, FR-01.28 update line |
| `.shipwright/config/shipwright_sync_config.json` | Map `server/src/chat/**` to FR-01.86 |

## 2. Work breakdown (TDD, in order)

1. **Protocol.** Fixtures from the spike probes; `chat-protocol.ts` parse/encode. Tests: every recorded line type parses; unknown type and non-JSON line become a diagnostic (AC-12); encode round-trips byte-exact against the frames the spike sent (boundary probe).
2. **Session reducer.** Tests on fixture streams: delta accumulation and stable ids (AC-3), tool use/result pairing, permission/question/plan pending -> decided (AC-4, AC-5), snapshot equals replay of all frames (AC-6), status transitions init -> result, mid-turn message folded into the running turn.
3. **Argv and env.** Shared argv builder exported from the launcher; tests: fresh vs resume, name sanitising, plugin dirs repeated, no `bypassPermissions`, no shell metacharacter path, env strips session markers and credentials; `buildCopyCommands` snapshot unchanged.
4. **Process.** `fake-claude.mjs` replays a fixture and answers control frames; tests: line splitting across chunk boundaries and multi-byte characters, stdin write ordering, exit handling, tree-kill on stop (AC-10).
5. **Manager and checks.** Tests: single-flight start (AC-2), refusals (AC-9), one-writer rule both directions (AC-8), idle reap, `killAll`.
6. **Routes and WS.** Integration tests with an injected spawn function: gate off by default (AC-1), origin refusal, snapshot on reconnect, stop / set_mode / set_model (AC-7), paste-image (AC-13).
7. **Wiring.** `index.ts`, pty create gate, launch route, `liveChat` overlay; settings field with mirror + drift guards.
8. **Live contract test** (AC-11) incl. the slash-command probe; run once locally, record the result in the spec.
9. **F0.5 spec** against the isolated stack with the stand-in CLI through the seam `SHIPWRIGHT_CHAT_CLI_OVERRIDE` (JSON argv prefix, same class as the existing `SHIPWRIGHT_PTY_SHELL_OVERRIDE`; refused unless `SHIPWRIGHT_NETWORK_PROFILE=local`).
10. **Docs and spec**: rule 1, regression guards, architecture, FR-01.86, sync config.

## 3. Component hierarchy

n/a (no UI).

## 4. Data model changes

`settings.json`: optional `taskView`. No change to `sdk-sessions.json` (the chat/terminal choice per task comes in unit 3; `liveChat` is a read overlay, not stored).

## 5. Test strategy

- Unit + integration in `server/` with fixtures and the stand-in CLI; every test tagged `// @covers FR-01.86`.
- Round-trip tests for both NDJSON directions and the settings field (`touches_io_boundary`).
- Live contract test, gated, never in CI.
- F0.5 web-less E2E over the real WebSocket on the isolated production build.
- Full server + client suites through `scripts/f0.py`.

## 6. Alternative approach

- **A (chosen): own child process speaking stream-json.**
- **B: keep the terminal as the engine and put a chat skin on the pty** (render from the JSONL, type the user's input into the TUI).
- **C: answer permissions through documented HTTP hooks instead of the control channel.**
- **D: depend on the Agent SDK.**

Rejected because: B has no token streaming and types into a TUI, which is the timing-fragile part of the 2026-04 attempt; C was measured in the spike: AskUserQuestion is not offered to the model in that mode and a hook is cancelled at its timeout (default 600 s), so it cannot carry Shipwright's questions; D is excluded by the operator (dependency and terms), and wraps the same binary and wire anyway.

## Open risks carried into the build

1. Whether a slash command works as a stream-json user message is unproven (step 8). If it does not, unit 3 cannot launch Shipwright actions through chat and the series stops for a decision.
2. Proxy mode (`codexIntegrationMode: "codextender"`) is in scope: step 3 reads `launcher-codextender.ts` and `runtime-chokepoint.ts` and gives the chat child the same proxy environment and liveness gate; a dead proxy refuses the start (`chat_proxy_unreachable`). No silent bypass.
3. `-p` mode and folder trust: confirm the CLI's behaviour in an untrusted folder; the engine refuses first either way (AC-9).

## Amendments after the plan reviews (binding)

The spec section "Engineering criteria added by the plan reviews" (E-1 to E-22) is part of this plan. Changes to the file list:

- `core/launcher-argv.ts` is mandatory (not optional); `launcher.ts` keeps its output byte-identical.
- New `chat/chat-guard.ts` (request guard E-8, start checks E-5/E-7/E-9/E-16/E-17), `chat/chat-limits.ts` (caps E-13), `chat/chat-env.ts` (E-15).
- New `terminal/pty-gate-compose.ts` or equivalent: composes the assistant gate with the chat gate; wiring order test.
- Edits: `external/assistant-start/start-route.ts`, `external/assistant-work/*`, launch / fork / close / delete / backlog routes and the project-delete cascade (E-5, E-12), each a minimal call into the chat manager through an injected interface.
- `liveChat` overlay lives in a new helper file, not in `_shared/helpers.ts`.
- Proxy mode is out of scope (Codex-runtime only); open risk 2 is closed.
- Step 8 (live contract) runs BEFORE step 2, so the reducer is built on what the installed CLI really sends; its recorded output, sanitized, becomes the fixtures.
