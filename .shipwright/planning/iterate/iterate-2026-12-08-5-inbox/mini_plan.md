# Mini-plan: inbox (campaign unit 5)

## Approach
- One shared row frame for all Inbox entry kinds. Mouse: a fixed button zone, hidden until hover or keyboard focus (container query: a narrow row shows a three-dot button instead). Touch: a three-dot button and a sideways swipe offering the same actions; a swipe only reveals buttons and never runs one.
- Details: one frame component. Expanded width, or medium width in landscape: a side panel (portal into an aside next to the list), Escape closes and focus returns to the row. Otherwise: the existing bottom sheet.
- Which entry is open lives in a page-level selection context; typed text (decline reason, lead question answer, snooze day) lives in a per-query-client draft store so it survives the panel/sheet remount when a device is turned.
- Decline always asks for a reason (limit 2000). Decision logic moves into one hook used by row, menu, swipe and details.
- New reminder uses the existing form sheet on touch. Styles in two plain CSS files.

## Alternative approach considered
Keep dialogs and restyle with CSS only. Rejected: the unit requires a panel beside the list and the same actions on touch.

## Tests
Unit tests per device class; a browser spec at 390, 820, 1180 and 1440 (overflow, tap targets, text size, panel alignment, contrast, no request on swipe); replaced browser specs updated with a reason.

## Risks
Draft text surviving an item that changed server-side; two open overlays (row dialog and detail); focus return when the row left the list after a decision.
