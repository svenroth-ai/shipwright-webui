# Slash commands in the chat: the list comes from Claude's own answer, and a command that would switch the session is refused

Run-ID: iterate-2026-12-20-chat-commands-mission · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-20-chat-commands-mission.md`

## Context

A command of a plugin or skill typed as a chat message already ran (proven in the previous unit), but the user had to know and type its full name, which is not workable on a phone. It was unknown which of the CLI's built-in commands do anything in a chat, where Claude runs without its terminal interface. The operator asked for a suggestion list covering built-in commands and the commands of plugins and skills, with a built-in command offered only when a test against the real CLI shows that it works.

## Decision

1. The list comes from Claude itself. Right after the process starts, the engine writes one `initialize` control request (`server/src/chat/chat-command-state.ts`); the CLI answers without a model turn and without tokens. Only the `commands` array of that answer is read (`chat-commands.ts`): name, description, argument hint, origin. Everything else in the answer (account, organisation, paths) is never stored, forwarded or logged.
2. Offered are all commands of plugins, skills and the project, plus the built-in commands shown to work in a chat: `compact`, `context`, `usage`, `effort`, `mcp`. Names the CLI marks as terminal-only are dropped. The commands that clear the conversation are never offered.
3. The first message is not delayed: the request and the message go out back to back. Without an answer within 30 seconds, or with an older CLI, there is no list and the chat works as before.
4. The list is remembered per project folder and plugin set while the server runs (`chat-command-memory.ts`), already filtered, so the next task in that folder has it before its first message.
5. `/clear` and its aliases are refused before they reach Claude (`chat-clear-check.ts`), at every entry: the typed message, the start from the launch route, a message with an image. The text stays in the field and a line says why. Reason: in this mode the CLI answers `/clear` by switching to a new session id while the process keeps running, which would detach the task from its session file.
6. As a second line of defence the engine binds each process to the task's session id. A start line carrying another id ends the chat with the reason `session_switched`.
7. `/compact` shows one quiet line "Conversation compacted"; the summary text the CLI emits is not shown as a message.
8. Which message Claude has taken up is decided by matching the replayed text (`chat-confirm.ts`), not by order alone.
9. The client list (`client/src/components/chat/ChatCommandMenu.tsx`, `useSlashSuggest.ts`, `slashSuggest.ts`) sits in the layout flow above the message field and is bounded by the chat pane, so it never covers the field, also with the phone keyboard up.

## Alternatives rejected

- **Reading the list from the start line of the first turn.** It arrives only after the first message, and carries names without descriptions or origin.
- **Reading plugin and skill folders from disk.** A second source of truth that drifts from what Claude actually loads for this folder.
- **Offering every built-in command.** `/config`, `/rename`, `/model` and similar change settings or state outside the conversation with no visible effect in the chat; terminal-only ones do nothing useful.
- **Letting `/clear` through and following the new session id.** The task's session id is bound at creation and everything else (history, resume, handover to the terminal) relies on it.
- **Clearing the "waiting" label of a queued message when a turn is interrupted.** A probe showed the CLI runs the queued message next; its counter of queued turns reads 0 at that moment and is not a signal.

## Consequences

- `/config`, `/rename`, `/logout` and other unoffered commands can still be typed; only the clearing commands are refused.
- A project command named `new` or `reset` cannot be sent from the chat.
- After a server restart the list is missing until the first chat in that folder has started.
- The `initialize` request and the shape of its answer are not a documented CLI contract. The live contract test (`chat-commands.live.test.ts`, `chat-cli-contract.live.test.ts`) exercises them in the production order, including resume, fork and a denied tool request; a CLI that does not answer costs only the list.
- Two defects of the existing engine were found and fixed on the way: a session switch went unnoticed, and a message sent while a turn ran could be marked as taken up by the wrong turn.

## Review record

External plan review and external architecture review (two models each), internal plan and architecture reviews, spec review (one rejection: the list height followed the screen instead of the pane; then pass), external code review, code review in two passes (one medium, eight low, fixed or rebutted with a probe), adversarial review (two medium, three low: one rebutted by a probe against the real CLI, the others fixed), visual review on desktop and phone.
