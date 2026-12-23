# Architecture Brief: chat history and step detail

## The problem
A task's chat shows only the most recent part of a long conversation and tells the user that older messages are not shown. A step of Claude's work can be opened only in place and shows its result but not what was run. The strip that shows a running agent cannot be opened.

## What would newly, permanently exist
- One read-only HTTP route that returns an older part of a conversation from the session file, paged backwards by byte offset, and one number in the chat's first frame that says where the shown part begins.
- An end-bounded positional read in the module that already owns positional reads of session files.
- One client component that shows a step in full, used in the info panel beside the chat and in place.
- A selection handed from the chat to the task page, so that the info panel beside the chat can show the selected step.
- For a running agent, the labels of its last 30 steps in the chat's state.

## Options
1. A stateless read route for older pages; the client keeps the pages beside the live conversation.
2. Older pages requested over the chat's live connection and held in the server's per-task memory.
3. Raise the limits of the first load (more bytes, more items) and keep the notice.

For the step detail:
A. The detail opens in the info panel beside the chat when one is there, in place otherwise.
B. The detail always opens in place, with the input added.
C. The detail opens in a dialog over the chat.
