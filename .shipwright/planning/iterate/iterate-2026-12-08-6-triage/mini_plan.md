# Mini-plan: Triage on phone, tablet and desktop

1. Rows: build the Triage row on the shared list row of the Inbox (hover and
   focus buttons with a mouse, three-dot menu and swipe on touch). The swipe only
   reveals buttons; Dismiss, Snooze, Promote and Edit open a form and send nothing
   by themselves. A mouse row narrower than 68rem shows the three dots.
2. Action forms: one page-level host shows the requested form, so a rebuilt or
   removed row cannot take it along. Phone: bottom sheets. Tablet: centred dialog,
   Snooze as a popover at the button. Desktop popovers on the rows stay.
3. Double send: every triage write carries a mutation key per project; a hook
   reads the mutation cache for the one item, so a rebuilt form stays disabled.
4. Details: the shared details frame of the Inbox (side panel on desktop and a
   sideways tablet, bottom sheet otherwise). With a referenced file open it stays
   the wide dialog with the file column. The reason is page-held state; the edit
   form keeps its fields in the existing draft store so turning a tablet keeps them.
5. Header and summary: shared pill row that scrolls on phone and tablet; severity
   key inline while it fits (measured), else a question-mark button; a phone has
   the project picker as title and one View and filters sheet.
6. Tests: unit tests for the row actions and the dismiss form; a Playwright spec
   at 390, 820, 1180 touch and 1440 mouse; older Triage specs updated to the row
   layout with the reason written beside each change.

No server route, no API field, no new dependency.
