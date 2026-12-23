# Mini-plan: a chat with Remote Control comes back after a restart also when its process had ended by itself

Spec: `.shipwright/planning/iterate/2026-12-23-chat-remote-reconnect-restart.md`.

## Approach
Keep the record entry of a chat whose process ended by itself while Remote Control is wanted, as a resting entry without a pid;
let the existing reconnect at start pick it up through the unchanged `startForRemote`. Add a count of self-ends in a row as the
bound, a short list of removals with their reason in the record file, and keep one generation of the server log.

## Slices
1. `chat-live-record.ts`: `LiveChat.exits`, `LiveState.removals` (cap 20, closed reasons), tolerant `normalize`, `remove(taskId, reason)`, `takeRemovals()`.
2. `chat-lifecycle.ts`: `ended` keeps a resting entry for `process_ended` with the wish on; `forget(taskId, reason)`; resting set;
   `wishesChanged` removes a resting entry whose wish is off; `userActed(taskId)`; `started` resets or carries `exits` by cause.
   The file is at 182 lines: split the record-facing part out if it would pass 300.
3. `chat-manager.ts` (296 lines, at the ceiling): only the two call sites change (`forget` gets the reason; a sent message calls
   `userActed`). Any growth goes into an existing helper module, not into this file.
4. `chat-restart-reconnect.ts` (200 lines): leave out `exits >= 3` with `ended_repeatedly`; log and clear the removals; pass reasons to `dropCandidate`.
5. `scripts/deploy-swap.mjs`, `scripts/start-server-production.sh`: move `server-manual.log` to `server-manual.prev.log` before opening the new one; non-fatal.
6. Tests: vitest for 1 to 4 (new file `chat-reconnect-self-exit.test.ts`, existing reconnect test deps), a node test for 5, one
   browser test in `client/e2e/flows/chat-restart-reconnect.spec.ts` (the stand-in CLI exits by itself on a word; then restart).

## Alternative considered
Restart the process at once when it ends by itself (no server restart needed).

## Risks
- A crash loop across server starts: bounded by `exits >= 3`.
- A resting entry that outlives the user's intent: every deliberate end and a switched-off Remote Control remove it.
- `chat-manager.ts` at the size ceiling: no net growth there.

## After the plan reviews
The binding amendments P-1 to P-11 in the iterate spec replace the slices where they differ: no removal list (one log line per removed entry), three log generations in `deploy-swap.mjs` only, the count resets on any user message or Connect now, an in-memory set of tasks that ran in this server life, an in-memory resting set whose wish is only patched, running chats first with a capped resting pass, `endAll` forgets resting chats.
