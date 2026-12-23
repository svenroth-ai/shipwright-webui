# Architecture Brief: withdrawn requests, new status lines, reconnect send

## The problem
Claude Code sends four kinds of lines the chat does not know. One withdraws an open permission request or question; the chat leaves its card open although it can no longer be answered. Two carry information worth one quiet line (a pull request, a notice of the CLI); one carries nothing for a conversation. Separately, a message sent while the page reconnects is refused, the strip of running agents and shells is tall, and a chat that is reachable from the phone is ended as readily as any other when the process limit is reached.

## What would newly, permanently exist
- One more decision state of a request item, `withdrawn`, on the server and mirrored to the browser.
- Two more notice sources, each bounded to once per key for the life of a session, and one optional address field on a notice.
- One waiting send in the client's send hook, bound to the mounted pane, with a ten-second limit.
- One more key in the pure function that picks the chat to end at the process limit.

## Options
1. Map the four lines onto what the chat has (item state, notices, ignore).
2. A new frame type and client store for CLI events, shown in a strip of their own.
3. Only silence the four kinds (add them to the ignored set).

For the send during a reconnect:
A. The client holds one send until the socket is ready.
B. The send button is disabled until the socket is ready.
C. The server accepts a send over HTTP while no socket is open.

## Recommendation
1 and A. Option 3 leaves a dead card on screen and hides a pull request link the desktop app shows. Option 2 adds a replay path and limits that notices already have. B is honest but makes the operator wait and press again; C opens a second write path into a chat beside the socket and its guard.

## What is deliberately not built
No use of `vcs_state_changed` to refresh files or the Mission tab. No action on a notice's priority beyond its level. No queue of several waiting sends.

## Unknowns
Whether an answer given on the phone over Remote Control arrives as `control_cancel_request` (inferred, not reproduced). The full set of notice keys and of `action` values (treated as open sets).
