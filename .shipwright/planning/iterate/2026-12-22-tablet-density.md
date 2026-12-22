# Iterate: tablet density (FR-01.38, FR-01.86)

Run: `iterate-2026-12-22-tablet-density` · Type: change · Complexity: medium (app-wide styles, changed criteria of the touch layout)

## Why

On the iPad "everything is somewhat too large" (operator, 22 December 2026): pills, filter pills on Board, Triage and Inbox, the sliding switches, the rows of the file tree, tabs and header tools. Unit 3a fixed the chat's message box and the Environment card with one rule; this unit applies the rule to the rest of the app at tablet width.

## The rule

On a touch device at tablet width (`html[data-input="touch"]:not([data-width="compact"])`, tablet starts at 600 px, `client/src/lib/widthClass.ts`), a control is painted at its mouse size and keeps an invisible touch area of at least 44 px. Phone widths and mouse devices do not change at all.

## Operator decisions (22 December 2026, on the before/after pictures of draft 2bb274cc6)

- D-1 The draft is released ("Sonst gut").
- D-2 File tree rows are 32 px high and the row itself is the touch area; they carry no 44 px area (two 44 px areas on a 32 px pitch would overlap).
- D-3 Pills and tabs use the mouse font size (13 px) on a tablet.
- D-4 Text fields keep 16 px font and 44 px height on touch, except the chat's message field (D-6).
- D-5 Chat: the send button (and the stop button beside it) sits at the bottom of the field row, not at the top.
- D-6 Chat: the text of the message field is still too large; it gets the mouse size.
- D-7 Chat: the user's bubble has less rounded corners.
- D-8 Info panel: the line "Connects with your next message · Connect now" is smaller.

## Requirements

- T-1 **One mechanism.** `client/src/styles/touch-tablet.css` (draft) is the single place for the tablet rule: buttons and links keep the global transparent 44 px area of `touch.css` and only their painted size goes back to the mouse size; tabs, segments and switches get one shared vertical `::after` area of 44 px that changes no layout. No per-screen copies; no component logic.
- T-2 **Control families** (painted height on a tablet, before to after): filter pills 44 to 32 with 13 px font; title bar tools 44 to 36 (icon tools 36 by 36); task header project chip, Shiplog and menu trigger to their mouse sizes; tabs Mission, Chat, Files, Info 44 to 32 with 13 px font; segments 44 to 32; switches 51 by 31 to 36 by 22; file tree rows and their menu button 44 to 32 (D-2); artifact rows to their mouse height; output rows of the info panel 44 to 32.
- T-3 **Touch areas.** Every changed control except file tree rows still answers a touch within 44 px in height; two neighbouring areas never overlap in a way that sends a tap to the wrong control. Where pills can wrap onto a second row, the row gap keeps the areas apart.
- T-4 **Text fields** (D-4): inputs, selects and textareas keep a computed font size of at least 16 px and their 44 px height on touch, with one exception:
- T-5 **Chat message field** (D-6): on a tablet the message field uses the mouse font size (14 px). So that iOS Safari does not zoom the page when the field is focused, the page's viewport setting gets `maximum-scale=1` on iOS and iPadOS only (set at runtime from the same place that writes `data-input`; pinch zoom stays available there, and no other platform loses zoom). The phone keeps 16 px.
- T-6 **Chat send button** (D-5): send and stop are aligned to the bottom of the field row at every width and input kind; with a one-line field they look as today, with a field of several lines they stay beside the last line.
- T-7 **Chat user bubble** (D-7): corner radius 10 px (from the current value), every width, light and dark.
- T-8 **Connect line** (D-8): the line under the Remote Control switch and its "Connect now" action use the card's small text size (12 px) on a tablet; "Connect now" keeps a 44 px touch area in height.
- T-9 **Browser tests measure the touch area.** Specs that assert a painted box of 44 px at tablet width on touch (`117b-task-detail-rotation`, `118-inbox-devices`, and `112-touch-foundations`, `116b-board-touch-sizes` where affected) assert the touch area instead (control box united with its `::before`/`::after` area); their titles and tags stay.
- T-10 **Proof.** The `tablet-touch` Playwright project gets a spec that measures, per control family, painted height, font size and touch area at 820 px, and proves at 390 px that Board and a task page are unchanged. Test data makes the Inbox pills and the info panel's output rows render.
- T-11 **Docs.** Convention note (`conventions.md` § Convention Updates): the tablet rule and where it lives; guard note for the 16 px floor of text fields and its one exception.

## Out of scope

- Phone layout, desktop layout.
- Fonts of text fields other than the chat's message field.
- The Board/List switch in the header and the watcher wizard (left as today in the draft).
- Org pages beyond what the shared classes carry.

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.38 (two criteria change: title bar tools are 36 px painted on a tablet with a 44 px touch area; the 44 px touch area gets the file tree exception; new criteria for the tablet rule), FR-01.86 (new criteria: message field font on a tablet, send button position, bubble corners, connect line).

## Affected Boundaries

n/a: styles and one viewport attribute; no serialized format.

## Verification

Client vitest; `tablet-touch` Playwright project; the changed touch specs; visual delivery review with tablet states added to desktop and phone; before/after pictures. Device check by the operator on a real iPad: focusing the message field must not zoom the page (Chromium cannot show this).

## Risks

- iOS focus zoom: `maximum-scale=1` is the known remedy and cannot be proven in Chromium; if it fails on the device the message field goes back to 16 px (one rule).
- Visual regression baselines (Linux only) shift for tablet states if any exist; phone and desktop baselines must not move.
- Smaller painted controls with invisible areas: overlap of areas in dense rows is the failure to look for.
