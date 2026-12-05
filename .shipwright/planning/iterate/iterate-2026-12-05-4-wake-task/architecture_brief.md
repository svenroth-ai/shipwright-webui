# Architecture Brief: wake tasks in the Command Center

## The problem
A background service (Leadwright's daemon) must be able to make an internal "wake" task for an assistant, start it as an interactive Claude Code session the operator can join, see whether it is alive, and close it, without the operator having to create a project or a card first. Today the task API assumes a human creates tasks from the browser, the start route only understands the previous generation of launch permissions, and nothing hides internal tasks from the board.

## What already exists here
- `POST /api/external/tasks` (create, no credential), `/close`, and a start route plus liveness route for assistant tasks that already authenticate Leadwright's daemon by a secret header (verified by a constant-time token check).
- A launch-spec check that decides what a session may do from the answer Leadwright's command line gives.
- A task list stored in one JSON file that Leadwright also reads directly.
- An assistant page with a "Doing now" sheet.

## What would newly, permanently exist
A task kind "wake" with its own create gate (daemon secret required), an idempotency key stored on every task row, a close route only the daemon may call, a "last activity" time in the liveness answer, a client-side rule that hides wake tasks and a stuck/running line on the assistant page, a pruning rule for finished wake tasks, and a recorded minimum Leadwright revision. The WebUI team keeps these correct against Leadwright's published command contract (a vendored copy plus a drift test).

## Options on the table
- **A:** Extend the existing task API in place: a new kind, an idempotency key on any create, a daemon-only close route, hide wake tasks on the client.
- **B:** A separate wake-task store and routes of its own, not in the task list.
- **C:** Hide wake tasks on the server (filter in the list route) instead of the client.
- **D:** Do nothing; Leadwright keeps launching wakes without the WebUI.

## Constraints that are not negotiable
Leadwright reads the task list file directly, so a wake row must be an ordinary task row. The start route must refuse any launch grant outside what Leadwright publishes. Tests never start the daemon or write to real user folders.
