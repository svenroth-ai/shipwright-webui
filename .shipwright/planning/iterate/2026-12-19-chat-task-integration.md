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
- **MODIFY:** FR-01.86 Chat with Claude inside a task: 9 new acceptance criteria (switch, start in the chat).
- **ADD / REMOVE:** none

## Out of Scope

- Chat in the Mission tab (unit 3b).
- Hand-over to the terminal and back, history after a server restart, a "trust this folder" path from the refusal pane, session budget (unit 4).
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
- **Empirical probes run:** filled in after the build.
- **Test Completeness Ledger:** filled in after the build.
- **Confidence-pattern check:** filled in after the build.

## Verification (medium+)

- Unit: start text per launch intent equals the positional argument of the built command (round trip: unquote the posix command's last argument and compare); launch route with target chat (start, refusal, nothing to send, dry run, twice); settings card; header buttons per view; failure notice; design-gate card; menu model.
- Browser (isolated stack, stand-in CLI): AC-1, AC-2, AC-3 (board card and new-task dialog), AC-4, AC-5, AC-6 (untrusted folder), AC-7, AC-9; spec 35 and the unit 2 chat specs stay green.
- Live contract test (manual, not CI): a plugin-namespaced slash command with arguments and a description in one message is executed as a command. Run once in this unit and recorded.
