# Architecture Brief: chat screen for a task

## The problem

A server-side chat engine for tasks exists (one headless Claude Code process per task, a WebSocket that relays text, permission requests, questions and plans) but has no screen. The operator works from a phone daily; the embedded terminal is hard to read and type into there, has no dictation and shows permission prompts as terminal menus. He approved a throwaway prototype of a conversation view and wants it as a product feature, with the terminal untouched as the default so he is never blocked.

## What already exists here

- The task page: header, a tab row, and a three-pane workspace whose centre pane holds the embedded terminal; on a phone four tabs (Mission, Terminal, Files, Info).
- A rule that the app has no chat message field, guarded by an end-to-end test that fails on any chat element in the task page. It was written when an earlier in-app chat was removed.
- A Markdown renderer used by several read-only screens, a clipboard helper, a menu layer, reconnect helpers for the terminal's WebSocket, design tokens, and meta-tests that enforce type scale, colours, scroll containers and motion.
- A server setting `taskView` (`terminal` by default, `chat`) that switches the engine on; nothing in the browser reads it yet.

## What would newly, permanently exist

- A message field in the app again: a folder of chat components (feed, request cards, message field with model and permission-mode menus, image attach, dictation) mounted in the terminal's place when the setting is `chat` and the task is one the engine accepts.
- A second WebSocket consumer in the browser with its own reducer, and a hand-written mirror of the engine's wire types with a sync guard.
- An amended rule: a message field is allowed only inside the chat folder and only in chat mode; the guard test keeps protecting the default page.
- A copy button on code blocks, switched on only for the chat.
- Three small engine changes: mode and model can be chosen before the process exists; two lifecycle findings deferred from the engine's review.

## Options on the table

- **A:** A pane inside the existing task page, replacing the terminal in chat mode (the plan).
- **B:** A separate chat route with its own page.
- **C:** Reuse the read-only Mission feed components for the chat and add a message field to that tab.
- **D:** Adopt a third-party chat UI library for feed and message field.
- **E:** Do nothing; keep the engine without a screen until the Settings switch and launch integration are designed together.

## Constraints that are not negotiable

- The default page (setting absent or `terminal`) must stay byte-for-byte what it is; the terminal is the operator's fallback.
- No vendor agent SDK and no chat UI library (an earlier attempt failed partly on a library owning the chat state).
- A permission mode that skips all checks is never offered.
- Phone first: 390 px wide, 44 px touch targets, reduced motion shows the final state.
- Server and client share no imports; shared shapes are mirrored and guarded.
