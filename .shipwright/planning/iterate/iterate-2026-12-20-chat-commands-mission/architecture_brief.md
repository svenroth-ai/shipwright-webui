# Architecture Brief: slash command suggestions in the task chat

## The problem

A task can be worked as a chat with a headless Claude Code process behind it. Commands typed as a message run (proven for plugin and project commands). The operator uses the chat from a phone and wants a suggestion list when typing a slash, covering built-in commands and the commands of skills and plugins. Live probes showed that some built-in commands work in this mode, some do nothing useful, one changes the user's global settings, and the clear command switches to a new session id, which would cut the task off from its history (a task is bound to one session id).

## What already exists here

- A chat engine that parses the CLI's output lines, keeps a conversation model per task and sends frames to the browser; mirrored wire types with a text-equality guard.
- The CLI's start line, printed after the first message of every turn, already lists all command names, the skill names and the terminal-only names; the parser drops them today.
- A message field with careful Enter handling (send on desktop, new line on touch, input method composition) and two small dropdowns for model and permission mode.
- A rule that a refused message keeps its text in the field.

## What would newly, permanently exist

- The parser keeps three name lists from the start line; a pure filter module holds the names of the known built-in commands and the subset proven to work in a chat.
- A new frame carrying the offered command names; an in-memory memory of the last list per project folder.
- A refusal of the session-clearing command.
- A list box above the message field with its own keyboard rules.

## Options on the table

- **A:** Take the list from the CLI's start line, filter it on the server, remember it per folder in memory (the plan).
- **B:** Scan command, skill and plugin folders on the server; no dependency on the start line, available before the first message.
- **C:** Ask the CLI for its commands with a control request before the first message (not probed whether such a request exists in this CLI).
- **D:** A fixed, hand-kept list of the Shipwright commands only.
- **E:** No list; document which commands work.

## Constraints that are not negotiable

- No Agent SDK. The app never writes into Claude's session files and never edits Claude's configuration.
- A task stays bound to its session id.
- Terminal view is unchanged.
- The focus stays in the message field while the list is open (phone keyboard).
- A missing or changed list in a later CLI must degrade to "no suggestions", never to a broken chat.
