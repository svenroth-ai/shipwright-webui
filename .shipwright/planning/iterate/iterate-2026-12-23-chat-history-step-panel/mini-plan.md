# Mini-plan: chat history and step detail (iterate-2026-12-23-chat-history-step-panel)

Spec: `.shipwright/planning/iterate/2026-12-23-chat-history-step-panel.md` (H-1 to H-5, P-1 to P-4, R-1 to R-4, S-1, S-2).

## Approach
Older messages come from a stateless read route that pages backwards through the session file by byte offset; the client keeps the pages beside the live conversation. The step detail is one component fed from the chat's existing state; the task page hands it to whichever info panel stands beside the chat, and where none does the step opens in place.

## Slices
1. **Splits first** (no behaviour change): take cohesive parts out of `chat-session.ts`, `chat-protocol.ts` and `ChatPane.tsx` where this change would grow them.
2. **Server, older pages:** end-bounded positional read in `core/session-jsonl-io.ts` (same retry budget); `chat-history` maps a window with ids from line byte offsets and reports the offset of the first line used; route `GET /api/chat/:taskId/older` behind the existing guard; the seed remembers where its window began and the snapshot carries `olderBefore`. Types mirrored on the client.
3. **Client, older pages:** a hook that holds the pages per task and window start, the control at the top of the feed (idle, working, failed with retry, gone at the beginning), scroll anchor kept when a page is put above, the old notice removed.
4. **Step detail component:** label, tool, state, input in full, result with copy, cut notes; agent variant with task text, current activity, recent steps and result.
5. **Plumbing:** the chat reports the selected step upward through one callback; the task page passes it to the info panel of the place the chat stands in (Mission, Files & Chat) and switches that panel to its Viewer; without a panel beside the chat the step opens in place. Selection ends on close, on opening a file, on leaving the task.
6. **Strip:** running agents and linked background shells become controls that select their step; server keeps the last 30 step labels per running agent from the lines that carry the agent's parent id.
7. **Stop button** 28 by 28 px.
8. **Tests:** server unit and round-trip tests, client unit tests, browser tests on desktop, phone and tablet; stand-in CLI gets a long earlier conversation fixture and an agent with steps.
9. **Docs:** architecture note (new route, new snapshot field), component inventory.

## Changes after the plan reviews
The spec's section "Amendments after the plan reviews" (A-1 to A-16) is binding and replaces the slices where they differ: the route is a POST with its own task checks; cuts on whole lines with ids from byte offsets; progress guarantee; `olderToken` and the chain rule; older pages as their own section; id-only selection with a portal host; no agent step list on the server (existing transcript route instead).

## Alternative
Loading older pages through the chat's live connection and holding them in the server's per-task memory: one transport instead of two, but the pages would count against the session's memory budget, every reconnect snapshot would carry them, and a read of history would depend on a session object in memory.

## Risks
- Scroll position when a page is put above.
- Two info panel instances with different opening mechanisms.
- A tool call split across a page boundary.
- Long conversations without virtualised rendering.
