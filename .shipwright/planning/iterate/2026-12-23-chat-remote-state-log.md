# Chat: Remote Control state changes in the server log, older messages load on scroll

- **Run:** iterate-2026-12-23-chat-remote-state-log
- **Type:** change, small
- **Spec impact:** ADD two criteria (FR-01.86)
- **Ordered by the operator on 23 December 2026:** "halte den zustandswechsel im server log fest" and "einfach wenn ich hoch scrolle die alten anzeigen, damit ich nicht immer klicken muss, direkt im gleichen iterate".

## Why
1. A suspected Remote Control disconnect could not be proven or excluded afterwards: the server logs the start and end of a chat process, but no change of the Remote Control state, and its log lines carry no time.
2. Older messages need a click on "Show older messages" for every part. The operator wants them to appear while scrolling up.

## What changes
1. **State log.** `ChatRemote` (server/src/chat/chat-remote.ts) is the one place that knows the state. Every change of a task's state writes one JSON line to the server log: `level: "info"`, `message: "chat remote control state"`, `at` (ISO time, UTC), `taskId`, `from`, `to`. The logged state is the one the info panel shows (`view()`), not the stored record: a task without a record stands at `waiting` while the setting "Remote Control for every chat" is on, and at `off` otherwise. So a process that ends under the setting logs `connected` to `waiting`, not to `off` (first code review, finding 1: `off` would read as switched off in exactly the diagnosis the log is for). A change of the setting writes no line for a chat that has neither a process nor a choice of its own: the store keeps no record of such a chat, so it cannot list it. No line when the state did not change. The line never carries `detail`, the session address, an epoch, a request id or any CLI text. chat-remote.ts is 271 lines; the file limit is 300, so the comparison and the writer live in a small module of their own.
2. **Load on scroll.** When the offer for older messages (`[data-older-control]`) comes into view of the chat's scroller, the next part is requested by itself (IntersectionObserver on the control with the scroller as root and a top margin of about 200 px). It loads only while the status is idle and an older part exists; never after `failed`, `nothing` or `changed`. After a part arrived and the control is still in view (short conversation), the next one loads, until the control leaves the view or the beginning is shown. The button stays: it is the way for keyboard users, the "Try again" after a failure and the fallback where IntersectionObserver is missing. While loading it reads "Loading older messages...". The existing reading-position anchor (`useOlderAnchor`) is unchanged. No animation is added.

## Criteria
- Given a chat that offers older messages, when the user scrolls up to the top of what is shown, then the next older part loads by itself without a click, the message the user was looking at stays in view, and this repeats until the beginning of the conversation is shown; and given loading failed, then nothing loads again by itself and the chat offers to try again.
- Given a chat, when the state of its Remote Control changes (off, waiting, connecting, connected, failed), then the server log gets one line with the time, the task, the state before and the state after, and that line never contains the session address or any text Claude Code sent.

## Out of scope
- No change to the server route for older messages, to paging sizes or to the anchor logic.
- No log of the bridge address, no new UI for the Remote Control state.

## Tests
- Unit: state log (every transition path of ChatRemote writes exactly one line, none without a change, forbidden fields absent, a CLI error text with an address never reaches the line); load on scroll (observer triggers load only when idle with an older part; not after failed; no observer available = button only).
- Browser guard (client/e2e/flows/chat-reload-during-turn.spec.ts): a page reload while a turn runs does not interrupt the turn. Test only, no product change.
- Browser (extend client/e2e/flows/chat-older-messages.spec.ts): scrolling to the top loads the next part without a click and keeps the message in view; a failed load does not repeat by itself; runs on chromium, mobile-chromium and tablet-touch where the spec is listed.
