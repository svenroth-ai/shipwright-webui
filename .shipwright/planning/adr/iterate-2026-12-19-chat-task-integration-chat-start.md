# Chat start: the launch route decides terminal or chat on the server and sends the start command itself

Run-ID: iterate-2026-12-19-chat-task-integration · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-19-chat-task-integration.md`

## Context

The chat screen (`iterate-2026-12-19-chat-ui`) could only be used by typing; Launch, Resume, launch-failure recovery and the design-gate approval were inert for a chat task. The operator wants one switch, Chat or Terminal, and a task that starts in the chat with the same command a terminal launch runs. The terminal stays the default and must keep working unchanged.

## Decision

1. Settings, Terminal section, gains "Open tasks as" (Terminal or Chat) and "New chats start in" (Ask before edits, Accept edits, Auto, Plan mode). Both are saved on the server and apply on every device. No mode that skips all permission checks is offered, accepted on save, or honoured when read from the settings file.
2. The launch route decides the target on the server (`server/src/external/launch/chat-target.ts`), before its refusal check: chat only when the setting is chat, the task can run as a chat, no terminal is busy, the request passes the operator origin guard, and the action's terminal command can be reproduced as one message. Everything else gets the unchanged terminal answer, now marked `target: "terminal"`.
3. For a chat the route starts the engine and writes the start text itself (`server/src/chat/chat-server-start.ts`): only into a fresh session, under an id derived from the session, so a double click or two tabs send it once. A fork, a resume or a restart sends nothing and starts no process.
4. The client follows the typed answer (`client/src/lib/launchResult.ts`) at every entry point: header, board and list cards, new-task dialog, wizard, campaign and master-run buttons, pipeline continue, scoped iterate box. In chat view the header button reads "Start", Resume and "Copy Resume command" are gone, a failed launch offers "Start again", the design gate offers "Open chat".
5. Creating a terminal in advance for a chat task is refused on the server (409 `chat_target`).
6. A chat refused because Claude does not trust the folder offers "Open in terminal"; the WebUI never writes the trust entry itself.
7. DO-NOT #19 is amended by one line: the launch route may start the chat and send the start text on the server, never through a pty.

## Alternatives rejected

- **Deciding per button in the client.** Eleven entry points, each a chance to start a hidden terminal that blocks the chat for the idle period.
- **Sending the start text from the page once the socket is open.** A reload or a second tab sends it twice; the server cannot tell.
- **Sending every action to the chat.** An action whose template carries flags or text outside the positional argument would run differently than in the terminal; such a task goes to the terminal.
- **Writing the folder trust entry from the WebUI.** It would take a security decision in Claude's place, in a file whose format is not guaranteed.

## Consequences

- The launch route can start a process. That path carries the operator origin guard; the terminal path is unchanged, including that a cross-site request there still gets command strings and moves the task to "awaiting launch" (it starts nothing).
- A second start while a first start is in flight and then fails answers "nothing started" without an error.
- When the engine's launched mark cannot be saved and nothing else was to save, the answer is 200 without a warning.
- A phase task started in the chat gets the session name of the chat engine, not the phase name of the terminal command.
- The chat is not yet shown in the Mission tab, a running chat cannot be handed to the terminal, and after a server restart the page shows no earlier messages. These follow in the next units.

## Review record

External plan review (two models), internal plan and architecture reviews, external code review (both "revise", accepted points fixed), spec review (two rejections, then pass), code review and adversarial review over three fix rounds. Defects found by review after a green suite: a hand-edited default mode reached the bypass mode; a second launch while the task's own chat ran was refused; a cross-site request could start a chat. All fixed with tests; the last round of all three reviewers returned no finding. Visual review approved.
