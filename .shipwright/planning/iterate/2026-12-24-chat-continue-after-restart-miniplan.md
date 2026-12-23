# Mini-plan: continue after a restart, no newer-version notice

- **Run:** iterate-2026-12-24-chat-continue-after-restart
- **Spec:** .shipwright/planning/iterate/2026-12-24-chat-continue-after-restart.md

## 1. Approach
Record "a turn is running" per chat in the existing live record. At the start, treat a chat with that mark as a reconnect candidate regardless of its Remote Control choice, run it through the existing gates and start path, then write one fixed continue message through the session's message path. Show that message as a muted line, live and on rebuild.  Remove the newer-version notice.

## 2. Work breakdown
1. Live record: optional field `turn` on `LiveChat`; parse old files without it; the lifecycle sets it at turn start and clears it at turn end, user stop and own exit; server shutdown leaves it. Tests per path.
2. Reconnect: candidates = today's set plus chats with `turn` and Remote Control off; after a successful start with cause "restart" and `turn`, send the continue message once (new small module, the three files near 300 lines must not grow past the limit); every refusal sends nothing. Tests with the existing reconnect test deps.
3. The continue message: one exported constant; the session marks the user item so the browser shows the line; `chat-history` maps the exact text on rebuild. Mirrored wire type field on the client.
4. Client: a row for the continue line; tests.
5. Remove the newer-version notice in `chat-manager-start.ts` and its plan field if unused; adjust tests.
6. Browser test with the fake Claude and a server restart of the isolated stack.
7. Probe with the real Claude Code (isolated, throwaway folder): kill the server mid-turn, start, observe.

## 3. Component hierarchy
ChatFeed -> rows from `buildFeed` (new: notice-like row for the continue line). No new component beyond a row variant.

## 4. Data model changes
`chat-live-<port>.json`: optional boolean per chat. Wire: one optional marker on a user item.

## 5. Test strategy
Unit tests first for the record field and the reconnect decision table (Remote Control on/off x turn running/not x each gate). One browser test that really restarts the server. A real-CLI probe for the confidence section.

## 6. Alternative approach
Detect the interrupted turn from the session log at the start (the existing judge behind "This turn was interrupted") instead of recording it. Rejected because the log cannot tell a turn the user stopped or the process lost by itself from one the restart cut off, and reading every recorded chat's log at the start costs time before the server is ready; the record already exists and is written on the events that matter.
