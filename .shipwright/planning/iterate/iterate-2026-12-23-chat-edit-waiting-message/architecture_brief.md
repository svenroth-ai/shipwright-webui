# Architecture Brief: taking back a message that waits behind a running turn

## The problem
A message sent while Claude works is handed to Claude Code at once and waits in its queue. The user cannot correct or withdraw it.
The operator asked to edit a waiting message.

## What would newly, permanently exist
- A `uuid` on every user line the chat writes to Claude Code.
- One more control request the chat depends on (`cancel_async_message`), probed on Claude Code 2.1.357 but not documented.
- One more client request on the chat socket, one reply to the asking page, one capability flag.
- Two small actions (Edit, Remove) on a waiting message.

## Options
1. Ask Claude Code to take the message back and act on its answer.
2. The server holds a message sent during a turn and writes it only when the turn ends; editing then needs no request to Claude Code.
3. No taking back: only a Stop of the turn, as today. (A Stop does not drop a waiting message: Claude Code runs it next.)

## Recommendation
Option 1.

## What is deliberately not built
- Editing a message Claude has started on, reordering waiting messages, taking back a message typed on the phone.

## Unknowns
- The answer for a message Claude Code has already taken from its queue (expected `cancelled: false`), and behaviour while Remote Control is connected.
- How long the request stays supported; an unsupported answer hides the actions.
