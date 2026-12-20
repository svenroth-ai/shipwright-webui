# Mini-plan: earlier conversation in the chat

1. `server/src/chat/chat-history.ts` (pure): JSONL lines -> ChatItem[] (user, assistant_text, thinking with text, tool with result, notices), rules E-1, E-2, E-3, E-9, E-10, caps E-5, item cap with the "older messages are not shown" notice.
2. `server/src/chat/chat-history-load.ts`: find the file (`findSession`), tail read through `core/session-jsonl-io.ts`, time limit, never throws (E-11).
3. Session: one seeding entry point that puts earlier items in before any listener is served and keeps `isEmpty` / the manager's forget rule correct (E-4, E-6, E-8).
4. Manager / socket: a new entry starts the load once (E-7); the page's first snapshot waits for it; a process start waits for it (AC-6).
5. Tests first: mapping unit tests from fixture lines (sanitised, no real transcript content), loader tests with a fake reader, manager tests for E-4, E-7, E-8 and the start order, WS test for the first snapshot; browser flow: chat, stop chat session, reopen, earlier conversation is there, send again, nothing twice.

Alternative considered: the page fetches the Mission transcript and renders it above the live chat. Rejected: two renderers and two sources for one conversation, and the join between them cannot rule out duplicates.
