# Architecture Brief: starting a task in the chat

## The problem

The app can show a task as a chat instead of an embedded terminal (a server-side chat engine with one headless Claude Code process per task, and a chat screen). The choice is a server setting that has no control in the Settings page yet. More important: nothing can start a task in the chat. A task is started today by about nine different buttons (task page header, board and list cards, new-task dialog, wizard, campaign and master-run buttons, pipeline continue, a scoped iterate box). Each posts to one launch route, which builds a shell command (`claude --session-id ... "<slash command and brief>"`) and marks the task as awaiting launch; the browser then types that command into the embedded terminal. For a chat task there is no terminal, so the command goes nowhere and the task stays "awaiting launch". The start text (slash command plus brief) exists only shell-quoted inside the command string. A chat message can only be sent by the chat screen's own WebSocket.

## What already exists here

- One launch route with six server-side branches (action, phase task, campaign, campaign step, master run, plain) that all end in the same command builder; a "dry run" mode that builds without side effects; a refusal when a chat is already live for the task.
- The chat engine: starts its process on the first message, refuses for known reasons (folder not trusted, terminal running, CLI missing), drops a message whose client-made id it has already accepted, marks the task launched.
- A rule that a chat and a terminal never run for the same task, enforced on both sides.
- A rule that the server starts Claude only from the chat engine's folder (and two older narrow exceptions); everything else only builds command strings.
- A client rule that only one file may import the chat screen.

## What would newly, permanently exist

- The launch route decides a target per task (chat or terminal) from the setting and the task, and for target chat asks the chat engine to start and to send the start text as the first message. The response tells the browser which target was used.
- Each launch branch returns the start text unquoted next to the command.
- A server-side entry into the chat engine that sends a first message without a browser socket.
- A switch in the Settings page; a "Start" button in the task header for chat tasks; no Resume button for chat tasks.

## Options on the table

- **A:** The launch route becomes target-aware and starts the chat itself (the plan).
- **B:** A separate chat-start route; every client entry point chooses between the two routes.
- **C:** The launch route only returns the start text; the browser sends it over the chat socket once the chat screen is mounted (a hand-over through the page, like today's command hand-over to the terminal).
- **D:** No start buttons for chat tasks: the user pastes or types the slash command into the chat.
- **E:** Do nothing until the chat and terminal hand-over exists.

## Constraints that are not negotiable

- With the setting on terminal, command strings and behaviour stay byte-identical.
- No Agent SDK. The process is spawned only inside the chat engine's folder.
- A chat and a terminal never run for the same task.
- The start text for a chat must be the same text a terminal launch would pass to Claude, built by the same code.
- A start that is refused must leave the task as it was.
