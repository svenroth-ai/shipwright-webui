# P1: questions and stops in the chat view (Shipwright 2.0, WebUI only)

- Server: `core/sw-chat.ts` builds the frame from the kept status snapshot and the run folder; `GET /api/external/tasks/:id/sw-chat` serves it without waiting for `sw`.
- Client: `SwChatPane` renders it with the existing feed, question card and plan card; answering uses the Inbox's decision route. No composer, no second Stop or Resume control.
- Board card: the runtime of a 2.0 change is the export's `client`.
- 1.0 chat paths unchanged.
