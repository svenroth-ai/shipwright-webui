# Chat: interim text is a normal answer (FR-01.86)

- **Run:** iterate-2026-12-24-chat-interim-text · **Type:** change · **Complexity:** small · **Spec impact:** ADD
- **Decided by the operator on 24 December 2026:** text in a thinking block is shown as a normal answer of Claude, not muted.

## Root cause (verified in the session log, kinds and lengths only)
Claude Code sends some text meant for the user as a `thinking` block that carries text (3 of 96 recent assistant messages in the reported session: an empty thinking block, a thinking block with text, a tool call). The chat folds every thinking item into the grey activity line (`chatGroups.ts`), so that text is only visible after opening the line and its "Thinking" step.

## What changes
- `client/src/components/chat/chatGroups.ts`: a thinking item whose text is not empty becomes a text row (it closes the running activity group, like an answer). A thinking item without text stays in the group.
- `client/src/components/chat/chatLiveStep.ts`: the status line says "Thinking" only for an unfinished thinking item without text; text that streams in is already visible as an answer.
- No server change: live items and the rebuilt conversation both carry the thinking text already.

## Stated limit
A model's own reasoning summary, where a Claude Code version sends one as text, is shown as an answer too, as in the phone app.

## Criteria
One ADD criterion under FR-01.86 (see `spec.md`).

## Tests
- Unit (`chatGroups.test.ts`, `chatLiveStep` tests): thinking with text is a text row and splits the activity group; empty thinking stays grouped; the status line rule.
- Browser (`chat-activity.spec.ts` or a new spec with the fake Claude): a turn with a thinking block that carries text shows the text in the feed without opening anything, on desktop, phone and tablet.

## Affected boundaries
None (pure client grouping). No stored or sent shape changes.
