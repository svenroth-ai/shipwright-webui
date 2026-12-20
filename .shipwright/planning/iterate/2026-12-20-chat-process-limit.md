# Iterate Spec: a limit on chats running at once

- **Run:** iterate-2026-12-20-chat-process-limit
- **Type:** feature · **Complexity:** small (code review is mandatory: the change touches the chat engine's process lifecycle) · **Spec impact:** MODIFY FR-01.86 (task chat)
- **Series:** unit 4c of the native-chat feature, the last of the series.
- **Status:** in progress

## Problem

Every chat is one long-lived Claude process. Nothing bounds how many run at once: opening the chat of many tasks over a day leaves as many processes alive until the 12 h idle end. Separately (unit 4, R-20): when an assistant takes a task whose chat process is alive, the page shows the terminal, the gate refuses a shell while the chat lives, and the operator has to stop the chat by hand.

## Decision

1. **A limit on chat processes** (default 8, `SHIPWRIGHT_CHAT_MAX_PROCESSES`, a positive integer; anything else means the default). A chat counts while it is starting or its process is alive and the chat has not been ended.
2. **A start at the limit makes room.** It ends ONE resting chat (process alive, no turn running or starting, no permission, question or plan request open, no sent message unconfirmed): one without an attached page first, among those the one longest without activity; if every resting chat has a page, the one longest without activity. The ended chat says why and continues with its earlier conversation on the next message (unit 4b).
3. **No resting chat: the start is refused** with a clear text; nothing is ended. A chat that is working is never ended to make room.
4. **The sweep ends a resting chat whose task the chat may no longer run** (taken by an assistant, per the engine's one definition `chatIneligibility`) and tells its pages why. A working chat is left until it rests.

Rejected: refusing at the limit without making room (the operator would have to hunt for a chat to stop); ending the oldest chat even when it is working (loses an answer in flight); a limit per project (the cost is memory of the machine, not of a project).

## Acceptance criteria

- **AC-1** Given as many chats running as the limit allows and at least one of them resting, when another task's chat is started, then one resting chat is ended (one without an open page first, the one longest without activity among those) and the new chat starts.
- **AC-2** Given a chat that was ended to make room, when its page is open or opened later, then the chat says that it was stopped to make room and that a message continues it, and the next message continues the conversation.
- **AC-3** Given as many chats running as the limit allows and every one of them working (a turn running or starting, or a request open), when another task's chat is started, then the start is refused with a text that says how many chats are working and what to do, no chat is ended, and the refused task's chat can be started later without a reload.
- **AC-4** Given a task whose chat process is alive and resting, when an assistant takes the task, then the server ends that chat within one sweep and its pages are told that an assistant took the task over; a working chat is left until it rests.
- **AC-5** Given several chat starts at the same moment, when the limit is reached, then never more chats are counted than the limit allows.

## Edge cases the tests must pin

- **E-1** The count and the making of room happen in one synchronous step with the registration of the start (two simultaneous starts cannot both take the last place).
- **E-2** A chat that is being ended (ended, kill sent, process not yet gone) does not count and is never picked again.
- **E-3** The starting task's own entry is never picked to make room; a restart of a chat whose own process is alive needs no place.
- **E-4** A start that is refused or fails after it made room leaves the count right (its own place is released); the chat that made room stays ended.
- **E-5** The limit from the environment: missing, zero, negative, not a number mean the default; a valid number is used.
- **E-6** The sweep's ineligibility check uses `chatIneligibility` (no second definition), reads the task fresh, and treats a task that no longer exists like a closed task. An error while classifying ends nothing.
- **E-7** The start from the launch route (`startFromServer`) meets the same limit and reports the refusal like any other start refusal.
- **E-8** A chat with an unconfirmed sent message counts as working (same definition as the view switch, `answerOpenOf`).
- **E-9** Making room goes through `endTask` (one end path): pages are told, the kill cap holds, the entry is discarded on exit.
- **E-10** The two new end reasons and the new refusal code exist on the client mirror (`client/src/types/chatWire.ts`) with their texts (`client/src/lib/chatRefusalText.ts`); the existing drift guard stays green.

## Constraints

- No Agent SDK. Rule 1 unchanged: still one headless child per task, argv array, no shell.
- `chat-manager.ts` (299 lines) and `chat-session.ts` (297) must stay under 300 lines and must not enter the bloat baseline: the limit logic lives in its own module with structural types (like `chat-reaper.ts`).
- No new setting in the Settings page; the limit is an environment variable, documented where `SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS` is documented.
- No client layout change: only the wire mirror and texts.

## Out of scope

A Settings field for the limit. A list of running chats. Codex.

## Confidence Calibration

- **Boundaries touched:** the chat engine's start path, the idle sweep, the chat wire (two end reasons, one refusal code).
- **Empirical probes run:** (filled at the end)
- **Test Completeness Ledger:** (filled at the end)
- **Confidence-pattern check:** (filled at the end)
