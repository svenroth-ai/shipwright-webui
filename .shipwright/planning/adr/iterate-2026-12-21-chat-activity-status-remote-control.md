# Chat: Remote Control is switched over the chat's own channel, and the chat shows what runs

Run-ID: iterate-2026-12-21-chat-activity-status · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-21-chat-activity-status.md`

## Context

A task shown as a chat could not be made reachable from the Claude app, because the slash command that does this in the terminal has no counterpart in the headless process. The operator named this a condition for keeping the chat at all. A live test on 21 December 2026 (CLI 2.1.353, with the operator at the phone) showed that the headless process accepts a control request `remote_control`, answers with the session address, and replays messages sent from the phone as user lines that are announced beforehand by `command_lifecycle` lines. The same session also showed status lines the chat did not know (tasks, background work, the CLI's working text), which it rendered as warnings, and a running agent or background shell was invisible in the chat.

## Decision

1. Remote Control is switched by one control request on the chat's existing stdin channel. Its state lives only in `server/src/chat/chat-remote.ts`, keyed by task, outside the chat's replayed conversation. The page reads and sets it through `GET` and `POST /api/chat/:taskId/remote`, behind the chat's operator guard.
2. The info panel's row "Remote Control" carries the state, one switch and the link for a chat task. The session address is accepted only as `https://claude.ai/...`, checked on the server and in the page, never logged, and removed from diagnostics and failure texts.
3. Switching on never starts a process. Without one the wish is kept and applied when the next message starts the chat. A setting "Remote Control for every chat" (off by default) applies the wish at every start; an explicit switch-off of one task outlives that task leaving the chat.
4. An on-request and an off-request each wait at most 30 seconds for their answer. A failure after which the session may still be reachable is shown as such and offers "Switch off".
5. A user line is treated as coming from another device only when the CLI announced its id. Such a message, and the requests of its turn, carry the label "from another device". The live contract test asserts that a message written to stdin is not announced.
6. The chat reads the CLI's task lines: a strip above the message box names running agents and background shells, an agent's step shows what it returned as formatted text, the working line shows the CLI's own words. A status line of an unknown kind is one quiet line per kind; an unknown control request stays a warning.
7. The chat's idle end stays at 12 hours without a page and without activity; Claude Code itself has no idle end to mirror.

## Alternatives rejected

- **Starting a process as soon as Remote Control is switched on.** It would spend a chat slot and a session start on a task nobody is working in.
- **Keeping the state in the conversation's meta data.** A reconnecting page would replay an address that is no longer valid.
- **Deciding by text whether a replayed message is the page's own.** A phone message with the same text as a waiting local one confirmed the wrong message (found by the adversarial review).
- **Exempting a chat with Remote Control from the process limit and the idle end.** A forgotten switch would hold a slot for good.

## Consequences

- The control request is not a documented CLI contract. The live contract test (run by hand against the installed CLI, not in CI) is the guard; a CLI that drops it shows "failed" with the reason and the chat keeps working.
- Where a permission question appears for a turn started from the phone under "Ask before edits" is not measured; the live test ran in auto mode.
- For up to 30 seconds after "Switch off" the row shows Off before Claude Code has confirmed it.
- A line of the CLI that is not JSON, and the end of its error output when the process exits, still reach a notice unfiltered; no observed line of that kind carries the address.
- A chat with Remote Control on can still be ended to make room for another chat, and after 12 hours without page and activity.
- Opening a tool result in a panel on the right, further slash commands and older messages follow in later units.

## Review record

Internal plan and architecture reviews, external plan and architecture reviews (two models), spec review (pass), code review (one rejection, then pass in three confirming rounds), external code review (both "revise", accepted points fixed), adversarial review (rejection with three medium doubts, all fixed; two low doubts stand and are listed under Consequences).
