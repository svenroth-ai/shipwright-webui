# Iterate Spec: chat-terminal-handover

- **Run ID:** iterate-2026-12-20-chat-terminal-handover
- **Type:** feature
- **Complexity:** medium (classifier: small with `touches_auth`; raised by the scout: the change touches the guard that keeps a chat and a terminal from running on one Claude session at the same time, adds a stored per-task field and a route that ends processes)
- **Status:** draft
- **Series:** unit 4 of the native-chat feature (1 engine, PR #777; 2 chat screen, PR #778; 3 Settings switch and start, PR #779; 3b slash commands, PR #780; 3c chat in the Mission tab, PR #781; 4 this unit: switching one task between chat and terminal; 4b the earlier conversation in the chat after a server restart; 4c a limit on chats running at once)

## Goal

With Chat selected in Settings, one task can be switched to the terminal and back from the right info panel of the task page. The switch is per task, survives a reload, and never leaves a chat process and a terminal on the same Claude session at the same time. With Terminal selected in Settings nothing changes.

## Background

The operator's decision: Settings offers Chat or Terminal. Terminal is exactly as today. Chat shows the chat in both places and additionally gives access to the terminal, controlled from the info panel on the right. He must never be blocked when the chat fails for a task.

Scout findings (2026-12-20, this worktree):

- The view is global (`taskView` in `settings.json`) and decided once per page mount (`client/src/hooks/useTaskView.ts`). `ExternalTask` has no per-task view. `fallBackToTerminal` is one-way and client-only; a reload returns to the chat.
- The server reads the global setting in four places: the chat route guard (`chat/chat-guard.ts`), `checkStart` (`chat/chat-checks.ts`), the re-check before the spawn (`chat/chat-manager.ts`) and the launch target (`chat/chat-wiring.ts` `launchFacts`, `external/launch/chat-target.ts`). A page that shows the terminal while the server still picks the chat for a launch would disagree with itself.
- Exclusion today: the chat refuses `terminal_session_running` while a pty exists or is stopping (`pty.has`, `stoppingSince`, `preflight`); the terminal refuses `chat_session_running` through the composed create gate (`terminal/pty-gate-compose.ts`); `pty.kill` ends the task's chat first.
- A terminal is a shell pty. Claude runs in it only after the user clicks Launch or Resume and the browser types the command. `liveSession` means "a pty exists".
- The chat refuses `session_maybe_live_elsewhere` when the session file was written less than 30 seconds ago and is not the state recorded when this server's own chat child exited (`OwnExitLedger`, in memory). Right after a terminal session a chat start is therefore refused for up to 30 seconds.
- `POST /api/terminal/:id/close` kills the pty and, through the wrapper, ends the chat. Both header menu labels call it.
- The info panel (`mission/MissionInfoPanel.tsx`) is mounted in up to three places at once (Mission tab, Files and Chat tab, phone Info tab). Its Environment rows are read-only; `AgentsPill.tsx` is the one interactive pill (`.env-pill-btn`).
- "Open in terminal" for an untrusted folder (unit 3) calls the client-only fallback.
- `chat-session.ts` (299 lines) and `chat-manager.ts` (283) are at the 300-line limit.

## Assumptions

1. The override is one optional stored field on the task: `view: "terminal"`. Absent means "follow Settings". There is no stored `"chat"` value: with Terminal in Settings there is no chat for any task, as today.
2. Switching to the terminal does not start Claude there. The terminal opens as a shell; Launch or Resume in the header continue the session, exactly as in terminal mode today (regression guard 5: no `claude --resume` as a side effect).
3. Switching back to the chat does not start Claude either. The next message resumes the session.
4. Switching ends what runs on the side being left: the chat process, or the terminal session with whatever runs in it. The user confirms when something is running.
5. The Mission tab of a task switched to the terminal shows the read-only activity feed, as in terminal mode today. No terminal in the Mission middle.
6. Saving Terminal in Settings keeps ending all chats as today. Stored overrides stay and have no effect until Chat is selected again.

## Acceptance Criteria

1. Given Chat selected in Settings and a task that can run as a chat, when the task page is open, then the Environment section of the info panel shows a row "View" with the current view and a control to switch to the other one, in every place the info panel is shown, phone included.
2. Given a task shown as a chat with no answer running, when the user switches the view to Terminal, then the chat process of that task is ended, the page shows the terminal in the chat's place without a reload, and Launch and Resume in the header work as in terminal mode.
3. Given a task shown as a chat while an answer is running or a permission request is open, when the user switches the view to Terminal, then a confirmation says that the running answer is stopped, and nothing happens until the user confirms.
4. Given a task switched to the terminal, when the page is reloaded or opened in another browser tab, then it opens as a terminal, and its Mission tab shows the read-only activity as in terminal mode.
5. Given a task switched to the terminal with a terminal session running, when the user switches the view to Chat, then a confirmation says that the terminal session is stopped; after confirming, the terminal session is ended, the page shows the chat without a reload, and the next message continues the same Claude session.
6. Given a task switched to the terminal, when anything starts work for it (header, board card, pipeline, campaign), then it starts in the terminal and never in the chat; and a chat connection for that task is refused by the server.
7. Given the chat refused a task because Claude does not trust its folder, when the user chooses "Open in terminal", then the task is switched to the terminal in the same stored way, and the info panel offers the way back.
8. Given the switch cannot be completed (the terminal session does not end, the task is closed, an assistant's task, a Codex task), when the user confirms, then the view stays as it was and a line names the reason.
9. Given Terminal selected in Settings, when a task page is open, then there is no "View" row and nothing else differs from today.

## Engineering criteria

- **E-1 One writer, on the server.** `POST /api/external/tasks/:id/view` with `{ view: "chat" | "terminal" }`, behind the same origin check as the chat start from the launch route. It is the only code that writes the field. Stored through the existing task store with its lock (regression guard 6); additive and write-on-touch (15). The task read returns the field.
- **E-2 Order to the terminal:** store `view: "terminal"` first, then end the chat (`endChatForTask(taskId, "stopped")`) and wait until `isLive(taskId)` is false, bounded (10 s). Storing first closes the window in which a message could restart the chat. On timeout the route answers 409 `chat_still_running`, and the stored value stays `terminal` (the safe side: the terminal gate still refuses while the chat lives).
- **E-3 Order to the chat:** refuse 409 `chat_disabled` unless Settings says chat; refuse for a task that cannot run as a chat (same predicate as `checkStart`: assistant, Codex, done). Kill the pty through the existing `ptyManager.kill`, wait until `get(taskId)` is undefined and `stoppingSince(taskId)` is null and `preflight` passes, bounded (10 s); on timeout 409 `terminal_still_running` and the stored value stays `terminal`. Only then clear the field.
- **E-4 Every reader of the setting reads the task too.** One function `taskViewOf(setting, task): "chat" | "terminal"` on the server (chat iff the setting is chat, the task has no `view: "terminal"`), used by the route guard, `checkStart`, the re-check before the spawn and `launchFacts`. A meta-test fails when `taskView` is compared with `"chat"` outside that function and the Settings route.
- **E-5 The 30-second refusal after a handed-over terminal.** After the route killed the pty and the pty is gone, it records the session file's state in the own-exit ledger, so the next chat start is not refused for a session this server just ended. A write to the file after that moment restores the refusal. If the file is still being written two seconds after the kill (two differing probes 500 ms apart), nothing is recorded and the ordinary refusal applies.
- **E-6 No Claude is started by the route** in either direction, and nothing is typed into the pty (regression guard 5, 19).
- **E-7 Client.** `useTaskView` takes the stored field into its decision and follows a change of it without a reload (the decision is no longer frozen for this one input; the Settings value keeps its "reload to apply" notice). `fallBackToTerminal` stays for the launch-result tie-break, client-only as today. The chat is unmounted when the view turns to terminal and the embedded terminal is mounted, and the reverse; the chat slot container is dropped with the chat.
- **E-8 The control.** A row `View` in `MissionInfoPanel`'s Environment section with the `.env-pill-btn` style, test ids `env-view` and `env-view-switch`. It reads the task-view context, so every mounted panel shows the same state. While a switch is in flight every instance is disabled. Hidden when Settings says terminal, while the view is pending, and for a task that cannot run as a chat. Touch target at least 44 px on a phone.
- **E-9 Confirmation** only when something runs: for chat to terminal when `liveChat` reports a running turn or an open request (the chat status the page already has), else none; for terminal to chat when `liveSession` is true. Uses the existing confirm dialog component of the task header.
- **E-10 Refusal texts** in `chatRefusalText.ts` for the two new codes; shown as a line under the row (`env-view-problem`), cleared by the next attempt.
- **E-11 "Open in terminal"** (`ChatPane`'s two buttons) calls the same switch through `TaskCenterPane`; on failure it falls back to the client-only view so the user is never stuck.
- **E-12 Unchanged:** terminal mode (Settings Terminal), the Settings rows, the chat engine's process handling, the header menu's stop entry. Files stay under 300 lines; new server code goes into new files beside `chat-registry.ts`, not into `chat-manager.ts` or `chat-session.ts`.
- **E-13 Tests.** Server: route cases for both directions incl. every refusal and both timeouts; store-first ordering (a `send` frame arriving between store and chat exit is refused); `taskViewOf` and its meta-test; ledger recording after the kill and its absence while the file is still written; the schema mirror tests. Client: `useTaskView` following the field in both directions; the row in three mounted panels; confirmation rules. Browser flow `chat-terminal-handover.spec.ts` against the stand-in CLI: criteria 1 to 5, 7 and 9, including reload, a second tab, and "next message continues the same session" (the stand-in sees `--resume` with the task's session id).

## Engineering criteria, revised after the four plan reviews (these override E-1 to E-13 where they differ)

- **R-1 E-5 is dropped.** Nothing is recorded in the own-exit ledger after a killed terminal: killing the pty ends the shell, not provably a Claude started in it, and a quiet file does not mean a dead process. The ordinary `session_maybe_live_elsewhere` refusal stays. Its text, when the task was just switched from the terminal, says that the terminal session just ended and the chat can continue in a few seconds; the typed text stays in the field (existing behaviour).
- **R-2 The server decides whether a confirmation is needed.** The route takes `{ view, confirm?: boolean }`. Without `confirm` it answers 409 `view_switch_needs_confirm` with `running: "answer"` when the chat's status is running or a request (permission, question, plan) is open, and `running: "terminal"` when a pty exists that has received input (`lastInputAt(taskId) !== null`); an unused shell needs none. The client shows an inline yes/no in the row (pattern of `settings/TaskViewSettingRows.tsx`, no modal) and sends again with `confirm: true`. E-9's client-side rule is void.
- **R-3 One handover at a time per task, on the server.** An in-memory set of task ids in `handover.ts`, held from the first write until the route answers. A second request for the same task answers 409 `view_switching`. While a task is in the set, the composed pty create gate and spawn wrapper refuse `view_switching` (mapped to 409 like `chat_session_running`), and a chat start is refused with the same code. This also keeps a second tab or a prewarm from creating a shell while the way to the chat is running.
- **R-4 Order to the terminal:** exists and can-run-as-chat checks -> confirmation check (R-2) -> `patch` the field in memory -> `await persist`; on a lock failure undo the patch and answer 409 with the view unchanged -> `endChatForTask(taskId, "view_switched")` -> wait for `isLive` false, bounded 10 s -> answer 200 with the task. On timeout 409 `chat_still_running`: the stored value stays `terminal` and the answer carries the task so the client shows the stored state. A repeated request to the terminal re-runs the end even when the field already says terminal.
- **R-5 Order to the chat:** checks (Settings says chat, else 409 `chat_disabled`; task exists; can run as chat) -> confirmation check -> enter the set -> `ptyManager.kill` when a pty exists -> wait until no pty, not stopping, `preflight` passes, bounded 10 s -> clear the field (patch, persist, undo on lock failure) -> leave the set -> 200 with the task. On timeout 409 `terminal_still_running`, field unchanged.
- **R-6 Both directions apply the task checks** (exists: 404; closed, assistant, Codex: 409 with the existing codes). The way to the terminal sits behind the ordinary operator route guard only (same posture as `POST /api/terminal/:id/close`); only the way to the chat adds the chat origin check. A broken chat must never block the way out.
- **R-7 Readers (replaces E-4).** `server/src/chat/task-view.ts` exports `settingAllowsChat(setting)` and `taskViewOf(setting, task)`. The global route guard keeps its setting-only check through `settingAllowsChat`. The per-task check is added in the chat route's own middleware and upgrade factory (new refusal code `task_view_terminal`, 409 before the upgrade), in `checkStart` after the fresh task read, in the re-check before the spawn, and in `launchFacts` (the name `chatSelected` stays, its value becomes the effective one). The meta-test covers non-test server files and exempts `task-view.ts` and `routes/settings.ts`. A prewarm test for a task switched to the terminal is added.
- **R-8 New codes and reason:** refusal codes `task_view_terminal`, `view_switching`, `view_switch_needs_confirm`, `chat_still_running`; chat end reason `view_switched`. All added to both mirrors and to `chatRefusalText.ts`. On `task_view_terminal` or an end with `view_switched`, the chat pane refreshes the task query so a stale tab follows the stored view.
- **R-9 Store.** `view` is added to the validator's returned object through a reader in a new file (`sdk-sessions-validate.ts` is at 298 lines); no schema bump. A drift test for the field between the server task type and the client type is new. `client/src/lib/externalApi.ts` is 2 lines under its ceiling: the field takes one line there, the client call for the new route lives in a new file.
- **R-10 Client state (replaces E-7).** `taskUsesChat` in `client/src/lib/taskViewMode.ts` takes `view` into account; `useTaskView` keeps the setting frozen at mount, follows `task.view` live, and holds `fallBackToTerminal` as a separate flag (`view = fellBack ? "terminal" : decision`), cleared after a successful switch to the chat. `settingChanged` compares the shown views, not the settings. New fields on `TaskViewValue` are optional. After the route answers (200 or a 409 that carries the task) the returned task is written with `setQueryData`. A test covers the pending auto-launch effect when the view turns to terminal: it must not dispatch stored commands by itself.
- **R-11 The row** is visible when the setting frozen at mount is chat and the task can run as a chat. The pane is swapped only after the route answered 200. `ViewRow` imports nothing from `components/chat/`. `MissionInfoPanel`'s header comment is updated.
- **R-12 "Open in terminal"** (`onOpenInTerminal` only; `onUnsupported` stays client-only) calls the route; on failure the client-only fallback engages and the row shows the problem line. `leaveChat`'s "from Mission, show the workspace" stays.
- **R-13 Another open tab is not updated by itself** (the task query is not polled). Criterion 4 means reload or opening; a stale tab follows on its next chat refusal (R-8) or reload.
- **R-14 Tests added to E-13:** opposing switches for one task (second gets `view_switching`); a pty create and a chat start during a handover are refused; persist failure leaves the view unchanged in both directions; the confirmation matrix of R-2; criterion 6 as a server integration test (field stored, launch route picks the terminal, chat connection refused) ; the refusal texts.

- **R-15 (amends R-2 after the spec review).** `running: "terminal"` is answered whenever a pty exists for the task; the "unused shell needs none" exception is dropped and `lastInputAt` is no longer read by the route. Reason, shown at the code by the spec review: `lastInputAt` is set by the terminal's own automatic replies (so a fresh shell asked anyway) and is NOT set by the Launch / Resume frame (so a running Claude that was never typed into was stopped without a question). A pty that exists is always stopped by the way to the chat, so the question is always true. The confirmation text says that the terminal session of this task is stopped.

- **R-16 (after code review round 2 and the doubt review; overrides R-4's timeout rule, R-12 and the client-only fallback).** Root cause of the repeated "a shell comes back behind a chat view" findings: the server allowed creating a shell for a task that is shown as a chat, and only asked browsers not to reconnect.
  - **(a) One server rule.** The composed pty create gate refuses to CREATE a shell for a task that is shown as a chat. "Shown as a chat" is one server function that mirrors the client's `taskUsesChat` in full (setting chat, no stored `view: "terminal"`, and the task can run as a chat: not Codex, not an assistant's task, not the other exclusions the client applies). Attaching to a pty that already exists is never refused by this rule. A Codex task and any task that is not shown as a chat keep their shells under setting chat (tests).
  - **(b) No client-only terminal.** `fallBackToTerminal` / `fellBackFor` are removed. "Open in terminal" and `onUnsupported` both call the route; when the route fails the chat pane stays and the row or pane shows the problem line. The operator's way out when everything fails is Settings = Terminal.
  - **(c) A refused attach does not loop.** When the create gate refuses for a chat reason (shown as chat, handover running, chat live), the terminal socket is answered with the dedicated close (4001 family) instead of the replay-only branch's clean close. The client then re-reads the task (and, for a tab whose setting was frozen as terminal, the setting for this task): if the task is now shown as a chat it shows the chat; if it is still shown as a terminal it retries on the ordinary backoff schedule, never immediately. The terminal pane is keyed on the stored view so a later return to the terminal mounts a fresh socket. Replay, snapshot and the done / launch-failed replay-only paths are unchanged.
  - **(d) Timeout on the way to the terminal.** When the chat does not end within the bound, the stored field is put back (persist) and the route answers 409 `chat_still_running`; the pane is not swapped. Only when putting it back fails does the answer carry the stored task. A repeated request re-runs the end.
  - **(e) Registry hygiene.** Terminal sockets are untracked on close and error; empty keys are dropped.
  - **(f) The shell's children.** A test with a real pty proves that killing the task's pty ends a process started inside the shell (a long-running child whose pid is recorded), on the platform the suite runs on (Windows locally, Linux in CI). If it does not hold on a platform, the view-switch kill uses a tree or process-group kill there. In CI a missing pty binary fails the test, it does not skip.
  - **Accepted in writing:** `confirm` is not bound to a token of the state that was asked about. Under R-15 the question on the way to the chat is "the terminal session of this task is stopped", which stays true whatever runs in it; on the way to the terminal a turn that starts after an unasked request is caught by the synchronous re-check. A persist that fails while another writer flushed the patched row leaves the new value on disk: both directions land on the safe side (terminal stored, or the pty already killed), so the route's `view_not_saved` is then pessimistic, not wrong in a harmful way. Two server processes sharing one store are out of scope (predates this change).

## Code Review Rounds and Doubt Review

Round 1 (code-reviewer, two external models): no high finding; a missing route guard, stale reads across awaits, unkeyed confirmation state, focus, the pending auto-launch and test weaknesses: all fixed in `b162f5740`. Round 2 (code-reviewer) and the doubt review at `b162f5740`: the socket-close approach left ways for a shell to come back behind a chat view, a 409 swapped the pane, and a refused attach could loop: answered structurally by R-16. The doubt review found no interleaving with a chat child and a terminal pty live on one task inside one server process.

## Spec Review Round 1 (spec-reviewer, reject)

One contradiction inside the spec (R-2's signal delivers neither of its two promises): resolved by R-15, decided by the session under the operator's standing autonomy and reported to him as a judgement call. Four tests asserted less than their name: fixed in the same round. All other criteria and R-1, R-3 to R-14 confirmed present with a proving test.

## Internal Plan Review (opus-plan-reviewer, approve with changes)

Two high, six medium, five low, all with file and line. High: E-5 removes the last guard exactly when a Claude ran in the terminal (R-1); the confirmation signal does not exist on the client (R-2). Medium: a shell can be created during the way to the chat (R-3); the route guard cannot see the task (R-7); the refusal text for a switched task (R-8); the chat origin check must not guard the way out (R-6); write order, validator and file ceilings (R-4, R-9); what breaks when the client follows the field (R-10). All adopted.

## Internal Architecture Review (architecture-internal-reviewer, build smaller)

Option A without the ledger shortcut. B breaks server-side launches, C ends every chat to unblock one task, D adds state nobody needs. Adopted (R-1).

## Architecture Review

Both external models approve option A. One suggests dropping the two-probe rule: done with R-1.

## External Plan Review (glm approve with notes, openai revise)

Adopted: server-side serialisation of handovers and blocking starts while one runs (R-3); E-5 dropped (R-1); defined behaviour for a committed switch with the end pending (R-4) and reconciling the client with the stored view on every outcome (R-10); confirmation as a server precondition (R-2); an integration test for criterion 6 (R-14); checks in both directions (R-6).

## Out of scope

The earlier conversation after a server restart (unit 4b). A limit on chats running at once (unit 4c). A terminal in the Mission middle. Starting Claude automatically after a switch. Codex.

## Confidence Calibration
- **Boundaries touched:** {filled before F0}
- **Empirical probes run:** {filled before F0}
- **Test Completeness Ledger:** {filled before F0}
- **Confidence-pattern check:** {filled before F0}
