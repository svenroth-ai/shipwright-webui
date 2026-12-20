# Architecture Brief: switching one task between chat and terminal

## The problem

A local web app shows each task either as a chat (the server runs Claude headless for the task) or as an embedded terminal (a shell in which the user starts Claude). One global setting chooses which. The two must never run on the same Claude session at the same time, because two processes would write the same session file. The operator wants, with the chat selected, a way to switch a single task to the terminal and back from the task page, so that a task is never blocked when the chat does not work for it (for example a folder Claude does not trust yet, which only a terminal can confirm).

## What already exists here

- The view is one global setting, read by the client once per page and by the server in four places (route guard, start check, a re-check right before the process starts, the choice of launch target).
- The exclusion works in both directions: the chat refuses to start while a terminal exists or is stopping; the terminal refuses to be created while a chat process lives; stopping the terminal also ends the chat.
- A terminal is only a shell. Claude runs in it after the user clicks Launch or Resume.
- The chat refuses to start when the session file was written in the last 30 seconds by something other than its own last process.
- A client-only "show the terminal for now" exists; a reload undoes it and the server does not know about it.
- Tasks are stored in one file with a lock; the schema is additive.

## What would newly, permanently exist

- One optional stored field per task: "show this task as a terminal".
- One route that changes it and, in a fixed order, ends what runs on the side being left and waits for it to be gone.
- One function on the server that answers "chat or terminal for this task", used by all four places.
- One row with a switch in the task page's info panel.

## Options on the table

- **A:** The stored per-task field with a server route that orders the switch (the plan).
- **B:** A client-only switch remembered in the browser per task.
- **C:** No switch; the user changes the global setting when one task needs the terminal.
- **D:** A full per-task view in both directions, independent of the global setting.

## What worries the author

- A message sent at the moment of the switch could restart the chat while the terminal is being opened.
- Recording "this server just ended the terminal" to skip the 30-second refusal could hide a Claude that is still writing.
- The field is one more thing that every future reader of the setting must remember; the plan answers with one function and a test that fails on a direct read.
