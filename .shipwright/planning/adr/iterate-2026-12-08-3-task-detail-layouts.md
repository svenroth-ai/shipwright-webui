# Task Detail: one tree, three layouts

Run-ID: iterate-2026-12-08-3-task-detail. Requirement: FR-01.38.

## Decision

- Phone shows Mission, Terminal, Files and Info. The four tabs are a view on the
  existing state (Mission or Files and Terminal, plus the compact pane, plus an
  Info flag), so every "show the terminal" path keeps working.
- All panes stay mounted. A tab switch only changes what is visible, so the
  terminal socket is never closed by it.
- A landscape tablet keeps columns with fixed widths (220 and 280 px): files move
  into the right column when the middle would be under 480 px.
- An upright tablet, and any tablet too narrow for two columns, uses the phone
  layout (operator decision of 8 December 2026). The choice is made from the
  layout viewport; upright holds while only the height shrinks, so the soft
  keyboard does not flip it.
- A Ship's Log link carries `pane=mission`. It shows Mission without changing the
  saved tab.

## Rejected

- A separate phone page component: it would mount a second terminal.
- Reusing the prototype's tabbed tablet layout: the operator chose the phone layout.
- A collapsed or overlaid right column on an upright tablet: built first,
  rejected by the operator.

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

## Changes from the visual reviews and the operator decisions

- The tabs are the shared segmented control in a dark tone, part of the title bar.
- The status sits on the title row (a dot on a phone, the word kept for screen
  readers). Grade, Tests and Serves sit under the title on a landscape tablet and
  in Info in the phone layout. The tablet header has no breadcrumb and no meta
  line; the project chip moved to the tab row.
- Only the sheet (phone and upright tablet) follows the prototype's order and
  icons, with one divider and Delete last; the dropdown stays as it was.
- The markdown editor is hosted by the page (`EditorHost`), and Mission renders
  one tree for every layout and stays mounted on touch, so turning a tablet or
  switching tabs loses no document and no unsaved text.
- A tablet from 1024 px keeps the meta line under the title; the desktop keeps
  its Info ground and files footer.
- Light tab controls on touch and narrow windows have no accent underline and use
  the shared control's colours.
- The two key rows apply to every touch screen; a screen up to 500 px high keeps
  one scrolling row. The phone task page has a plain ground instead of the photo.

Not followed, listed for the operator: the terminal key border stays white (an
earlier legibility decision), the prototype's connection line above the terminal
does not exist in the app, and chips, sheet title and state labels keep the looks
they have elsewhere.

## Self-review

Spec compliance, error handling, security, test quality, performance, naming,
structure and affected boundaries: all pass.

## Confidence calibration

Boundary: the `?pane=mission` link, built and parsed. Probe 1: round trip with
five ids including spaces and reserved characters, and no cross-talk with the
terminal link: no finding. Probe 2: empty, wrong case, CRLF, encoded and combined
queries: no finding. Not probed: Safari pinch zoom and the on-screen keyboard on
real devices.
