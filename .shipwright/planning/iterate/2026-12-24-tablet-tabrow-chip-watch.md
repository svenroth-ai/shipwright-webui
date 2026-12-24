# Tablet: no project pill on the task page, Watched by as high as Shiplog

Run: iterate-2026-12-24-tablet-tabrow-chip-watch. Intent: change. Complexity: small. Spec impact: modify (FR-01.38).

## Why
Reported by the operator on 24 December 2026 with an iPad screenshot: a pill with a folder icon and the project name stands in the row with the tabs, which the desktop does not have, and the Watched by pill beside the Shiplog link is visibly larger than it.

## Findings
- The pill is the project chip (it moves the task to another project). The desktop shows the project in the breadcrumb and moves a task from the task menu ("Move to project..."). The tablet header has no breadcrumb, so the chip was placed in the tab row (wide layout) and in the header (four-tab layout).
- The tablet density rule draws the Shiplog link and the project chip small; the Watched by chip is missing from that rule and keeps its 44 pixel height.

## What changes
1. Wide tablet layout: the tab row carries no project chip.
2. Four-tab tablet layout: the header carries no project chip (operator confirmed the changed criterion on 24 December 2026). "Move to project..." in the task menu stays the way to move a task; its popover keeps opening from the menu.
3. Touch tablet: the Watched by chip is drawn 32 pixels high like the Shiplog link, in the tab row and in the Info tab of the four-tab layout; its touch area stays 44 pixels through the existing halo.

## What does not change
Desktop, phone (project and Watched by stay in the Info tab), the task menu, the server.

## Review
Spec review and code review passed in two rounds (pins 4eda29a3f and 15b3416a5). Seven low findings of round 1 fixed. Accepted in writing from round 2: the file comment and the title of the test in 126-tablet-header-and-pills.spec.ts still say the header carries the project; the title of a tagged test is not renamed (traceability reads it), and the assertion in the test says the opposite plainly.

## Confidence Calibration
- **Boundaries touched:** none.
- **Empirical probes run:** real tablet screenshots at 820x1180 and 1180x820 with a touch pointer (no project pill in either; Watched by as high as Shiplog); browser gate on chromium, mobile-chromium and tablet-touch: 31 run, 0 failed, 1 skipped; full unit run in WSL: server 8839 passed of 8895 (rest skipped), 0 failed; client 7355 of 7355.
- **Test Completeness Ledger:** 3 behaviours, all tested: no project pill in the four-tab header and the task menu still moves a task (126-tablet-header-and-pills.spec.ts, MissionTopRow.tablet.test.tsx); no project pill in the wide tab row (tablet-density.spec.ts); Watched by 32 px with a 44 px touch area in the tab row and in the Info tab (tablet-density.spec.ts). 0 untested.
- **Confidence-pattern check:** depth: unit tests on both layouts plus a browser test measuring the drawn heights and the touch area; breadth: wide and four-tab tablet, desktop and phone unchanged.
