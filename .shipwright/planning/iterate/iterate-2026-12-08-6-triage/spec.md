# Sub-Iterate: 6 — Triage

Complexity: medium

## Scope

Slug `triage`. depends_on: 5. Requirement FR-01.38 (FOLD).

Prototype: `js/screens/triage*.js`, `css/screens/triage.css`,
`css/desk-panel.css`. Same row look, panel and sheet rules as the Inbox, using
its primitives. One row of scrollable status pills instead of four tiles on
phone and tablet, legend behind a `?` button where the row is full, header
search through the shell API, the real actions (Fix now opening the prefilled
New Task dialog, Promote, Snooze, Dismiss with reason, Resolve, quick edit);
their dialogs and popovers use the shell sheet on touch. Baselines: triage.png.


## Acceptance Criteria

- [ ] Row actions behave as in the Inbox (hover and focus with a mouse; `...` and swipe on touch; no request from a swipe alone).
- [ ] The detail panel's top equals the list's top within 1 px at 1180 and 1440; Escape closes it and focus returns to the row.
- [ ] Fix now opens the New Task dialog prefilled and never a terminal.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Carried from unit 5 reviews

- Unit 5 added `client/src/styles/touch-type.css` and already set the Triage text sizes on
  touch (lane head 17, row titles and tiles 16, secondary 13). Start from these sizes.
- Run the Triage E2E specs again; `triage-polish-r3` and `triage-restyle` have 5 cases that
  expect the old card look (not verified on main).
