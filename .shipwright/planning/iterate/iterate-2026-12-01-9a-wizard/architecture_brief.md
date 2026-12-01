# Architecture Brief: create assistants from the Command Center through Leadwright's CLI

## The problem
The operator cannot create a Leadwright assistant from the Command Center: the old lead wizard writes files that Leadwright no longer reads, and its Finish is frozen. With Leadwright installed but no assistant yet, every Leadwright surface stays hidden, so the first assistant cannot be created from the UI at all.

## What already exists here
- A server-side Leadwright CLI client that checks the contract version, maps exit codes to HTTP, and passes the operator secret on stdin.
- An operator-route guard (same-origin + trusted Origin, audit log) already used by the assistant-start route.
- A validated reader for Leadwright's state file; presence of that file gates every Leadwright surface.
- A shared wizard shell (step dots, flight-plan rail) and the frozen legacy wizard with its verdict/commit routes.

## What would newly, permanently exist
Five browser-facing routes under `/api/org/assistants/*` (availability, wake options, skill check, intent check task create/read, create), all thin pass-throughs to Leadwright's CLI with projected replies; a five-step client wizard; and one presence exception: when the state file is absent but the CLI answers its contract, creating the first assistant is offered. The legacy wizard, its routes and its pre-flight transport are removed. The vendored Leadwright contract keeps it correct (drift test).

## Options on the table
- **A:** New CLI-backed routes and a new five-step wizard; delete the legacy wizard.
- **B:** Keep the legacy wizard's questions and swap only its Finish for the CLI create.
- **C:** No wizard; tell the operator to run `leadwright state create` in a terminal.
- **D:** Do nothing until Leadwright ships its own UI.

## Constraints that are not negotiable
Every Command Center write to Leadwright goes through Leadwright's CLI; the operator secret travels only on stdin from the server; Leadwright files are never edited directly; a damaged state file must never read as absent.
