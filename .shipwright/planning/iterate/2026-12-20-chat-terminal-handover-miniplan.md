# Mini-Plan: chat-terminal-handover

Spec: `.shipwright/planning/iterate/2026-12-20-chat-terminal-handover.md`. Tests first in every step.

## Steps

1. **Stored field.** `view?: "terminal"` on `ExternalTask` (server store type, client mirror, loader accepts and keeps it, write-on-touch). Mirror and schema tests.
2. **One decision function.** `server/src/chat/task-view.ts`: `taskViewOf(setting, task)`. Replace the four direct reads of the setting (route guard, `checkStart`, re-check before the spawn, `launchFacts`). Meta-test that no other server file compares `taskView` with `"chat"`.
3. **Handover route.** `server/src/external/task-view/routes.ts` plus a small `handover.ts` with the two ordered procedures (E-2, E-3), injected dependencies (store, chat registry, pty manager, settings reader, clock) so both timeouts are testable without real processes. Origin check shared with the chat start.
4. **Ledger after a killed terminal** (E-5): a function on the registry that records the session file's state for a task; called by the handover after the pty is gone and the file is quiet.
5. **Client state.** `useTaskView` follows `task.view`; `setTaskView(view)` in the context calls the route, invalidates the task query, exposes `switching` and `problem`. `TaskCenterPane` mounts chat or terminal from the followed view; "Open in terminal" uses it (E-11).
6. **The row.** `mission/ViewRow.tsx` rendered by `MissionInfoPanel`'s Environment section; confirmation per E-9; refusal texts.
7. **Browser flow** `client/e2e/flows/chat-terminal-handover.spec.ts`.
8. **Docs.** One sentence in regression guard 3 or 19 detail (`regression_guards.md`), architecture note, ADR.

## Alternative considered

A client-only switch kept in the browser's storage per task. Rejected: the server would still pick the chat when the task is launched from the board, a pipeline or a campaign, and another browser tab or the phone would show the other view on the same session.

A per-task view in both directions (also "chat" for a single task while Settings says terminal). Rejected for this unit: the operator's model is one switch in Settings with Terminal meaning "exactly as today"; it would also keep chats alive that the Settings switch promises to end.

## Risks

- A message sent in the moment of the switch restarts the chat: closed by storing the field before ending the chat (E-2) and by the gates reading the field (E-4).
- The pty does not die (stranded in the pty host): bounded wait, 409, the stored value stays on the terminal side.
- The 30-second refusal makes the way back look broken: E-5, with the refusal kept whenever the file is still being written.
- Three mounted info panels firing the switch twice: one in-flight flag in the shared context.
- Files at the line limit: new files only.

## Revision after the plan reviews

The spec's section "Engineering criteria, revised after the four plan reviews" (R-1 to R-14) is binding and overrides the steps above where they differ. In short: step 4 (ledger) is dropped; the route decides about the confirmation and serialises handovers per task; the gates refuse starts while a handover runs; the per-task check goes into the chat route's own middleware; the way to the terminal is not behind the chat origin check.
