# Architecture Brief: assistants start real work sessions

## The problem

Autonomous assistants can ask for a piece of work in a project, and the operator (or, for an acting assistant, the
assistant itself) decides it should happen, but nothing can start it: a project session only starts when a person
opens a browser and presses Launch. The requested text is written by a model that may have read hostile content.

## What already exists here

- Ordinary tasks: a launch command string is built server-side and typed into an embedded shell by the browser.
- One server-side start exists: an assistant's own restricted session, from a checked launch specification.
- The assistants' system keeps a state file with the stored request, a hash binding the command, the operator's
  approval and the project folders the operator listed per assistant.
- The daemon authenticates to this server with its own token.

## What would newly, permanently exist

An HTTP route, callable only with the daemon token, that creates a project task card and starts an unrestricted
project session (the operator's normal setup, permission checks on) with a stored one-line command; plus a small
append-only ledger of started requests for once-only starts and daily limits. This server keeps both correct.

## Options on the table

- **A:** The route above starts the process itself with an argument array, no shell, no browser.
- **B:** The route only creates a ready card; a person presses Launch.
- **C:** The daemon starts the session itself, outside this server, and this server only observes it.
- **D:** Do nothing; the operator copies the requested text into a new task by hand.

## Constraints that are not negotiable

- The operator decided: a proposing assistant's work starts after the operator's approval; an acting assistant's
  work starts by itself; a watching assistant creates nothing.
- The assistants' side has published the request contract (route, fields, checks, error names).
- No client/UI change in this iteration.
