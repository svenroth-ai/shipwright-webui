# Iterate Spec: org-ui-fixes

- **Run ID:** iterate-2026-12-07-org-ui-fixes
- **Type:** change (three UI defects)
- **Complexity:** medium (classifier said small; Repo Scout raised it: one control changes its place and its
  interaction across three layouts, plus a repo-wide stylesheet guard)
- **Status:** implemented
- **Source:** `Spec/prototype-app/briefs/org-ui-fixes.md` (signed-off brief; prototype read only)

## Goal
Fix three broken things: the assistant page loses its styles on a direct load, the Org header buttons are
unreadable, and "Watched by" sits loose on the photo. No redesign beyond that.

## Acceptance Criteria
- [x] A direct load of `/org/assistants/<id>` renders `.ships-log .sheet-h` / `.logentry` with the same computed
      padding as after visiting a Ship's Log.
- [x] A guard test fails when any lazy route (or lazy part) uses a class anchored in a route-scoped stylesheet
      that neither its own static import graph nor the page loading it imports.
- [x] "Activity", "Last night" and "New assistant" on `/org` have a text contrast of at least 4.5:1 against what
      is behind them, measured in the browser.
- [x] At widths >= 600px "Watched by" is a chip in the Mission | Files & Terminal tab row next to Shiplog
      ("Watched by nobody" / "Watched by <name>") that opens a menu of choices; "Watched by" is no longer mounted
      between the header and the tabs (the launch-failure row stays).
- [x] Below 600px the chip is in the Info view and not in the tab row.
- [x] Choosing and stopping ("Nobody") a watcher work by mouse, touch and keyboard.
- [x] Stage hints, the read-error text and the change-error texts are unchanged; without Leadwright nothing is
      rendered.

## Spec Impact
- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.71 (assistant page layout on direct load, Org header readability, place and form of
  "Watched by")
- **REMOVE:** none

## Out of Scope
- Any redesign of Org, assistant page or Task Detail (belongs to the mobile-app campaign).
- Server routes, `watchApi`, Leadwright.

## Design Notes
- Prototype: `Spec/prototype-app/js/screens/task-menu.js` (`M.watched`), `task.js` lines 133, 140-141.
- The chip uses the Shiplog link's own light surface so it is readable on the photo.
- The menu is the shared `components/common/Sheet.tsx` (bottom sheet on a phone, anchored popover wider).
- The menu is one tap per choice (prototype). The stage hints move into the menu, listed once per stage
  present, so they are still readable BEFORE a choice is made.
- Org header: `actionsClassName="chrome-dark-controls"`, the treatment `TaskBoardPage` uses.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** right causes; settle the two breakpoint systems, the existing tab-row test and the error placement.
- **Findings:** two breakpoint systems (medium, fix: both gates read `useWidthClass`); tab-row test without
  QueryClient (medium, fix); error placement in a one-line row (medium, fix: dismissible box under the chip, read
  error keeps its text on a solid surface); guard "global" definition (low, fix: entry graph + @import closure);
  parse CSS with a real parser (low, decline: the selector subset used here is covered by the positive control);
  AC wording about the failure row (low, fix); `aria-pressed` (low, fix: `aria-current`; no second change while
  one runs); long names at 600px (low, fix: truncate + title); hidden Info panel state (low, fix: state lives in
  the shared query/mutation cache).
- **Known limitations:** none
- **Status:** 8 fixed, 0 disclosed, 1 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** build the guard, keep it narrow, with a self-test; name the leaked-style direction as out of scope.
- **Findings:** middle option "import in the second consumer" (medium, fix: that is what is built); analyzer cost
  (medium, fix: string literals + first class per selector, one reasoned exception, known-bad self-test);
  reverse leak and run-time class names not caught (medium, disclose); chip needs browser coverage (low, fix).
- **Known limitations:** the guard does not catch the reverse leak (a loaded sheet restyling a later page) or
  class names assembled at run time.
