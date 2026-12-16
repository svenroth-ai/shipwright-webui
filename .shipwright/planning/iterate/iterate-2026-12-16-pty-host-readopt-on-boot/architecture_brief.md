# Architecture Brief: picking terminal sessions up again after a server restart

## The problem
Iteration 1 added a small host process that owns the terminals, so a running Claude session can outlive the server.
Nothing picks those sessions up again: after a restart the task shows no terminal, and Resume would start a second
Claude next to the one still running in the host.

## What already exists here
The host, its local authenticated protocol, an in-process fallback, PtyManager with a headless mirror plus snapshot
and a redraw nudge after every attach, and the rule that the server never starts or resumes Claude itself.

## What would newly, permanently exist
A session key (the task id) stored by the host, an `attach` frame that hands a detached session to a new server,
a boot step that lists and adopts detached sessions, a host-side refusal to start a second session for a task that
has a live one, and pruning of old host copies.

## Options on the table
- **A:** Re-adopt by key over the existing link (what is built).
- **B:** Do not adopt; end kept sessions at the next server start (keeps today's behaviour, no benefit).
- **C:** Let the host re-spawn Claude itself after a restart (forbidden: the server never starts or resumes Claude).
- **D:** Keep the default of ending sessions with the server and ship no adoption.

## Constraints that are not negotiable
No second Claude may ever run next to a live one for the same session (DO-NOT #5). The server never starts or
resumes Claude on its own. The host stays opt-in and the in-process fallback must keep working.
