# Iterate Spec: chat-task-integration

- **Run ID:** iterate-2026-12-19-chat-task-integration
- **Type:** feature
- **Complexity:** medium (classifier: medium, keyword)
- **Status:** draft
- **Series:** unit 3 of the native-chat feature (1 server engine, PR #777; 2 chat screen, PR #778; 3 this unit: Settings switch and starting a task in the chat; 3b chat in the Mission tab; 4 hand-over between chat and terminal in the right info panel, history after a restart, a way to trust a folder). Serial iterates, one PR each, no campaign.

## Goal

Make the chat usable as the way to work a task. The operator can switch between Terminal and Chat on the Settings page. With Chat selected, every button that starts a task starts it in the chat: the server builds the task's start command (the slash command with its brief) exactly as for a terminal launch, starts the chat and sends that text as the first message. With Terminal selected, nothing changes.

## Background

Unit 2 shipped the chat screen but left it switched on only through the settings API, and made every launch entry point inert for a chat task. The scout for this unit found that this is not enough for a visible switch: besides the header buttons, eight other places start a task (board and list cards, the new-task dialog, the wizard, campaign and master-run buttons, the pipeline continue flow, the scoped iterate box). All of them post to the launch route, which marks the task "Awaiting launch", and then hand the command to the terminal; in chat view that hand-over is dropped and nothing starts. Two places also create a terminal in advance (the inbox "discuss in terminal" button and the launch prewarm), which blocks the chat for that task.

The start text ("prompt") is today only available shell-quoted inside the command string. There is no route to send a chat message; only the chat pane's own socket can.

## Assumptions (operator decisions, 2026-12-19, and one open point)

1. A simple switch Chat or Terminal (operator). Terminal = exactly as today. The default stays Terminal.
2. In chat view the header button is called "Start", not "Launch"; Resume does not exist in chat view because writing a message resumes the session (operator). Terminal view keeps Launch and Resume.
3. Tasks the engine refuses by design (Codex runtime, claimed by an assistant) keep the terminal and its buttons even when the switch is on Chat (unit 2).
4. **Open point, decided here for now:** the operator asked for the switch "under Remote access". The Settings page has no such section (sections: Reminder mail, Task states, Terminal, Standalone view, Codex, Stack profiles, Configure actions, Leadwright, Install as app). The switch is placed as the first row of the existing **Terminal** section, which is where the operator first located it ("Es gibt bereits einen Terminal-Eintrag"). Moving it later is a one-file change. Reported to the operator.
5. "Relaunch" does not exist as a button in the app (only "Copy Resume command" in the task menu); nothing to mirror.
6. The series is released for autonomous execution; the approval gate of this unit is covered by that statement.

## Acceptance Criteria

Agent-verified (F0.5 drives the built page in a browser against an isolated server with the scripted stand-in for the CLI):

- [ ] **AC-1 switch.** The Settings page shows a control "Open tasks as" with Terminal and Chat in the Terminal section. It shows the stored value (Terminal when nothing is stored), saves on change, and a task page opened afterwards uses the chosen view.
- [ ] **AC-2 Start from the task page.** In chat view a task that was never started shows a primary button "Start" in the header. Pressing it starts the chat and the task's start command appears as the first message of the conversation (for an iterate task: the slash command with autonomy flag, parameters and the description, the same text a terminal launch would pass to Claude). The button is gone once the task has been started.
- [ ] **AC-3 Start from everywhere else.** In chat view a task started from a board or list card, the new-task dialog, the wizard, a campaign or master-run button, the pipeline continue flow or the scoped iterate box starts in the chat with its start command as the first message, and the task page that opens shows that conversation. No terminal is created for the task.
- [ ] **AC-4 nothing to send.** In chat view, starting a task that has no start command (a plain task without a description) or that was already started sends nothing, starts no process, and the chat is ready for the first typed message.
- [ ] **AC-5 no Resume, no dead ends.** In chat view the header shows no Resume button, the task menu has no "Copy Resume command", a failed launch offers "Start again" (which behaves like Start) instead of two inert buttons, and the design-gate card offers "Open chat" instead of an inert Approve.
- [ ] **AC-6 a start that is refused.** When the chat cannot start (folder not trusted, a terminal runs for the task, the CLI is missing or too old), pressing Start shows the reason in plain words, the task does not move to "Awaiting launch", and nothing is left running.
- [ ] **AC-7 no terminal behind the chat.** In chat view no button creates a terminal for a chat task in advance (inbox "discuss", launch prewarm); such a button opens the task page instead.
- [ ] **AC-8 terminal unchanged.** With the switch on Terminal (or never set) every launch path returns the same command strings as before and starts no chat; Codex and assistant-claimed tasks behave as terminal tasks under either setting.
- [ ] **AC-9 one start only.** Pressing Start twice, or starting the same task from two tabs, sends the start command once.

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.86 Chat with Claude inside a task: 9 new acceptance criteria (switch, start in the chat). The mode for new chats and the way out of an untrusted folder are built and tested as engineering criteria E-20 and E-21; they were added after the acceptance criteria of this run were frozen, and changing a frozen list needs the operator's own signature.
- **ADD / REMOVE:** none

## Out of Scope

- Chat in the Mission tab (unit 3b).
- Hand-over to the terminal and back for a running session, history after a server restart, session budget (unit 4).
- Codex chat. Board card labels (they keep "Launch"/"Resume"; they open the task).
- Session name parity: the chat names the session with the bare task title, the terminal with an action prefix ("Iterate: ..."). Left as is.

## Design Notes

- Switch: the shared segmented control, label "Open tasks as", options Terminal and Chat, help text "Chat shows a conversation in place of the terminal. Tasks on Codex or owned by an assistant always use the terminal." Applies on change, no Save button. Phone: title, help, control below (as the other rows of the card).
- Start: same primary button geometry and colour as Launch (one colour for launch actions), label "Start", play icon. Test id must not start with `chat-` (it sits outside the chat folder) and must not contain "create".
- After Start on the task page the view switches to the tab that holds the chat (desktop "Files & Chat", phone "Chat").
- Refusals reuse the chat's refusal texts.

## Affected Boundaries

- `POST /api/external/tasks/:id/launch`: response gains `target: "chat" | "terminal"`; for target chat the server starts the chat itself. Command strings for target terminal stay byte-identical.
- Launch branches and `core/actions-substitute.ts`: each branch additionally returns the start text unquoted. The quoted command must not change.
- Chat engine: a server-side entry to send a first message without a browser socket.
- `GET/PUT /api/settings` `taskView`: first client writer.
- Client: launch hook result, header buttons, failure notice, design-gate card, inbox discuss button, task menu.

## Confidence Calibration
- **Boundaries touched:** see above.
- **Empirical probes run:** (1) live contract against CLI 2.1.353, twice: a plugin slash command with argument and brief sent as one chat message is executed as a command (E-13). (2) the fake CLI now writes the session file on the isolated stack; this exposed that a second launch while the own chat runs was refused, fixed. (3) forged cross-site launch request against the route: no chat, no message, no state change after the origin guard. (4) hand-edited `chatDefaultMode` in the settings file: ignored at start, falls back to `default`. (5) official full run in WSL on the final tree: server 7566 passed and 54 skipped, client 6682 passed, including the type check of the browser tests; browser specs 24 of 24. (6) the first CI run failed that type check (a plain module imported a type from a component file); fixed by moving the type, and the check is now part of the local full run.
- **Test Completeness Ledger:** 19 behaviors, 18 tested and 1 untestable (`requires-external-nondeterministic-service`: the live CLI contract, run by hand, result above); all 9 acceptance criteria covered; one `integration` behavior (launch route, engine, socket, page and stand-in CLI in a real browser). Machine-readable in the run's test results entry.
- **Confidence-pattern check:** depth: three review rounds each found a real defect after the suite was green (stored bypass mode, second launch refused, cross-site start), the last full round found no blocking issue; one low test-hygiene finding (a vacuous assertion in launchGuards.chat.test.tsx) was deferred to the next unit. Breadth: every launch entry point follows one typed answer, tested per entry point. Not proven: the real CLI inside the browser flow (stand-in CLI there), a physical phone, and the states `launch_failed` and design gate in a browser (unit tests only).
- **Visual review:** three screens on desktop and phone approved (Settings rows, the inline confirmation, Start with the empty-chat hint). Found and fixed from the screenshot before review: the confirmation's two choices rendered as bare text, now outline buttons; the code reviewer re-reviewed this and the later CI fix at the final pin; the screens were recaptured and approved again. Not in the bundle: the untrusted-folder refusal (the refused launch logs a console error the capture tool rejects; asserted in `chat-start.spec.ts`), 'Start again' and 'Open chat' (labels on reviewed components).

## Verification (medium+)

- Unit: start text per launch intent equals the positional argument of the built command (round trip: unquote the posix command's last argument and compare); launch route with target chat (start, refusal, nothing to send, dry run, twice); settings card; header buttons per view; failure notice; design-gate card; menu model.
- Browser (isolated stack, stand-in CLI): AC-1, AC-2, AC-3 (board card and new-task dialog), AC-4, AC-5, AC-6 (untrusted folder), AC-7, AC-9; spec 35 and the unit 2 chat specs stay green.
- Live contract test (manual, not CI): a plugin-namespaced slash command with arguments and a description in one message is executed as a command. Run once in this unit and recorded.

## Engineering criteria added by the plan reviews (binding for the build)

Target decision
- **E-1 one rule, on the server.** `launchTarget(task, ctx)` returns `chat` only when all hold: Settings `taskView` is `chat`; the task's runtime is Claude; the task has no claim and is not an assistant's task (the same classification the chat engine's start check uses, imported, not copied); the launch is not claim-authorized and not a dry run; no terminal process exists or is stopping for the task; and the resolved action can be reproduced as a chat start (E-4). Otherwise `terminal`, and the response is byte-identical to today.
- **E-2 decided before the refusal check.** The target is decided before `deps.launchRefusal` runs (launch route, today line 102). For target chat a live chat is not a refusal; the assistant refusals stay. For target terminal the refusal is unchanged (409 `chat_session_running`).
- **E-3 the response is a discriminated union and the client follows it.** `{ target: "terminal", task, commands, ... }` as today, or `{ target: "chat", task, started: boolean, warning? }` with **no `commands`**. The type lives in `server/src/types/` with a verbatim client mirror in a new file under `client/src/types/` (not in `externalApi.ts`, which is at its size ceiling). Every caller handles both. Target terminal while the page shows chat: call `fallBackToTerminal()` and dispatch as today. Target chat while the page shows terminal: show the reload notice, dispatch nothing. No caller copies or dispatches a command for target chat (`AnswerInTerminalButton`, `useContinuePipeline` clipboard, `TerminalLaunchButton` privacy fallback, the six session-storage writers, the page hand-over).
- **E-4 start text comes from the substituter, and only reproducible actions go to chat.** The unquoted start text is the substituter's own inner string, returned next to the command, never parsed back out of a command. An action goes to chat only when its command template, placeholders removed, is the shape the chat reproduces: cd prefix, `claude`, `--session-id {task.uuid}`, `--name {task.session_name}`, `{plugin.dirs}` and exactly one of `{task.initial_prompt}` or `{task.description?}`. Any other template (literal flags, `{task.parameters?}` or `{task.autonomy_flag?}` outside the prompt, a literal slash command) is target terminal. Branches with a `slashCommand` positional (campaign, campaign step, master run fresh, phase task fresh) return it as start text. Resume, the plain fallback, a phase task or master run with an existing session: no start text. The description stays flattened to one line, as for the terminal.
- **E-5 round trip.** Per launch intent a permanent unit test parses the posix command into arguments and compares the positional after the flags with the start text; "no positional" is a valid case.

Starting
- **E-6 send only into a fresh session, under a per-session id.** The start text is sent only when this start spawned a fresh session (no session file existed) and no user message has been accepted since that spawn; the id is `start-<sessionUuid>` (passes the id rule and the 64-character limit). A start on an existing session, on a live chat, or with no start text sends nothing and answers `started: false`. The server entry lives in its own module beside `chat-frames.ts`, reuses the `send` path (same checks, same double check around the start), refuses for a session that is ending, and applies the inbound size limit to the start text.
- **E-7 state per outcome.** Refusal: 409 with the chat's refusal code, nothing patched, nothing running. `started: false`: no state and no `launchedAt` patched (metadata fields of the branch may be written). `started: true`: the engine's launched mark sets the state; the route then writes the branch's remaining fields (action, phase, phase task, run, master, description, autonomy) without the state. One test per branch that these fields survive a chat start; a test that Resume on an idle chat task keeps `idle`.
- **E-8 no error after a spawn.** Once the chat has spawned, the route never answers an error status: a persist failure is logged and answered 200 with `warning`; a non-refusal error from the first write ends the chat and is answered 409 `process_ended`. Test with a persist that throws.
- **E-9 the route waits** for the start and the first write, so a refusal is shown at the click.
- **E-10 access.** The launch route's existing request guards apply before any chat start; a test asserts that a request the guard refuses causes no message, no process and no state change.
- **E-11 prewarm is refused on the server.** `POST /api/terminal/:id/spawn` answers 409 `chat_target` when E-1 says chat. The WebSocket upgrade of the terminal is not changed. The inbox discuss button navigates on that answer.
- **E-12 mode for server-started chats.** Start value order: the mode chosen in the message field, else Settings `chatDefaultMode`, else `default`. `chatDefaultMode` accepts `default`, `acceptEdits`, `auto`, `plan`; anything else is 400. The engine's existing rule that a skip-all mode is never used stays the last line.
- **E-13 live contract first.** Before any client work: extend the live contract test with a plugin-namespaced command that takes arguments and a one-line brief in the same message, run it against the installed CLI, and record the result in the spec. If Claude does not execute it as a command, stop and report.

Client
- **E-14 page tab.** `TaskViewContext` gains `showWorkspace()`; Start, "Open chat" (design gate, answer button in the Mission feed) and the trust button use it. `chatRefusalText.ts` moves to `client/src/lib/` so the header can use the same texts; the chat folder imports it from there and gains no new importer. The refusal code is parsed out of the 409 body in one helper.
- **E-15 header.** Chat view: Start for a never-started task, nothing for a started one, both disabled while the view is still being decided. Terminal view unchanged. The task menu has no "Copy Resume command" in chat view. Failure notice: one action "Start again". Design gate: "Open chat". Mission feed "answer in terminal" button: "Open chat".
- **E-16 empty chat hint.** For a never-started task that has a start command, the empty chat says "Press Start to begin this task, or write a message." (passed in by the mount file).
- **E-17 settings.** Both rows state "Applies on every device." Choosing Terminal while Chat is stored asks once inline ("Running chats will be ended.") before saving. The phone summary line of the section names the stored view.
- **E-18 tests that pin the old behaviour are rewritten with explicit new expectations, not loosened:** `client/e2e/flows/chat-engine-ws.spec.ts` (launch with a live chat), `server/src/chat/chat-wiring.test.ts` (refusal), `TaskDetailHeader/chatMode.test.tsx` (Launch half; the Resume half and the pending cases stay), `launchGuards.chat.test.tsx`, `TaskDetailPage.chat.test.tsx`, `chat-pane.spec.ts` E-12 case.
- **E-20 mode for new chats (visible).** The Settings page shows "New chats start in" with Ask before edits, Accept edits, Auto and Plan mode. A chat started without a choice in the message field uses it; a mode that skips all permission checks is never offered and is refused by the server. Browser-tested.
- **E-21 folder not trusted.** When the chat is refused because Claude does not trust the folder yet, the pane offers "Open in terminal"; it shows this task with the terminal (`fallBackToTerminal()`), where Claude asks its own trust question on launch. Browser-tested.
- **E-22 one start per session.** Starting a task again after its chat process ended sends nothing (follows from E-6); tested.
- **E-19 rules.** DO-NOT #19 gets a one-line amendment (the launch route may start the chat and send the start text on the server, only on an explicit start, only into a fresh session; guard: the route test), with detail in `regression_guards.md`. Rule 1 wording stays true: the spawn stays in `server/src/chat/`.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** One server decision in the launch route is sound; six points had to change before the build.
- **Findings:** start text could be sent twice (high, fixed: E-6) · commands handed out for a session the chat owns (high, fixed: E-3) · page and server can disagree in both directions (high, fixed: E-1, E-3) · a launch that starts nothing still moved the task to awaiting launch (high, fixed: E-7) · persist failure after a spawn became an error (high, fixed: E-8) · target must be decided before the refusal check (medium, fixed: E-2) · where start text equals the positional (medium, fixed: E-4, E-5) · permission mode of server-started chats (medium, fixed differently: E-12, a default mode in Settings instead of keeping autonomous runs on the terminal) · ending session guard and file size (medium, fixed: E-6) · pinned tests (medium, fixed: E-18) · tab mechanism and refusal texts (medium, fixed: E-14) · settings traps (medium, fixed: E-17; the section keeps its name) · prewarm decision on the server (medium, fixed: E-11) · DO-NOT #19 (medium, fixed: E-19) · untrusted folder (low, fixed: E-21) · typing before Start (low, fixed: E-16) · size cap, type file, chat_disabled fallthrough, name parity (low; first two fixed, last two disclosed).
- **Known limitations:** a start that is refused with `chat_disabled` because the setting changed during the request is answered as a refusal, not retried as a terminal launch. The session name differs between chat and terminal.

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build option A; D and E leave a shipped feature unreachable, B and C repeat the decision in nine places or depend on a mounted page.
- **Findings:** necessity (low, agreed) · smallest option A, keep the server entry on the send path (medium, fixed: E-6) · refused start must persist nothing, successful start must keep the pipeline fields (high, fixed: E-7) · a claim-authorized launch must never go to the chat (high, fixed: E-1) · one-start rule must not rest on memory alone (medium, fixed: E-6) · failure between spawn and first write (medium, fixed: E-8, E-9) · second output can drift (low, fixed: E-4, E-5).
- **Known limitations:** none

## Architecture Review
External, two models (GLM and OpenAI), both **approve** option A. GLM: fold the round-trip comparison into the permanent unit suite (fixed: E-5). OpenAI: no findings; notes that a command preview must use the dry-run mode, since a normal chat launch starts work (holds: E-1).

## External Plan Review (glm no verdict line, openai revise)
- one start per task under concurrency, not per launch key (both; fixed: E-6)
- one target predicate, not a copy per caller (GLM; fixed: E-1, E-3, E-11)
- first message exactly once in an already mounted pane (GLM; browser spec asserts it)
- description with line breaks or a leading slash (GLM; the description is flattened to one line and follows the slash command, as for the terminal; a plain task whose description starts with a slash behaves as it would in the terminal; disclosed)
- state transitions per outcome (OpenAI; fixed: E-7, E-8)
- eligibility by lifecycle, retry after a failed start (OpenAI; fixed: E-6: a failed start never accepted the id, so "Start again" sends)
- live contract test first (OpenAI; fixed: E-13)
- both stale-view directions (OpenAI; fixed: E-3)
- access guard (OpenAI; fixed: E-10)
- do not rebuild a custom action from metadata (OpenAI; fixed: E-4)

## Live contract result (E-13)

- **Date / CLI:** 19 December 2026, Claude Code 2.1.353, model haiku, permission mode `default` with every permission request denied by the test, empty temporary folder.
- **Test:** `server/src/chat/chat-cli-contract.live.test.ts`, step 10b, run with the live config (`vitest.live.config.ts`, gate `SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1`), twice (second run together with step 10); both green.
- **Sent as one user message:** `/ctplug:mark --auto Fix the widget label in one line`. `ctplug` is a throwaway plugin the test writes into the temp folder and loads with `--plugin-dir` (the production mechanism). Its command `mark` has `$ARGUMENTS` and a body that asks for the marker word `NAMESPACEDCMD` followed by the arguments. No installed command was used: the installed Shipwright commands start work (dev servers, builds) and cannot be called harmless.
- **What came back:** `NAMESPACEDCMD --auto Fix the widget label in one line`. The marker word exists only in the command body, and the flag and the brief arrived as arguments, so the message was executed as a command, not answered as plain text. Result subtype `success`.
- **Verdict:** a plugin-namespaced slash command with an argument and a one-line brief in the same first message is executed as a command. The build continues.

## Code Review Round 1 (spec-reviewer reject, external code review revise)

- **Fixed in `82f7a437d` and the follow-up commit:** stored default mode is validated at the start (E-12, security); "Resume on an idle task keeps idle" test (E-7); a failed launch leaves its failure state after a successful chat start (AC-5); a failed first write is retryable (test); an ignored `chat_session_running` applies again on every early error (E-2); the prewarm follows the stored action's template (E-1/E-11); every launch intent is driven through its real branch in the round-trip tests (E-5); the empty-chat hint follows what the server sends (E-16); the settings summary names the view in both directions (E-17).
- **Known limitation (E-8, accepted by the spec reviewer):** when the engine's launched mark fails to save and the launch branch has no other field to write, the launch answers 200 without `warning`. The chat keeps running and shows its own notice; no error status follows a spawn.
- **Known limitation (builder departure 3):** a phase task started in the chat names its session with the task's title as it stood at the start; the terminal uses the derived phase name.

## Code Review Round 2 (code-reviewer: one high, then lows only)

- **Fixed in `aecd18ced` and the follow-up commit:** a second launch while this server's own chat runs answers `started:false` instead of the false refusal `session_maybe_live_elsewhere` (the stand-in CLI now writes a session file on the isolated browser stack, so the browser specs take the real discovery path); an over-long start text leaves no registry entry; the off-page launch callers show a chat refusal in words; a start while the chat is being closed is refused with `session_ended` before the busy check.
- **Known limitation (accepted):** a second server start that arrives while another start is still in flight answers `started:false` at once. If that first start then fails, only the first caller sees the reason; the second page shows the chat's own ended state.
- **Not done (non-blocking):** `useNewIssueFormSubmit.ts` keeps its own copy of the hand-off that `terminalLaunchHandoff.ts` now holds.

## Doubt Review (doubt-reviewer, advisory-must-address)

- **Fixed in `ab52ea5ee` (security):** the launch route has no origin guard of its own and, with this unit, can spawn a Claude process. A launch now reaches the chat only when the request passes the chat guard's own decision (`createChatOriginVerdict`: refused under an any-origin policy, otherwise the operator route guard). A request that fails takes the terminal path exactly as before this unit.
- **Fixed in `ab52ea5ee`:** an action launch whose task folder is not the project folder goes to the terminal (the terminal command runs in the project folder, the chat in the task folder).
- **Fixed in `ab52ea5ee` and the follow-up commit:** a fork task with no session of its own gets no start text and no process from a server start; this is decided before the spawn.
- **Fixed in the follow-up commit:** the chat wiring and the operator routes share one audit sink per data folder (`sharedOperatorRouteAudit`); two sinks over one file each rotated it.
- **Pre-existing, not changed here:** on the terminal path a cross-site launch request still gets command strings and moves the task to "awaiting launch", as before this unit; it starts no process.
