# Iterate Spec: chat-commands-mission

- **Run ID:** iterate-2026-12-20-chat-commands-mission
- **Type:** feature
- **Complexity:** medium (classifier: small, fall-through; raised by the scout: a new wire frame mirrored in two packages, a change of the CLI line parser, new keyboard handling in the message field, a browser flow)
- **Status:** draft
- **Series:** unit 3b of the native-chat feature (1 server engine, PR #777; 2 chat screen, PR #778; 3 Settings switch and starting a task in the chat, PR #779; 3b this unit: slash commands with a suggestion list; 3c chat in the Mission tab; 4 hand-over between chat and terminal in the right info panel, history after a restart). Serial iterates, one PR each, no campaign.

## Goal

Typing a slash in the chat's message field offers the commands that are available for this task: the commands of skills and plugins, the project's own commands and the built-in commands that work in a chat. The list comes from Claude itself, so it matches the plugins and skills of the task's folder without the app scanning any folder. Commands that are useless or harmful in a chat are not offered, and the one command that would detach the task from its session is refused.

## Background

Unit 1 proved that a plugin or project command typed as a chat message runs as that command. The operator asked for a suggestion list covering built-in and skill commands ("Mach das in 3b inkl vorschlagsliste. Interne und externe (Skills)"), and was told that built-in commands are offered only where a live test shows they work in a chat.

Live probes against the installed CLI (2.1.353, headless stream mode, empty scratch folder, 2026-12-19/20):

- The start line Claude prints for every turn (`system` / `init`) carries `slash_commands` (115 names on this machine, no leading slash, including the scratch folder's own command and plugin commands in the form `plugin:command`), `skills` (80 names, all of them also in `slash_commands`) and `terminal_slash_commands` (`doctor`, `color`, `focus`, `reload-plugins`). It is printed only after the first message, never before.
- Built-in commands that answer without a model turn: `/context`, `/usage`, `/model` (prints the model, `/model sonnet` sets it for the session), `/effort low`, `/mcp` (a one-line summary), `/config` (prints usage and can change the user's settings), `/rename x` (renames the session), `/agents` (prints that the wizard was removed).
- `/compact` works: a status line `compacting`, a `compact_boundary` line, then a user line that carries the whole summary and is NOT marked as a replay, a replayed user line `<local-command-stdout>Compacted </local-command-stdout>`, and a successful result.
- `/clear` prints a `conversation_reset` line and the next start line carries a NEW session id. A task is bound to one session id (architecture rule 2), so this would cut the task off from its history.
- `/doctor` (a terminal command) is treated as a prompt and starts a model turn with tool calls. An unknown command is answered by the model as text.
- A command typed by the user comes back as a replayed user line whose content is `<command-message>name</command-message>` and `<command-name>/name</command-name>`, not the typed text.

The parser keeps only model, permission mode, session id and capabilities from the start line today (`server/src/chat/chat-protocol.ts`), and the capabilities are dropped one step later. The recorded fixtures cut every list to three entries. The scripted stand-in for the CLI advertises no commands.

## Assumptions

1. The list is a convenience, not a boundary: the user can still type any command by hand. Only the session-clearing command is refused, because it breaks the task.
2. Claude marks its built-in commands itself (see "Probe after the plan reviews"). Of those the app offers only the subset proven to work in a chat: `compact`, `context`, `usage`, `effort`, `mcp`. `model` is proven too but left out, because the model control in the message field already does this and stays in step with the status data.
3. `reset` and `new` are treated like `clear`: Claude reports them as its aliases.
4. Before the first answer in a folder since the server started there is no list. The start button of unit 3 covers the usual first message. Persisting the list across a server restart is not built.
5. The series is released for autonomous execution; the approval gate of this unit is covered by that statement.
6. The chat in the Mission tab moves to its own unit 3c: one chat screen that changes its place between two tabs is a structural change of its own and should not share a PR with input handling.

## Acceptance Criteria

Agent-verified (F0.5 drives the built page in a browser against an isolated server with the scripted stand-in for the CLI):

- **AC-1:** Given a chat in which Claude has answered at least once, when the user types a slash as the first character of the message field, then a list of commands appears directly above the field and shows the commands of skills and plugins, the commands of the project and the built-in commands that work in a chat, each with a small label saying which of the three it is.
- **AC-2:** Given the open command list, when the user types further characters, then the list shows only commands whose name contains the typed text, names that start with it first, and when nothing matches or the text contains a space or a line break the list is gone.
- **AC-3:** Given the open command list, when the user picks an entry with Enter, Tab, a click or a tap, then the field contains a slash, the command name and one space, the field still has the focus, the list is closed and no message was sent.
- **AC-4:** Given the open command list, when the user presses the arrow keys, then the highlighted entry moves, and when the user presses Escape, then the list closes, the typed text stays and Enter sends the message again as usual.
- **AC-5:** Given the command list of a chat, when it is shown, then it never contains a command that only works in a terminal, a command that changes settings outside the task, the command that renames the session, or the command that clears the conversation.
- **AC-6:** Given a running or idle chat, when the user sends the command that clears the conversation, then the chat does not pass it to Claude, the field keeps the text and a message explains that this would detach the task from its history and that a new task is the way to start over.
- **AC-7:** Given a chat with at least one finished answer, when the user sends the compact command, then the conversation shows one quiet line saying the conversation was compacted and shows no bubble containing the summary text.
- **AC-8:** Given a project folder in which a chat has already answered since the server started, when the user opens the chat of another task in that folder and types a slash before sending anything, then the command list appears.
- **AC-9:** Given a phone-sized screen, when the command list is open, then every entry is at least 44 pixels tall, a long list scrolls inside itself, and the message field stays fully visible below it.
- **AC-10:** Given a task shown as a terminal, when the task page is open, then there is no command list and no message field, exactly as before.

## Spec Impact

ADD: ten acceptance criteria under FR-01.86 (Chat with Claude inside a task). No new requirement, no removed or changed criterion.

## Out of Scope

- Chat in the Mission tab (unit 3c). Hand-over to the terminal, history after a restart (unit 4).
- Suggestions for a slash that is not the first character, for `@` file mentions or for command arguments.
- Persisting the command list across a server restart; scanning plugin or skill folders.
- Removing the duplicated terminal hand-off code in the new-task dialog (older finding, unrelated to this unit).

## Design Notes

- The list is a plain list box inside the message field's container, opening upward. It is not a dropdown-menu primitive: those take the focus, and the focus has to stay in the text field so the phone keyboard stays open.
- Server side the filtering is one pure module, so a CLI update touches that module and the live contract test only.
- The command names travel in their own frame, not in the status data that accompanies every status change.

## Affected Boundaries

- CLI start line to server parser: three new lists read; malformed or missing lists must not fail the start.
- Server to browser: one new frame type in the mirrored wire types (`server/src/chat/chat-types.ts`, `client/src/types/chatWire.ts`).
- User text to CLI stdin: one new refusal before a message is written.

## Confidence Calibration
- **Boundaries touched:** (1) CLI to parser: the answer to the `initialize` control request, the `terminal_slash_commands` list and the `local_command` field of the result line, the line types `conversation_reset`, `background_tasks_changed`, `compact_boundary`; (2) server to browser: the `commands` frame and the snapshot field, one new error code, one new end reason, in the mirrored wire types; (3) user text to CLI stdin: the refusal of the session-clearing command on the browser path and the server-side start path.
- **Empirical probes run:** (1) Six probes against the installed CLI 2.1.353 in an empty scratch folder before and during the build: the start line's lists, which built-in commands answer without a model turn, the compact and the clear sequence, the session id after `/clear`, the `initialize` answer, the place of the replay of a message sent during a running turn. Each changed the plan (see Background and "Probe after the plan reviews"). (2) The live contract (two files) against the installed CLI with the `initialize` request in place: the whole earlier contract still passes; the session id equals the pre-bound one on a fresh start, a resume and a fork; the user's Claude settings file has the same hash before and after. (3) The compact and the clear exchange recorded from the real CLI and replayed through the real parser and reducer. (4) The browser flow on a 390 px touch viewport and with an emulated open keyboard (the shell cut to 300 px); the keyboard test fails with the earlier screen-relative height rule. (5) A second message during a slow first turn through the real stand-in process.
- **Test Completeness Ledger:** recorded in the run's test results entry (`.shipwright/agent_docs/iterates/iterate-2026-12-20-chat-commands-mission.test-results.json`): every behaviour of AC-1 to AC-10 and of the engineering criteria is tested; two behaviours are untestable here and named with their reason: Enter on a real phone keyboard (physical device) and the real CLI inside the browser flow (external non-deterministic service; covered by the live contract instead).
- **Confidence-pattern check:** depth: the review rounds kept finding real defects in the confirmation of queued messages (order-only matching, the stand-in replaying too early), which is the part with the least direct evidence; it now rests on four observed CLI sequences and one probe, not on an assumed protocol. What is still assumed, not observed: how the CLI replays a message that carries an attached image (the matcher falls back to the oldest message) and what it does with queued input after an interrupt (tested for the case that it drops it). Breadth: not proven are a real soft keyboard, a second CLI version, and plugins whose command names collide.

## Verification (medium+)

- Full suite in WSL through `scripts/f0.py` (server and client type checks, `typecheck:e2e`, both vitest suites).
- Browser flow `client/e2e/flows/chat-commands.spec.ts` against the isolated stack with the stand-in CLI, plus the existing chat specs and spec 35.
- Live contract test against the installed CLI, run once by the builder (not in CI).
- Visual review of the open list on desktop and phone.

## Probe after the plan reviews (2026-12-20, CLI 2.1.353)

The internal architecture review asked for one probe of option C before building. Result: a control request `{ "type": "control_request", "request_id": "...", "request": { "subtype": "initialize" } }` written to the CLI's stdin before any user message is answered within seconds, without a model turn and without tokens, by a `control_response` whose `response.commands` is an array of objects. Observed keys: `name`, `description`, `argumentHint`, and optionally `builtin: true`, `aliases` (the entry `clear` carries `["reset", "new"]`), `source` (`"project"` on the scratch folder's own command), `descriptionEnding`, `menuDescription`, `hostLineRunsOwn`. The same answer also carries data that must never leave the parser: the account's e-mail address and organisation, a process id, a home-folder path, the model list.

Decision: option C is the source (descriptions and Claude's own built-in flag), requested once per process start. Of the start line only `terminal_slash_commands` is read (amended after the code review: whether Claude marks those commands as built-in in its answer is not proven, so their names are dropped from the offered list by name); its other name lists are not parsed. If the full live contract does not pass with this request in place, the builder stops and reports; nothing is built on a fallback without a decision.

Observed line sequences the build must replay in tests (hand-written lines modelled on these, plus the recorded fixtures):

- Project or plugin command: start line, status, replayed user line in the `<command-message>` form (`isReplay: true`), assistant, successful result.
- `/context`, `/usage`, `/effort low`, `/mcp`, `/model`: start line, ONE `assistant` line carrying the whole text (no stream events seen in the probe summary), successful result with zero model turns. NO replayed user line.
- `/compact`: status `compacting`, hook lines, status with `compact_result`, start line, `compact_boundary`, a `user` line with the summary and without `isReplay`, a replayed user line `<local-command-stdout>Compacted </local-command-stdout>`, successful result.
- `/clear`: a top-level line `{ "type": "conversation_reset" }`, `system` / `background_tasks_changed`, a start line with a NEW session id, successful result. The probe process ended afterwards.
- `/rename x`: `system` / `session_title_changed`, assistant, result.

## Engineering criteria (binding for the build; revised after the four plan reviews)

**Source and filter**

- **E-1** Right after a chat process is spawned the engine writes one `initialize` control request. The first user message is never delayed by it; an answer that is missing, late, an error, or without a valid `commands` array means "no list" and nothing else. Only a valid array replaces a list the session already has; a valid empty array is authoritative.
- **E-2** One pure module `server/src/chat/chat-commands.ts` reads the answer. Only `response.commands` is read; no other field of the answer is stored, forwarded or logged (a test feeds an answer containing an e-mail address and a path and asserts that neither appears in any frame, snapshot or log call). An entry counts only if `name` is a string of 1 to 120 characters matching `^[A-Za-z0-9][A-Za-z0-9_:.-]*$`. `description` and `argumentHint` are optional strings, clipped to 200 and 80 characters, control characters removed. At most 1000 entries are read, at most 500 offered, sorted by name, no duplicates.
- **E-3** Offered: every entry without `builtin: true`, and of the built-ins only `compact`, `context`, `usage`, `effort`, `mcp`. Never offered: `clear` and every alias Claude reports for it, plus `reset` and `new` in any case. The wire entry is `{ name, description, argumentHint, kind }` with kind `builtin`, `project` (source is `project`) or `skill` (everything else). The labels shown are "built-in", "project", "skill".
- **E-4** The command list is never written to a log.

**Wire, memory**

- **E-5** The session sends one frame `{ type: "commands", commands }` through its normal emit path (so it carries a sequence number) when the list changes by value; the snapshot carries the current list and the browser replaces its list from every snapshot (an absent list is an empty one). `ChatMeta` is not extended. Mirrored wire types; the mirror test passes.
- **E-6** Folder memory in its own module (`chat-command-memory.ts`): the last valid list per folder key, at most 50 keys, oldest dropped first, in memory only. One function builds the key for writing and reading: the task's real working directory plus its plugin folders, sorted. The manager sets a new session's starting list from it when it creates the session. A pane already open on a sibling task sees a newly learned list only after its next snapshot; that gap is accepted.

**Session safety**

- **E-7** The manager passes the task's bound session id into the session. A start line whose session id differs from a set bound id ends the chat with its own end reason (mirrored, with a text in both end-text tables): "Claude switched to another session, so this chat was stopped. The task keeps its history." No comparison when no bound id is set. The shared test start line (`chat-fake-child.ts`) uses the test task's id from the same commit on. The live contract asserts that the start line's session id equals the pre-bound id on a fresh start, on a resume and on a fork; if one of these differs the builder stops and reports.
- **E-8** One pure static check of the message text: the first token, after trimming leading white space and compared case-insensitively, is `/clear`, `/reset`, `/new` or an alias learned for `clear`. It runs before the process is ensured, before the busy check and before any start-side effect, on the browser path (next to the image check in `chat-frames.ts`) and on the server-start path (next to the length check in `chat-server-start.ts`), and once more inside the session as a second line. Its own error code on both sides of the wire and in the error-text table. Tests: no spawn for an idle chat without a process, no stdin write on a running one, the specific code (not "busy") while a turn runs, a refused server-side start leaves task and session untouched.
- **E-9** `conversation_reset` (top-level type) and `background_tasks_changed` are known and ignored without raising the unknown-line counter. `compact_boundary` leaves the ignored set and produces exactly one notice of level info "Conversation compacted" (the existing quiet notice, no new item kind).

**Replays and local commands**

- **E-10** The user-line event carries whether the line is a replay (`isReplay === true`). Rule, tested against every sequence listed above: every message the app sent is confirmed exactly once; a line that is not a replay never confirms anything and never becomes an item; a turn that ends in a result without any replayed user line confirms the oldest unconfirmed message; a message queued behind `/compact` stays queued until its own turn. The existing tests that build user-replay events by hand keep passing (the new field is optional there or they are updated).
- **E-11** The text a local command answers with is visible in the conversation as ordinary assistant text, also when it arrives as one complete `assistant` line without stream events. A test with the hand-written `/context` sequence asserts the text is in the conversation model; the browser flow asserts it on the page.

**List box**

- **E-12** `role="listbox"` (named "Commands") with `role="option"` entries; the text field carries `aria-autocomplete="list"` always and `aria-controls`, `aria-activedescendant` while the list is open. It gets no role of its own and no `aria-expanded` (neither is valid on a multi-line text box; amended after the code review). It is rendered in the normal layout flow inside the composer, above the input box, with a maximum height tied to the pane (not absolutely positioned), so the dock grows, the conversation shrinks and the field and the "jump to latest" control stay visible. Each entry shows the name with its slash, the argument hint muted, one line of description (ellipsis), and the kind label.
- **E-13** Opening rule: the whole text matches `^/[^\s]*$`. Matching is case-insensitive on the name; names starting with the typed text first, then names containing it, each group by name; the first entry highlighted. Escape closes it until the text stops matching once or the field is emptied, and calls `preventDefault` and `stopPropagation` (a surrounding detail frame closes on an unprevented Escape).
- **E-14** The list's key handling runs before the existing early return for coarse pointers. While open, Enter and Tab accept and never send, on fine and coarse pointers; while the input method is composing nothing is intercepted. Accepting by pointer does not move the focus out of the field. On a phone the guaranteed way to accept is a tap; Enter there depends on the keyboard (documented, not an acceptance failure).
- **E-15** No list box when no commands are known or nothing matches. Names, hints and descriptions are rendered as text only; a test feeds a name-like description containing markup and asserts it is shown literally.

**Stand-in CLI, live contract, housekeeping**

- **E-16** The scripted stand-in answers `initialize` with a fixed small set (a skill with description and hint, a plugin command with a colon, a project command, the built-ins `compact`, `context`, `clear` with aliases, `config`, `rename`, `doctor`), plays the `/context` sequence (one assistant line, result) and the `/compact` sequence. A switch (an argument or an environment variable that reaches it in the isolated stack) makes it not answer `initialize`, for the "no list" test. Its other behaviour is unchanged.
- **E-17** Live contract, in a second live test file sharing the harness: the complete existing contract still passes with the `initialize` request in place; the answer lists the scratch folder's own command with source `project` and marks `compact`, `context`, `usage`, `effort`, `mcp`, `clear` as built-in; `/context`, `/usage`, `/effort low`, `/mcp` each end in a successful result without a model turn; `/compact` after one turn produces the boundary line; `/clear` produces a start line with a different session id; the three session-id checks of E-7. Before these steps the test hashes the user's Claude settings file and fails if the hash differs afterwards. Only the compact and the clear exchange are recorded as fixtures; the `initialize` answer and the outputs of `/context`, `/usage`, `/mcp` are never recorded (they carry the operator's account, skills, servers and usage). Every new fixture is read in full before it is committed, including the three command names the sanitiser keeps.
- **E-18** Files stay under 300 lines (`chat-manager.ts` is at 299 and `chat-session.ts` at 285: new logic goes into the new modules); new client files live in `client/src/components/chat/`; no new import of that folder from outside; no motion.
- **E-19** Carried over from unit 3: the assertion on `task-detail-failure-t1-locked-note` in `client/src/components/external/TaskDetailHeader/launchGuards.chat.test.tsx` is removed; the sentence "the last full round of all three reviewers found nothing" in the unit 3 spec is corrected to name the one deferred low finding.

## Open point for the operator (not blocking)

Commands that reach beyond the task stay typable by hand: `/config` (changes Claude's user settings), `/rename` (the app does not follow the new title), `/logout`. They are not offered. Refusing them as well is a judgement call left to the operator.

## Internal Plan Review (opus-plan-reviewer)

Severity high, ten findings, all against the code with file and line. Adopted: local-command output must be visible (E-11); the session-id check needs a bound id passed in, a changed shared test start line and a named end reason (E-7); the real defect behind the compact sequence is that every user line confirms a queued message, not a summary bubble (E-10); the refusal must run before the process is ensured and before the busy check on both paths (E-8); file splits for manager, session and live test (E-6, E-17, E-18); the frame needs a sequence number and the snapshot must replace the list (E-5); Escape must be prevented, the list sits in the layout flow, the phone case is tap (E-12 to E-14); only `conversation_reset` is new among the ignored types and the quiet line reuses the info notice (E-9); the live test guards the user's settings file (E-17). Left to the operator: refusing `/config` and `/logout`.

## Internal Architecture Review (architecture-internal-reviewer)

Build it, option A or C. Adopted: the session-id check is the actual guarantee and is firm (E-7); option C was probed and became the source; `model` left out of the offered subset; names rendered as text with a test (E-15). The hand-kept built-in list the review warned about is gone, because Claude marks built-ins itself. Not adopted: seeding the list from the project's action commands before any chat has answered (a second source for a narrow gap).

## Architecture Review

External, two models: both approve option A (the brief predates the probe of option C; C keeps A's shape and replaces only where the names are read). One suggested cutting the folder memory; kept, because the operator starts second and third tasks in the same folder from a phone, and it is one small bounded module.

## External Plan Review (glm approve, openai revise)

Adopted: visible output of the read-only built-ins (E-11); a start without valid command data must not wipe a list, a valid empty list is authoritative (E-1); the refusal is tested with its specific code while a turn runs and for the server-side start (E-8); the list is bounded by the space above the field (E-12); a live `/usage` assertion without a fixture (E-17); sorted folder key (E-6); the session-id outcome is a test (E-7). Recorded as accepted: a hand-typed `/rename` leaves the app's title stale.

## Code Review Round 1 (spec-reviewer reject then pass, external code review glm approve / openai revise, code-reviewer no high)

- Spec review, first pass: one divergence, the list's height limit followed the screen instead of the pane, so an open phone keyboard could push the message field out of view (E-12, AC-9). Fixed with a size container on the pane and a browser test that emulates the open keyboard and fails with the old rule. Second pass: all ten criteria and all nineteen engineering criteria match.
- External code review: adopted a bounded window for the `initialize` answer, cancelling the request on a failed write, the folder key with the working directory as its own field, the remembered list on a later snapshot, the highlight reset on every text change, `initialize` before the first message in the resume and fork probes. One finding was a false alarm caused by leaving the regenerated frames fixture out of the reviewed diff.
- A probe during the round showed that the CLI replays a message sent during a running turn inside that message's own turn. The scripted stand-in replayed on receipt; it now follows the CLI.
- Code review: one medium finding, the confirmation ledger matched by order only and could not resync after a message the CLI dropped; it now matches the replay against the pending messages and confirms at turn end only for a message sent while idle or a named local command. Five low findings fixed: a second tab on the same task gets the list as a frame, no role switching on the text field (E-12 amended), the list scrolls only itself, terminal-only names are dropped by name, the compact client test is driven by recorded frames.

## Code Review Round 2 (code-reviewer: three low)

Fixed: the folder memory stores the list already filtered, so a sibling task never offers a terminal-only name; a replay that matches no pending message confirms the oldest only when nothing was confirmed in that turn yet, and command names are compared without regard to case. Not adopted: clearing the waiting label from the result line's `queued_turn_count`. A probe showed the count is 0 on an interrupted result while a queued message is still going to run, so it is not a signal that nothing is pending.

## Doubt Review (doubt-reviewer, advisory-must-address: two medium, three low)

- **A queued message stays "waiting" after an interrupt (medium): rebutted by a probe.** The reviewer assumed the CLI drops queued input on an interrupt. Observed with the plain interrupt request the engine writes: the queued message runs next and is replayed in its own turn. The waiting label is therefore right. The test now replays the observed sequence through the session's real interrupt path.
- **The live contract did not run the production order (medium): adopted.** The first-message steps now write `initialize` and the slash message back to back without waiting, and the resume and fork probes each run a real model turn; the resume turn includes a denied tool request. All pass; the session id stays the bound one.
- **Oldest-entry fallback, case-sensitive list order, an interrupt test that never called interrupt (low): fixed.**
- Attacked without a finding: a foreign session id on an ordinary path, bypasses and false refusals of the clear check, leakage from the `initialize` answer, a list box that blocks sending, the size container on the pane.

Accepted and known:
- If a CLI ever does drop a queued message, its waiting label clears only when a later message is confirmed.
- How the CLI replays a message with an attached image is not recorded; the matcher then falls back to the oldest message.
- Typing a name that is itself a complete command and pressing Enter picks it first; a second Enter sends.
- A project command named `new` or `reset` cannot be sent from the chat.

## External Code Review on the final state (two models: one approve-with-notes, one revise)

- **Fixed:** a long command name ran into the kind label on a phone. The name now gets the space first and ends in an ellipsis; the label never shrinks; the full name is the element's title. Browser test at phone size.
- **Accepted, not changed:** between the `initialize` answer and the first start line a name the CLI lists as terminal-only but does not mark as built-in could be offered for a moment. With CLI 2.1.353 every terminal-only name is a built-in, which the filter never offers.
- **Accepted, not changed:** a local command queued behind a running turn keeps its waiting label until the next confirmed message when the CLI's result line does not name the command. The observed CLI names it.
- **Rebutted:** a no-break space after the clearing command bypasses the refusal. The check splits on JavaScript white space, which includes it; the adversarial review tried exactly this input.
- **Accepted, not changed:** a retried send of a refused clearing command shows the refusal again.