- **Status:** 3 fixed, 1 disclosed, 0 declined

## External Plan Review (glm, openai)
- Both `revise`. Fixed: global-class exemption would have hidden the original defect (openai); watcher state lost
  on a layout change (openai, high: state moved to the mutation cache, browser test at 599/600px); focus and
  keyboard path (browser test); chip contrast measured. Declined: failed re-read reusing the change alert (the
  read error keeps today's own text).

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-org-ui-fixes/architecture_brief.md`
- **Verdicts:** glm=revise · openai=reject
- **Smallest thing that would do (per reviewers):** fix the page and cover the direct load with a browser test,
  without a repo-wide guard.
- **Findings:** guard is disproportionate (openai: rejected-with-reason below); prefer a browser test (glm:
  accepted additionally, the direct-load browser test is built).
- **Reconciliation:** the signed-off brief explicitly orders "check every other lazy route for the same pattern
  and add a guard test", so the existence of the guard is already the operator's decision and was not asked
  again. It is kept narrow. It also paid for itself in this run: it found a second instance (the step dots of the
  assistant edit dialog on a direct load) that a browser test of the one page would not have found.

## Code Review Cascade
- **spec-reviewer:** PASS. Warning noted: the closed chip no longer shows the watcher's stage (it is in the menu),
  so the changed criterion of FR-01.71 promises less than before. Intended by the signed-off prototype.
- **code-reviewer:** 4 findings, all fixed (contrast measure blends translucent layers and hover is asserted to
  differ; error cache time 30 s; guard checks a part once per inherited set; clearing split from focus).
- **external code review:** openai `revise`, glm `approve`. Fixed: a global rule no longer exempts a class from the
  guard. Declined: a lazy part inheriting its page's stylesheets is correct at run time (criterion reworded);
  error box over Shiplog (it opens below the row); screenshot wait (already awaited); old test ids (no caller).
- **doubt-reviewer:** 1 medium fixed (a failed re-read no longer hides the change error). Accepted: a moved error
  expires after 30 s; resizing across 600px with the menu open closes it; the finished-list dialog on the
  assistant page has the same gap as after a Ship's Log visit.

## Affected Boundaries
n/a: no serialized format changes; the watch API calls are unchanged.

## Verification (medium+)
- **Surface:** web
- **Runner command:** Playwright spec `client/e2e/flows/114-org-ui-fixes.spec.ts` on the isolated stack
- **Evidence path:** `.shipwright/runs/iterate-2026-12-07-org-ui-fixes/`

## Confidence Calibration
- **Boundaries touched:** none
- **Empirical probes run:** browser spec on the production build (direct load against load after a Ship's Log;
  composited contrast at rest and hovered; 599/600px); guard run with the assistant imports stripped (finds the
  defect) and without the global exemption (one false alarm, now a reasoned exception); visual review of ten
  screenshots against prototype and mockup.
- **Test Completeness Ledger:**

| # | Behavior | Disposition | Evidence |
|---|---|---|---|
| 1 | Assistant page styled on a direct load | tested | e2e 114 direct-load test |
| 2 | A lazy page or part missing a stylesheet fails the build | tested | lazy-route-stylesheets.test.ts (both tests) |
| 3 | Org title bar buttons at 4.5:1, also hovered | tested | e2e 114 contrast test; OrgPage.test.tsx |
| 4 | Chip in the tab row from 600px, in Info below | tested | WatchedByControl.placement.test.tsx; e2e 114 boundary test |
| 5 | Choose and stop by mouse, touch, keyboard | tested | e2e 114 desktop and phone tests |
| 6 | Stage hints and error texts, nothing without Leadwright | tested | WatchedByControl.test.tsx; e2e 114 |
| 7 | Change error survives a move and a failed re-read | tested | WatchedByControl.test.tsx |

- **Confidence-pattern check:** the two weak spots found by review (contrast measured wrongly, error lost on a
  failed re-read) were both paths a green run did not exercise; both now have an assertion that exercises them.
