# Architecture Brief: start a Leadwright assistant's task as a Claude Code session from the server

## The problem

Leadwright's assistants claim tasks in the Command Center's task list and must run
them as normal interactive Claude Code sessions inside Leadwright's guard (a settings
file with hooks, a fixed tool list, an assistant identity in the environment). Today
the only way a task gets a session is the browser typing a plain `claude ...` command
into a shell terminal, with no guard, no assistant identity and no check of who
claimed the task; Leadwright's daemon cannot start a task at all without a browser
open. When it goes wrong the assistant runs unguarded, or not at all.

## What already exists here

- The ordinary launch: the server builds a command string, the browser types it into
  the task's embedded terminal (a shell pty, shell-only whitelist).
- A pty manager whose spawn is idempotent ensure-or-create, called by the terminal
  WebSocket attach, a prewarm route and a paste-image route.
- A Leadwright CLI client (contract-pinned, exit codes mapped) and an operator-route
  guard for browser calls (same-origin marker plus trusted Origin), both unused by any
  route so far.
- Leadwright's `task-launch-spec` command answering, for a claimed task, the working
  folder, settings file, tool lists, environment and first prompt line; and a daemon
  token for Leadwright-to-WebUI calls.

## What would newly, permanently exist

A server route that starts an assistant's task: it asks Leadwright for the launch,
checks the answer, and runs Claude Code itself (argv, no shell) in the task's pty.
Alongside it, the rule that a task belonging to an assistant never gets a shell pty
and is never launched the ordinary way. It writes no new files except a bounded
audit; the WebUI team keeps the route, the answer check and the ownership rule
correct, Leadwright keeps the launch answer correct.

## Options on the table

- **A:** Server route; Claude Code runs as the pty's program with an argv array.
- **B:** Server route; a shell pty is created and the server types the command into it once the shell is quiet.
- **C:** Keep the browser-typed launch, extended with Leadwright's values, and let the daemon ask the operator to click.
- **D:** Leadwright's daemon starts the session itself in its own terminal, outside the Command Center.
- **E:** Do nothing.

## Constraints that are not negotiable

- Assistant sessions must be visible and answerable in the Command Center's task terminal (brief AS-1).
- Leadwright's `task-launch-spec` is the only source of the launch values; the request body is not trusted.
- The operator secret and the daemon token never reach a terminal environment or a browser response.
- Windows is the primary platform (node-pty / ConPTY).
