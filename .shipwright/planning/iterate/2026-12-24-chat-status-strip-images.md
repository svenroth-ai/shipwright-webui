# Chat: status strip opens only the panel, is lower on a phone, and an image opens large (FR-01.86)

- **Run:** iterate-2026-12-24-chat-status-strip-images · **Type:** change · **Complexity:** small · **Spec impact:** ADD
- **Reported by the operator on 23 December 2026:** selecting a shell in the status strip opened the step on the right, as it should, but also opened the last activity line in the conversation; the status block took too much height on the phone; an image in the chat could not be opened large.

## Root causes (read in the code)
- `ChatActivity.tsx` opens the group that holds the selected step and keeps it open; `ChatFeed.tsx` brings a hidden running group back while it holds the selection. Both exist because `ChatStep` itself carries the detail into the info panel, so the step had to be mounted.
- `chat-detail.css` gives every strip entry a minimum height of 44 px on touch devices, and two entries of up to 280 px do not fit one phone row, so they wrap into two 44 px rows.
- `ChatRows.tsx` draws a sent image as a plain 96 px picture without any control.
- `ChatFeed.tsx` passes `scrollToBottom` (a new function on every render) as an effect dependency, so the effect that is meant for "active again" runs on every render and can pull a reader back who has just started to scroll up.

## What changes
- `ChatStep` keeps carrying its own detail into the info panel. A group that is closed (or the running group that the status line stands for) mounts its selected step unseen, so the detail still reaches the panel while the conversation stays as it was.
- `ChatActivity.tsx` and `ChatFeed.tsx`: a selection opens or brings back a group only where there is no panel beside the chat. The running group stays out of the conversation only for a selection made from the strip; a step the reader selected on its line keeps its group.
- `stepDetailSlot.tsx`: the store remembers the control that made the selection from outside the steps; closing the step gives the focus back to it, else to the step's line, else to the conversation.
- Strip styles: entries are one text line tall; the 44 px touch height is kept by an enlarged touch area; on a narrow screen an entry takes at most half the row.
- New `ChatImageViewer.tsx`: a sent image is a button that opens the image large in a dialog (Radix Dialog, already a dependency).
- `ChatFeed.tsx`: the "active again" effect no longer depends on the function's identity. That effect had also, by accident, put the feed back at the end whenever it lost height (phone keyboard, a taller message field); the new `useEndOnShrink.ts` does that on purpose.
- `hooks/useAutoScroll.ts` (shared with the Mission feeds): an upward move is the reader's even within 50 ms of the hook's own scroll to the end, because that scroll only ever moves down; and a scheduled scroll to the end checks again that the reader has not left.

## Not in this unit
- The agent entry opening the Agents window instead of its step: that changes an existing criterion and waits for the operator's yes.
- Showing images that Claude itself puts into the conversation: needs the server to keep and serve them; own unit.

## Criteria
Four ADD criteria under FR-01.86 (see `spec.md`).

## Code review (independent, pin 3fc160689) and what was done
- Medium: the feed no longer returned to the end when it lost height. Fixed (`useEndOnShrink.ts`, test).
- Medium: streamed text could still pull a slow scroll-up back through the shared hook's echo window. Fixed in the hook, with a test on the real hook.
- Medium: an agent's progress text could be drawn over the next entry on a phone. Fixed: it is cut with an ellipsis and gives way before the name.
- Medium: a group the reader opened vanished when its next step started while one of its steps was selected. Fixed: only a selection from the strip keeps the running group out.
- Low: focus fell to the page when the entry had ended before the step was closed. Fixed (falls back to the conversation).
- Low: touch areas of two wrapped rows overlapped. Fixed (20 px row gap on phones and touch devices).
- Low, accepted: a group that opened because the panel was briefly unavailable (window narrowed, chat enlarged) stays open afterwards. Cosmetic; the reader closes it with one click.
- Low: the browser test file passed 300 lines. Fixed (the new assertions moved to `chat-unknown-lines.spec.ts`).

## Code review round 2 (pin e90534865) and what was done
- Medium: after the echo-window change the hook's own scroll could count as the reader moving up, because the baseline was the unlimited scroll height (growth pin) or was not updated at all (scheduled pin). Fixed: after every own write the hook keeps the offset the browser accepted. Two tests with a scroller that limits its offset like a browser; both fail without the fix.
- Low: closing a step could remove its own group in the next render and leave the focus on the page. Fixed: one frame later the conversation takes the focus if nothing holds it.
- Low: the feed's use of `useEndOnShrink` was not tested. Fixed (`ChatFeed.follow.test.tsx`).

## Code review round 3 (pin daac8b1c5): pass
Two low findings, both accepted and stated here:
- When the feed gains height or its content shrinks without a write of the hook (the message field loses a line while text streams), the browser lowers the offset; if more text arrives within the same frame, the hook can read that as the reader moving up and stops following. It needs a coincidence within one frame and "Jump to latest" undoes it with one click. Outside the 50 ms window this existed before.
- Collapsing a step that was opened in place by pressing its own line ends the selection without the focus fallback of the close control; when that step's group is the running group, the focus falls to the page. Older than this unit.
The replies of all three rounds are kept under `.shipwright/runs/<run>/review-candidates/`; the review record holds the passing round.

## After the reviews (commit bdaa8c53a)
- Found in the phone screenshot of the visual capture: "Jump to latest" lay over the status block. It now stands in an own zero-height anchor above the block (`ChatFeed.tsx`, `.chat-jump-anchor`). The browser test `chat-unknown-lines.spec.ts` asserts it; no code review round covered this small change, the spec review at `de2780ea8` read it.
- Spec review (Stage 1, pin `de2780ea8`): pass. Its notes: the fitted-image browser test uses a small picture, so the size limits rest on the CSS and the visual review; criterion 4 has unit tests only.
- Accepted from the visual review: on a phone a long agent entry is shortened at half the row although room is free to its right.

## Tests
- Unit: strip selection with and without a panel (group stays closed or opens), focus return, image viewer open and close, the feed's effect.
- Browser (`chat-step-detail.spec.ts`, `chat-images` spec): desktop and phone.

## Affected boundaries
None. Pure client; no stored or sent shape changes.
