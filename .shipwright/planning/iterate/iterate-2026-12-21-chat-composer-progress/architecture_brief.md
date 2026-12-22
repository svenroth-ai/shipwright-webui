# Architecture Brief: the setting drives Remote Control in running chats, and the chat shows live progress

## The problem

A local web app runs Claude Code headless per task and shows the conversation as a chat. After one day of use the operator reports: (1) a setting "Remote Control for every chat" does not reach chats that already run, and the per-chat control is a pill with a link instead of a switch; (2) while the CLI compacts the conversation, or runs commands, the chat shows only a fixed "working" text, so he stopped and resent messages five times.

## What already exists here

- A per-task Remote Control state machine on the server (wish, request id, state, address), one HTTP route to read and set it, a polled row in an info panel. The setting is read when a process starts and frozen for that process.
- A parser for the CLI's line format, a reducer producing chat items and a small meta object sent to every attached browser over a WebSocket. Tool calls are items with a running or done state. A line `system/status` is ignored except for the permission mode.
- A strip above the message field that lists running agents and background shells.
- A browser speech input in the message box.

## What would newly, permanently exist

- One operation on the state machine: "the setting was saved" clears every chat's own choice and applies the value to running processes. The settings route calls it.
- The route no longer returns the session address; it returns on, pending and own.
- One meta field for "compacting" and, if missing, one for the turn's start time.
- A client-side derivation of "the step running right now" from existing items, shown in one replaced line with elapsed time.
- A panel beside the chat that shows one step's full command and result.
- The speech input is removed.

## Options on the table

- **A:** As described (the plan).
- **B:** The setting stays a default for new processes only; running chats get a one-time button "apply to all running chats".
- **C:** Live step pushed by the server as its own field instead of derived on the client.
- **D:** No status line; the items of a running turn are simply shown expanded while it runs.

## What we are unsure about

- Whether a saved setting should really overwrite a chat's own earlier choice.
- Whether the CLI announces a running compaction at all (unmeasured).
- Whether the step panel belongs in this unit.
