# Ship's Log and Projects as an app: one logbook grid, grade details in place

Run: iterate-2026-12-08-8-shipslog-projects (campaign mobile-app, unit 8). FR-01.38.

## Decision

- The logbook is one grid with fixed tracks, so every cell of a column shares one left edge. A container query
  puts each entry on two lines below 720px of card width (not 760px: the card is about 736px wide at 1440 and
  would wrap there).
- The grade card is closed by default. "Why an A?" opens the details inside the card; the full control record is
  one button further.
- Header search filters the iterate specs already loaded. No new request and no new server field.
- Removing a project asks in the app's own dialog (a sheet on a phone) and says that the tasks go too. The
  pending and failed state is kept per project.
- `FormDialog` takes `describedBy`: left out, Radix keeps linking the header's description; `null` means none.

## Intended desktop changes

Both follow the prototype and are changes a desktop user sees:

- The Ship's Log title bar has a back arrow to Projects.
- The project colour dot is gone from the Ship's Log title.

"New" and "Plan it" are both primary (teal) on purpose: the prototype (`js/screens/log.js`) shows both as primary.

## Not built, and deviations from the prototype

- A dimension shows OK / Warning / Failing, not a percentage: the value is a verdict, not a measurement.
- The CI security sentence of the prototype has no structured field behind it.
- A grade B badge stays amber; the density toggle stays in the phone header of Projects; the document lists are
  height-capped; the header search keeps the shell's bordered button.

## Internal plan reviews

Architecture (internal and external): approve. Plan (external): both revise, plan (internal): 7 findings.

| Finding | Disposition |
|---|---|
| Remove guard stuck after a failure | accepted-and-fixed |
| Retry after a failed launch creates a second task | accepted-and-fixed |
| Nested buttons inside the clickable project card | rejected-with-reason: existing structure, keyboard navigation depends on it; the Enter leak is fixed |
| Phone search has no visible effect | accepted-and-fixed (scrolls to the results) |
| Dimension state by colour only | accepted-and-fixed |
| Narrow title column | rejected-with-reason: follows the prototype |
| Enter during input-method composition | accepted-and-fixed |

## External-Code-Review-Findings

| Finding | Disposition |
|---|---|
| "Open board" no longer primary on desktop | rejected-with-reason: the signed-off prototype shows it secondary |
| Reopened remove dialog silent during a slow delete | accepted-and-fixed |
| Slow-delete test did not cover a second project | accepted-and-fixed |
| Phone spec did not exercise every action or the sheet targets | accepted-and-fixed |
| Retry cache keyed on the brief text | rejected-with-reason: an edited brief is a new intent |
| 404 filter too wide | accepted-and-fixed |
| Scroll misses a late document list | accepted-and-fixed |
| Trend bars clipped below 40 | accepted-and-fixed |
| Desktop gallery capped at three columns | rejected-with-reason: the prototype's layout, under "Projects: general improvements" |

## Cascade

Spec review: PASS. Code review: 6 findings, all fixed. Doubt review: 3 doubts; the description link of four
existing dialogs and the phone sheet gap fixed, the edited-brief case accepted.

## Self-Review

Eight items, none failed (`self-review-payload.json` in the run folder).

## Confidence Calibration

No serialized format changed. Probes in a real browser and in tests:

1. Column edges and overflow at 1440, 820 and 390: found an overflow at 390, fixed.
2. Dialog descriptions of existing dialogs after the `FormDialog` change: found a lost link, fixed.
3. Tap targets inside both phone sheets: no finding.
4. Screenshots at four sizes against the prototype: no layout defect found.

Not probed: a real iOS or Android keyboard over the sheets (needs a device). Visual review: the campaign
coordinator runs it.
