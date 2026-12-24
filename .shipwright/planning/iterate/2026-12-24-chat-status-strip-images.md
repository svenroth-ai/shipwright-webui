# Chat: status strip opens only the panel, is lower on a phone, and an image opens large (FR-01.86)

- **Run:** iterate-2026-12-24-chat-status-strip-images · **Type:** change · **Complexity:** small · **Spec impact:** ADD
- **Reported by the operator on 23 December 2026:** selecting a shell in the status strip opened the step on the right, as it should, but also opened the last activity line in the conversation; the status block took too much height on the phone; an image in the chat could not be opened large.

## Root causes (read in the code)
- `ChatActivity.tsx` opens the group that holds the selected step and keeps it open; `ChatFeed.tsx` brings a hidden running group back while it holds the selection. Both exist because `ChatStep` itself carries the detail into the info panel, so the step had to be mounted.
- `chat-detail.css` gives every strip entry a minimum height of 44 px on touch devices, and two entries of up to 280 px do not fit one phone row, so they wrap into two 44 px rows.
- `ChatRows.tsx` draws a sent image as a plain 96 px picture without any control.
- `ChatFeed.tsx` passes `scrollToBottom` (a new function on every render) as an effect dependency, so the effect that is meant for "active again" runs on every render and can pull a reader back who has just started to scroll up.

## What changes
- New `ChatStepPanel.tsx`: one place that carries the selected step's detail into the info panel when a panel is beside the chat. It remembers what had the focus when the step was selected and gives the focus back on close. `ChatStep` keeps only the in-place detail (phone, no panel).
- `ChatActivity.tsx` and `ChatFeed.tsx`: a selection opens or brings back a group only where there is no panel beside the chat.
- Strip styles: entries are one text line tall; the 44 px touch height is kept by an enlarged touch area; on a narrow screen an entry takes at most half the row.
- New `ChatImageViewer.tsx`: a sent image is a button that opens the image large in a dialog (Radix Dialog, already a dependency).
- `ChatFeed.tsx`: the "active again" effect no longer depends on the function's identity.

## Not in this unit
- The agent entry opening the Agents window instead of its step: that changes an existing criterion and waits for the operator's yes.
- Showing images that Claude itself puts into the conversation: needs the server to keep and serve them; own unit.

## Criteria
Four ADD criteria under FR-01.86 (see `spec.md`).

## Tests
- Unit: strip selection with and without a panel (group stays closed or opens), focus return, image viewer open and close, the feed's effect.
- Browser (`chat-step-detail.spec.ts`, `chat-images` spec): desktop and phone.

## Affected boundaries
None. Pure client; no stored or sent shape changes.
