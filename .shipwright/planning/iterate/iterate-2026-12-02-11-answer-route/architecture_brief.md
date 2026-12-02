# Architecture Brief: watcher answer route into a running assistant session

## The problem
A Leadwright assistant in stage "acts" can be put on a task by the operator as its watcher. When the watched Claude Code session asks something (a question menu, or a plain question at its prompt), the watcher should be able to answer it without the operator, but never over the operator's own typing, never into a permission prompt or trust dialog, never twice for the same turn and never more than three times an hour per session, even if the daemon misbehaves. Today nothing lets Leadwright write into a session at all.

## What already exists here
- A server-side terminal per task (pty manager with a headless screen mirror) and the WebUI's own start route for assistant tasks, called by the daemon with its token.
- The Codex task watcher, which already writes a nudge into a session through the pty manager.
- Leadwright's state file (read through one validated reader) carrying who watches which task; Leadwright's CLI is the only writer of it.
- The session's transcript file written by Claude Code, and screen/prompt detection used by the inbox and the liveness read.

## What would newly, permanently exist
One HTTP route the daemon calls with its token; the WebUI's own append-only audit file of sent answers, from which it enforces the two brakes; a per-terminal "last operator input" time; one line per answer in the task's Mission activity; and a published contract file Leadwright vendors. The WebUI server keeps all of it correct; the contract test keeps the file in step with the route.

## Options on the table
- **A:** A WebUI route that checks turn, typing, screen and its own audit synchronously right before one pty write.
- **B:** Leadwright writes into the session itself (its own pty or a terminal attach), with brakes only in Leadwright.
- **C:** Watcher answers become inbox proposals only; the operator always types the answer.
- **D:** Do nothing in this campaign.

## Constraints that are not negotiable
The pty lives in the WebUI server process only. Every brake must hold even when the daemon is wrong. Messages between assistants must never be typed into a session. A WebUI without Leadwright must show nothing new.
