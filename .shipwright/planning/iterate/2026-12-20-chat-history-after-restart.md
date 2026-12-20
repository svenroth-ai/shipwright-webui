# Iterate Spec: the earlier conversation in the chat after a restart

- **Run:** iterate-2026-12-20-chat-history-after-restart
- **Type:** feature · **Complexity:** small (risk flag from the classifier: touches_auth, message-only; code review is mandatory) · **Spec impact:** MODIFY FR-01.86 (task chat)
- **Status:** built, reviewed, verified

## Problem

The chat keeps a conversation only in the server's memory. After a server restart, after "Stop chat session" and after the idle end the chat opens empty, although Claude still knows the conversation (the next message resumes the session). The operator sees the earlier conversation only in the Mission transcript. Named as an open limit since unit 2.

## Decision

When the chat engine creates a chat session for a task, it reads the task's session JSONL (read-only, the most recent part, bounded) and seeds the session with items built from it. The first snapshot a page gets then already holds the earlier conversation. The same mechanism shows a conversation that ran in the terminal after the task was switched to chat.

## Acceptance criteria

1. Given a task shown as chat whose session already has a conversation on disk and no chat session in the server's memory (after a server restart, after "Stop chat session", after the idle end), when the chat opens, then the earlier messages, replies and tool lines are shown in their order, and the first snapshot the page receives already contains them.
2. Given earlier tool calls in that conversation, when they are shown, then each is a finished activity line (a failed one in the error state), and earlier permission requests, questions and plans appear as activity lines only, never as a card that can be answered.
3. Given the earlier conversation is larger than the limit, when the chat opens, then only the most recent part is shown and a notice at the top says that older messages are not shown.
4. Given the earlier conversation is shown, when the user sends a new message, then the conversation continues below it and no earlier or new message appears twice.
5. Given the session file is missing, cannot be read in time or holds lines that cannot be understood, when the chat opens, then it opens with what could be read (or empty, with a notice when loading failed), and sending a message works as before.
6. Given the chat reads the earlier conversation, when it does, then the session file is only read, never written, and a chat process is started only after that read has finished.

## Edge cases the tests must pin

- E-1 Lines of a subagent (`isSidechain`), meta lines (`isMeta`) and the compaction summary are not shown; a compaction boundary becomes the existing notice "Conversation compacted".
- E-2 A slash command line (`<command-name>`, `<command-args>`) is shown as the command the user typed; local command output and system reminder wrappers are not shown as user messages.
- E-3 The read is the tail of the file, cut on a line boundary; a first partial line is dropped; a tool result whose tool call fell before the cut is dropped, not shown as an orphan.
- E-4 A session that holds only earlier conversation, with no process and no page attached, is still forgotten by the manager (no entry kept for ever).
- E-5 Earlier items count toward the existing session budget and use the existing size caps with the `truncated` flag; an image in an earlier user message is never sent as data, the message shows a short marker.
- E-6 The existing rules that depend on "this conversation has no user message yet" (start text only into a brand-new conversation, the empty-state hint) keep their meaning: a task with an earlier conversation is not new.
- E-7 Two pages attaching at the same moment get the same earlier conversation; the file is read once per session.
- E-8 A session already in memory (running, idle or ended but still held) is never re-seeded: nothing is duplicated when a page reconnects or the chat is started again.
- E-9 Ids of earlier items cannot collide with ids of live items.
- E-10 An earlier turn that was cut off (a tool call without a result at the end of the file) is shown in the error state, as a live interrupted turn is.
- E-11 A read that fails or takes longer than the limit does not hold the chat: it opens, with a warning notice that the earlier conversation could not be loaded.

## Constraints

- DO-NOT #1: the JSONL is only read. Architecture rules 3, 5 and 6: the file is found filename-first through the engine's existing `findSession` dependency and read through `core/session-jsonl-io.ts` (positional tail read, retry budget, newline cut). No new file watcher, no polling.
- `chat-session.ts` (299 lines) and `chat-manager.ts` (288 lines) are at the 300-line rule: the mapping and the loading live in new modules; those two files get calls only. If one must grow past 300, split a cohesive part out instead.
- The client-facing model (`chat-types.ts`) is not extended unless a criterion needs it; the mirror in the client must stay in step if it is.
- One-writer rule (DO-NOT #5) unchanged: reading the file starts no process.

## Out of scope

Paging back to older messages, restoring answerable cards, the limit on chat processes at once (unit 4c), Codex.

## Confidence Calibration

- **Boundaries touched:** Claude's session JSONL (read), the chat WebSocket snapshot.
- **Empirical probes run:** the builder read real session files read-only for the line shapes (command wrappers, bash input and output, task notices, system local_command lines, compact_boundary); a full parallel browser run exposed that a slow first read left the chat without the earlier conversation, which led to the retry.
- **Test Completeness Ledger:** six behaviours, one per acceptance criterion, all tested (unit tests in server/src/chat for mapping, loader, retry and manager wiring; browser flow chat-history-after-restart.spec.ts and the E-24 flow in chat-pane.spec.ts); none untestable.
- **Confidence-pattern check:** depth: four code review rounds, the third a reject of the first retry design; breadth: line shapes checked against real files, but no live CLI contract test and nothing reads more than the tail through the real file read.

## Departures and notes

- Beyond the plan: a read that fails or runs into the limit is tried again by the server (at most two timer reads per entry, a longer limit for a retry after a failure), and a page that attaches after a failed or empty read reads once more. A loaded conversation is final and is never read again. Reason: under load the first read missed its 3 s limit and the open page never recovered.
- A start waits only for a read with the normal limit, never for a retry read.
- An interrupted request appears as an info notice, not as a user message.
- A message sent from the chat with images shows its text and the image names; the local paths are removed.
- Wrapper lines a terminal session writes (bash output, task notices, memory notes, local command output) are not shown; bash input shows as `!command`.
- Not changed: `core/session-watcher.ts` still answers a failed stat of the matched file like a missing file; the one timer read after an empty first read covers it.
- Known limits: no paging back beyond the most recent part; a user who types while the warning is shown does not get the earlier conversation until the chat session ends; a conversation continued meanwhile in an outside terminal appears only after the chat session ends.
- One existing test was retitled in chat-history.test.ts (the cut notice now also appears when nothing in the tail could be read).
