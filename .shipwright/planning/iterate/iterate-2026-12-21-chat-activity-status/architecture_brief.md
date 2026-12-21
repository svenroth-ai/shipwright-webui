# Architecture Brief: Remote Control and running-work display for the task chat

## The problem

A local web app runs Claude Code headless for a task (one child process per task, JSON lines over stdin and stdout) and shows the conversation as a chat. Two gaps against the terminal block the operator's daily use. First, his sessions must be reachable from the Claude mobile app (Remote Control); in a terminal he types a slash command for that, the chat has no way. Second, the chat does not show that an agent or a background shell is running or what an agent returned, and status lines of the CLI that the chat does not use appear as warning boxes.

## What already exists here

- One file that knows the CLI's wire format; a reducer that turns its events into chat items; a session object that sends items and a small meta object to every attached browser over a WebSocket.
- Control requests to the CLI for interrupt, model and permission mode, tracked by request id.
- A live test that proves the undocumented control subset against the installed CLI, run locally, not in CI.
- A chat process is ended after 12 hours without an attached page and without a line from the CLI; at most 8 run at once.
- An info panel beside the chat with a row that switches the task between chat and terminal. It must not import chat components and is also shown where no chat socket is open.
- Measured: the headless process accepts a control request with subtype remote_control and answers with a session address on claude.ai; messages typed in the mobile app arrive as ordinary user lines, announced by a lifecycle line that carries the same id. The subtype is not documented.

## What would newly, permanently exist

- Parsing of about ten more status line kinds, normalised into three events (task, background list, activity text) and two for Remote Control.
- Optional fields on chat items and on the meta object (task details on a tool call, a list of background tasks, an activity text, the Remote Control state with an address).
- A small state machine for Remote Control per task (wish, request id, state, address) and one HTTP route to read and set it.
- One boolean setting: Remote Control for every chat, off by default.
- A row in the info panel, a strip above the message field that lists running agents and shells, and a label on messages that came from another device.

## Options on the table

- **A:** As described: control request over the existing stdin channel, state on the server, a polled HTTP read for the info panel (the plan).
- **B:** Switch and state over the chat WebSocket only, the info panel reads a shared client context fed by the chat.
- **C:** No Remote Control in the chat; the operator switches the task to the terminal when he wants to take it along.
- **D:** Only the setting, no per-task switch.

## What worries the author

- The control message is undocumented and may change with a CLI update; the mitigation is a live test and a visible failure state.
- The address the CLI returns is shown as a link; the plan accepts only an https address on claude.ai, checked on both sides.
- Remote Control lets anyone signed in to the operator's Claude account drive the session; it is off by default and explicit per task or by setting.
- A message from the phone must not be mistaken for the echo of a queued local message.
- Two files of the chat engine are at the size limit, so the new logic has to live beside them.
