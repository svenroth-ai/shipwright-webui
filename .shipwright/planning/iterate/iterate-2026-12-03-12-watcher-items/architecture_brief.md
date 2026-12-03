# Architecture Brief: a watcher's proposed answers in the Command Center Inbox, and a "Watched by" control (WU 12)

## The problem

An assistant can now watch a session and propose an answer to the question that session is asking. Leadwright keeps
the proposal as an open Inbox item. The operator cannot see it in the Command Center, cannot tell whether the question
is still open or was already answered in the terminal (Leadwright never closes the item in that case), cannot choose
which assistant watches a session, and cannot tell a proposal that will be sent from one that never can be: only a
watcher in its most active stage may answer a session, and the answer route refuses the others. Separately, the
route that writes an approved answer into a session has known gaps (a trailing backslash, a chunked write that fails
unnoticed, a weak "input box is empty" check).

## What already exists here

- An Inbox list of open assistant items with Approve, Decline, Discuss, over Leadwright's own commands.
- A state-file reader that validates only the slice this repo consumes, and a CLI client that keeps the operator
  secret on stdin.
- An answer route that types an approved answer into a session after checks, refusing a watcher that does not act.
- A transcript reader that finds a session's last turn.

## What would newly, permanently exist

A server projection that adds the watcher's stage, the proposed answer and a question-still-open check to the item view;
a GET and POST route for one task's watcher; a small control on the task page; wording on the item that states what
Approve does for each stage; fixes to the answer route.

## Options on the table

- **A:** read the question state from the watched session's transcript on the server, show what Approve does in words, and
  keep the answer route as it is.
- **B:** change the answer route so a proposing watcher's approved answer is sent anyway (the operator's approval acts as
  the authority).
- **C:** ask Leadwright to close a watcher item when the session moves on, and show only what it reports.
- **D:** show the proposals as plain text with no question check and no stage wording.

## Constraints that are not negotiable

- The WebUI never types anything into a session from the Inbox; Approve only tells Leadwright.
- Leadwright features appear only when its state file exists; a broken file is not the same as an absent one.
- Every write into Leadwright goes through its CLI with the operator secret held on the server; the secret never reaches
  a browser or a terminal environment.
- The answer route's refusal for a watcher that does not act was decided to stay (no route or contract change).
