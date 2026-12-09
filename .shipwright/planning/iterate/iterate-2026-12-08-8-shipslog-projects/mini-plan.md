# Mini-plan: Ship's Log and Projects as an app (FR-01.38)

## Approach
Client only; reuse the shell pieces earlier units built (page head with search and back, bottom sheet, form dialog that is a sheet on a phone, segmented control, width and input hooks).

1. Grade card: collapsed by default; the details render inside the card; the existing compliance modal opens from a "Full control record" button. A dimension is shown as OK / Warning / Failing (the data holds a verdict, not a percentage). Trend only with two or more scored snapshots.
2. Logbook: one CSS grid with fixed column widths; every row renders all seven cells, empty ones included; a container query gives two lines when the logbook card is narrower than 720 px (not 760: the card is about 736 px wide at 1440 and would wrap there).
3. Layout: two columns from 1200 px (320 px right column, 392 px from 1440); one page scroller on phone and touch tablet portrait; mouse widths below 1200 keep today's two scrollers. New rules are scoped to a new page class so the assistant page, which shares the old stylesheet, does not change.
4. Title bar: back to Projects, search that filters the iterate specs (replaces the inline field), New (a bottom sheet on a phone), Open board as the secondary button.
5. Projects: one / two / three columns, solid cards, icon-only create button on a phone, a remove dialog of the app instead of window.confirm (half sheet on a phone, centred dialog elsewhere), project settings through the shared form dialog.
6. Fixes found on the way: Enter on a button inside a project card also opened the log; the reset-actions confirm sat below a sheet; the actions upload was not keyboard reachable.

## Tests
Component tests per behaviour; Playwright at 1440 mouse, 820 and 390 touch for column edges, 44 px targets, rotation, remove and settings sheets; visual baselines regenerated for the two screens.

## Alternative considered
A table element or subgrid for the logbook; rejected because rows are buttons and fixed tracks give the same alignment with less markup.

## Risks
Stylesheets shared with the assistant page; nested dialog stacking above sheets; double send of delete and launch (guarded by a ref).
