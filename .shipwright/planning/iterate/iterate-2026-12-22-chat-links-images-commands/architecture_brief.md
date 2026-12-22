# Architecture Brief: image previews after a reload, links in the user's text, and connecting a resting chat without a message

## The problem

A local, single-user web app runs Claude Code headless per task and shows the conversation as a chat. Three gaps after two days of use: (1) an image the user sent is shown only until the page reloads, then a text marker replaces it; (2) web addresses in the user's own messages are plain text, and a link with an unsupported scheme in a reply looks like a link but leads nowhere; (3) a chat whose process has ended (server restart, idle stop) can be joined from the Claude phone app only after the user sends a message from the web app, because the process, and with it the Remote Control bridge, starts with a message.

## What already exists here

- Sent images are files in a per-project pastes folder that by default lies outside the project's repository. The chat keeps their base names on the user message. A guard checks that a name resolves to a regular file inside that folder (realpath based). Retention keeps the last 20 files.
- A guarded project file route that serves files below the project folder only, capped at 5 MiB.
- A markdown renderer shared by three views, with a chat-specific component set.
- One code path that starts the headless process: on a message. It decides resume or new session, checks that no terminal runs beside it, enforces a limit of concurrent chats (stopping the oldest idle chat to make room for a message).
- A per-task Remote Control state machine and a setting "for every chat". With no process, the state is "connects with your next message".

## What would newly, permanently exist

- One read route that returns the bytes of an image, addressed by task and base name, allowed only when the name is an image of a message of that task's chat.
- A small pure function that turns web addresses in user text into links.
- A second trigger for the existing process start: without a message, only for a chat that already has a conversation, when the user switches Remote Control on for it or opens it while the setting is on. It never stops another chat, and it is refused wherever a message would be refused.
- Four more commands in an allow list and one command in a refuse list.

## Options on the table

- **A:** As described.
- **B:** Start without a message only on the explicit switch in that chat; opening a chat never starts anything. With the setting on, the user moves the switch off and on to connect.
- **C:** No start without a message; instead a one-tap "connect" message the app sends for the user.
- **D:** Images: inline them as data in the conversation the server keeps, instead of a route.

## What we are unsure about

- Whether starting (and so resuming a session) when a page is opened is acceptable, given a standing rule against resuming a session as a side effect while the user might have it open elsewhere.
- Whether idle processes started by browsing crowd out real work under the limit of concurrent chats.
- Whether the membership check (name must belong to a message of this task) is worth its coupling to the in-memory chat session, or whether the name pattern plus the folder guard suffice for a single-user local app.
