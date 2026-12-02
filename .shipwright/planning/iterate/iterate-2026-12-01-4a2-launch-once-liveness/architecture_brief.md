# Architecture Brief: assistant session start-once and liveness

## The problem

An assistant task (one of Leadwright's assistants claimed it) is started by the WebUI server as a
Claude Code session in a server-side terminal. Today nothing stops two WebUI servers sharing one task
list, or one server after a restart, from starting the same session twice; and when the session's
process dies (idle cleanup after 12 h, server restart, terminal closed) the task stays "started" with
the claim held, every start path refuses it, and nobody is told. The operator also cannot tell a
running session from one stuck on a permission prompt or one that never really started.

## What already exists here

- The shared task list file with a cross-process file lock and a re-read-and-merge on every save.
- An in-process "start in progress" set in the start route.
- A per-terminal "a launch was already typed" latch the browser reads on attach.
- A headless screen mirror per terminal; a transcript-file lookup per session.
- An idle cleanup that closes an unwatched terminal after 12 h.
- An inbox that aggregates notices from several sources; a board card with an assistant pill.

## What would newly, permanently exist

A small record on each assistant task row (who started it, when, which server process, and whether it
was interrupted), written under the existing file lock before the process starts. A liveness read
(GET on the start route's path). A periodic sweep (every 60 s, in-process) that marks sessions whose
server is gone as interrupted. A new inbox notice kind and a board chip. The WebUI keeps these correct;
Leadwright's daemon consumes the interrupted state later.

## Options on the table

- **A:** Record the start on the task row under the shared lock; derive liveness from it; record
  interruptions; resume only on request.
- **B:** A separate lock/lease file per task for start-once; liveness computed only on request, no
  stored interrupted state.
- **C:** Keep start-once in memory; exempt assistant terminals from idle cleanup; defer liveness.
- **D:** Do nothing until Leadwright's daemon moves to the start route.

## Constraints that are not negotiable

- The WebUI never starts an assistant session again by itself after it dies (brief 4b).
- No shell is ever created for an assistant's task.
- Every Leadwright feature appears only when Leadwright's state file is present.
- WebUI writes to Leadwright's own files only through its CLI (the task list is the WebUI's own file).
