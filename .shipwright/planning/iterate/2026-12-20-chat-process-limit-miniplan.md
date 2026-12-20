# Mini-Plan: a limit on chats running at once

1. `server/src/chat/chat-limits.ts`: `DEFAULT_CHAT_MAX_PROCESSES = 8`; `chat-wiring.ts` reads `SHIPWRIGHT_CHAT_MAX_PROCESSES` into `ChatDeps.maxProcesses` (same pattern as `idleLimitMs`).
2. New `server/src/chat/chat-room.ts` (structural types, pure): `pickToMakeRoom(entries, self, limit, isResting)` returns `enough` | `{ end: taskId }` | `{ full: workingCount }`.
3. `chat-manager.ts` `ensureProcess`: before the start is registered, in the same synchronous step, ask `chat-room`; end the picked chat through `endTask(id, "made_room")`; on `full` throw `ChatRefusal("too_many_chats", ...)`. Move code out of the manager to keep it under 300 lines.
4. `chat-reaper.ts` sweep: a live, resting chat whose task is ineligible ends with `endTask(id, "task_taken")`; a missing task ends with `task_closed`. The reaper gets the two questions as injected functions.
5. `chat-types.ts`: end reasons `made_room`, `task_taken`; refusal code `too_many_chats`; `chat-end-text.ts` texts. Client mirror `chatWire.ts` and `chatRefusalText.ts`.
6. Tests first: `chat-room.test.ts`, `chat-manager.limit.test.ts`, reaper test for the sweep, wiring test for the environment value, one browser flow with the limit set to 1 (second task's start ends the first resting chat; first task's page says why and continues).
7. Document the variable beside `SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS`.
