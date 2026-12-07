# Architecture brief

## Problem
A local web app shows task cards. Some cards have a Claude Code session that the server started on an
assistant's request (`assistantWork` on the task record; the session's terminal process is Claude Code
itself). The UI does not know about these cards: moving one to Done only moves the card and leaves the
session running; it still offers Launch/Resume (the server refuses them); a permission prompt the
session waits on is invisible unless the card is opened.

## Proposed change
- The server adds a derived, never persisted field to every task response:
  `assistantWorkSession: "running" | "waiting_for_you"`, from the live terminal process and the
  visible screen text (the existing prompt detection of the assistant start route).
- The client routes a Done move of such a card through the existing close route (which ends the
  terminal) after a confirmation, shows "Open terminal" instead of Launch/Resume while the field is
  set, and shows "Waiting for you" on the card; the inbox route lists the waiting session.

## Permanent additions
One response field, one inbox notice kind, one flag on the proposal list items.

## Options
A. As above (server derives, client reads).
B. Client derives from `assistantWork` plus the existing `liveSession` boolean (terminal exists).
C. The column-move route itself ends the session when the target column is Done.
D. A dedicated polling route per work card for its session state.
