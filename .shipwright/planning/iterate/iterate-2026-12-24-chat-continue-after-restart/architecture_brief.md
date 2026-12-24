# Architecture Brief: a chat's turn continues by itself after the server restarts

## The problem
The operator deploys the Command Center several times a day. Each restart ends every chat's running turn and any command it was running. Afterwards a chat with Remote Control on comes back but rests; one with Remote Control off does not come back. Work that was running is lost until the operator notices and writes "continue" in each chat.

## What already exists here
- A live record file with one entry per chat that has a Claude process (Remote Control wish, mode, model, pid, last alive, own ends in a row).
- A reconnect at server start that starts recorded chats with Remote Control on, without a message, behind a set of gates (age, own ends, loop guard, session holder, quiet session file, two at a time, process limit).
- A judge that reads the session log and shows "This turn was interrupted" (display only).
- A server-side path that writes a first message into a new chat at launch.

## What would newly, permanently exist
One more field in the live record (a turn was running), one more decision at server start (send one fixed continue message to chats that carry the mark, also when Remote Control is off), and a fixed message text that the chat shows as a line instead of a bubble. From now on every change to turn handling must keep the mark correct, and the server starts Claude work that no user act triggered at that moment.

## Options on the table
- **A:** Record "turn running" in the live record; at start, continue marked chats through the existing reconnect gates with one fixed message.
- **B:** At start, read each recorded chat's session log and continue those whose last turn looks cut off.
- **C:** Do not continue automatically; show a "Continue" button on a chat whose turn was interrupted by a restart.
- **D:** Keep the Claude processes alive across a server restart in a separate host process, so no turn is interrupted at all.
- **E:** Do nothing; the operator writes "continue" by hand.

## Constraints that are not negotiable
- The Command Center starts a Claude process only through the existing chat start with its gates (project rule 1); no new spawn path.
- Claude's session log is read only.
- The operator decided that the chat continues by itself (not a button).
