# Architecture Brief: chat engine in the server

## The problem

The only way to work with a Claude session inside the Command Center is an embedded terminal. On a phone that is hard to read and hard to type into, has no dictation and shows permission prompts and questions as terminal menus. The operator works from a phone daily and wants a conversation view that reads and types like a chat app. The session must stay the same Claude Code session the terminal would run (same login, same settings, same plugins, same transcript file).

## What already exists here

- An embedded terminal per task (a pty over a WebSocket); the user's launch command is typed into a shell by the browser after a click.
- A rule that the server never starts Claude itself, with two narrow exceptions for tasks owned by assistants (Claude started with an argument list inside the task's pty).
- A read-only observer of Claude's transcript files (polling), a Mission view that renders them, and an Inbox that detects questions from them.
- A launcher that builds launch command strings (session id, title, plugin folders), a proxy mode that routes Claude through a local proxy, a process manager for preview dev servers, an image paste helper.
- An earlier attempt at an in-app chat over the same CLI interface was built and removed in April 2026 (heuristic parsing, a third-party chat state library, CLI upgrade churn, login constraint).

## What would newly, permanently exist

A third exception to the "server never starts Claude" rule: a long-lived headless Claude Code child process per chatting task, started with an argument list and no shell, speaking the CLI's line-delimited JSON streaming interface on stdin and stdout. The server keeps the conversation of live chats in memory, answers the CLI's permission and question requests with what the user chose, and relays everything over a second WebSocket endpoint. Part of that interface (permission and question requests, interrupt, mode and model change) is not a documented contract of the CLI; the project keeps it correct through one module that owns the wire format and a contract test the maintainer runs against the installed CLI after an update. The feature is off unless a setting turns it on; the terminal stays the default.

## Options on the table

- **A:** A headless Claude Code child process per task, driven over the CLI's streaming JSON interface, permission and question requests answered on the same channel.
- **B:** Keep the terminal process as the only engine; render a chat view from the transcript file and type the user's input into the terminal program.
- **C:** A headless child process as in A, but permission requests answered through the CLI's documented HTTP hooks instead of the control channel.
- **D:** Use the vendor's agent SDK library, which wraps the same CLI.
- **E:** Do nothing; improve the terminal's phone ergonomics only.

## Constraints that are not negotiable

- No dependency on the vendor's agent SDK (operator decision).
- The user's own Claude Code login and unmodified binary; no API key requirement.
- Two processes must never write one session at the same time.
- The mode that skips all permission checks is never offered.
