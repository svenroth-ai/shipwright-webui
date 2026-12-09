# Mini-plan: org (campaign unit 7)

## Approach
- One shared panel look (dark panel, light cards with hairline rows) in a new plain stylesheet, used by the Org page, the assistant page, the Last night page and the new-assistant wizard.
- Reuse the shared elements instead of new ones: PageHead with its back arrow, SegmentedControl (new manual-activation and disabled options, because the stage choice writes at once), the small secondary button, the primary button, FormDialog (sheet on a phone, centred dialog wider), the Inbox row card with its details panel.
- The Org page's reading dialogs (documents, audit log, activity, waiting decisions) get one small shell on top of FormDialog.
- Client only. No server route, API field or data change.

## Alternative approach considered
Restyle with CSS only and keep the hand-built controls and dialogs. Rejected: the unit asks for the same components, a sheet on the phone and the Inbox row on the assistant page.

## Tests
Existing unit tests (a few updated where the element changed), a browser spec at 390, 820, 1180 and 1440 (overflow, tap targets, text size, equal panel widths, no white card on the photo, stage control, sheets), the existing Org browser specs.

## Risks
A write sent by an arrow key on the stage control; typed input lost when a device is turned while a dialog is open; a detail panel taking width on the assistant page; white text on a white card on the photo background.
