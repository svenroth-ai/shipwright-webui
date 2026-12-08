# Task Detail: one tree, three layouts

Run-ID: iterate-2026-12-08-3-task-detail. Requirement: FR-01.38.

## Decision

- Phone shows Mission, Terminal, Files and Info. The four tabs are a view on the
  existing state (Mission or Files and Terminal, plus the compact pane, plus an
  Info flag), so every "show the terminal" path keeps working.
- All panes stay mounted. A tab switch only changes what is visible, so the
  terminal socket is never closed by it.
- Tablet keeps three columns with fixed widths (220 and 280 px). The column plan
  is computed from the measured width of the pane row: files move into the right
  column when the middle would be under 480 px, and the right column starts
  closed when that is still not enough.
- A Ship's Log link carries `pane=mission`. It shows Mission without changing the
  saved tab.

## Rejected

- A separate phone page component: it would mount a second terminal.
- Reusing the prototype's tabbed tablet layout: the unit text keeps three columns.

## Architecture review

External: both reviewers approved. Internal architecture reviewer: no reject; its
point on measuring the container width was already so.

## Plan review

Internal: state carried from one task to the next, measurement timing and the
reset on rotation were fixed. The saved tab redirect for a hidden Mission tab is
existing behaviour; touch from 600 px counts as tablet by the campaign brief.

External (both asked for a revision): a hidden terminal is covered by the existing
re-measure guard; the narrowing at 820 px was later removed (see the visual review
changes below).

## Code review

Internal spec review passed; code and doubt review findings were fixed or
accepted as low. External code review findings were all rejected with a reason:

| Finding | Why rejected |
|---|---|
| Mission tab hidden for some tasks | existing rule |
| Terminal under 480 px with the column open | later changed to an overlay |
| "Watched by" missing on the phone | rendered in Info, spec 114 passes |
| Terminal socket only tested with mocks | spec 117 uses the real socket |
| Tablet drag not guarded | the handler does guard it |
| Radio semantics on tabs | the shared segmented control |
| Sheet closes on the debug toggle | intended |
| Query stripped from the link | same as the terminal link |
| Initial value of the Mission side fit | correct default |

Open, both low: the right splitter announces the desktop width on a tablet; the
Mission column choice may reset on a pinch zoom (needs a device check).

## Changes from the visual review

- The tablet right column, opened where there is no room beside the terminal,
  lies over the terminal instead of narrowing it. This replaces the earlier
  reading ("narrows the terminal below 480 px").
- The two key rows apply to every touch screen; a screen up to 500 px high keeps
  one scrolling row.
- The phone task page has a plain ground instead of the photo.

External code review of this delta (both: revise): overlay tests added in the
unit and browser suites. Rejected: "overlay renders at zero width" (the library
sizes by flex, the browser test measures 280 px); the key grid on a mouse (the
bar renders on touch only); the fixed notice offsets (commented, covered by the
browser test).

## Self-review

Spec compliance, error handling, security, test quality, performance, naming,
structure and affected boundaries: all pass.

## Confidence calibration

Boundary: the `?pane=mission` link, built and parsed. Probe 1: round trip with
five ids including spaces and reserved characters, and no cross-talk with the
terminal link: no finding. Probe 2: empty, wrong case, CRLF, encoded and combined
queries: no finding. Not probed: Safari pinch zoom and the on-screen keyboard on
real devices.
