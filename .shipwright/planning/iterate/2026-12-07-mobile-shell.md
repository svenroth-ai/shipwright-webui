# Iterate Spec: mobile-shell

- **Run ID:** iterate-2026-12-07-mobile-shell
- **Type:** feature
- **Complexity:** medium (brief: one iterate, foundation of the mobile-app campaign)
- **Status:** implemented

## Goal
The shell (navigation, header, overlays) behaves like a native app on phone and tablet and stays as it
is on a desktop with a mouse. Screens inside keep working; the campaign restyles them later.

## Acceptance Criteria
- [x] AC1 At 390x844 touch the bottom tab bar (Board, Inbox, Triage, Projects, More) is visible on those five
      screens, each tab navigates, the active tab has `aria-current="page"`, the bar is a `nav`.
- [x] AC2 The More page lists Org (when leads exist), Diagnostics, Settings and the command search.
- [x] AC3 The last element of every tab-screen scroller is fully above the bar (the bar is a layout row, not an overlay).
- [x] AC4 At 820x1180 and 1180x820 touch the navigation is an icon rail; its toggle opens the sidebar and the
      choice survives a navigation (session).
- [x] AC5 At 1440x900 mouse the sidebar shows as before; `Org` is the entry after `Projects`.
- [x] AC6 Board and Triage have a header search icon at the same x/y at 390, 820 and 1440 px; it opens a focused
      field in the header; Escape clears and closes it.
- [x] AC7 From 600 to 1440 px in 20 px steps, one project selected, no two board header controls overlap.
- [x] AC8 On a phone the command palette and the task card action menu open as a bottom sheet; the page behind
      is not interactive; Escape and swipe down close it.
- [x] AC9 In shell elements on touch: text >= 12 px, targets >= 44x44, inputs >= 16 px.
- [x] AC10 Under touch emulation xterm's helper textarea has the same box as without it.
- [x] AC11 Shared `SegmentedControl` and undo toast exist with unit tests (consumers are campaign units).

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl` (mode auto).

## Spec Impact
- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.38 (responsive layout: shell on phone/tablet)
- **REMOVE:** none (the phone overlay drawer is replaced inside FR-01.38)

## Out of Scope
Restyling screen bodies; PWA; page transitions; Markdown editor; wiring search into other screens.

## Design Notes
Reference: signed-off prototype (`Spec/prototype-app`: shell.js, sheet.js, shell.css, overlays.css).
Deviations, with reason:
- Search icon is the RIGHT-MOST header control (prototype: first of the right group), because AC6 requires
  the same position on Board and Triage, whose other controls differ in width.
- The brief says desktop baselines change only in navigation order, but its scope also requires the search
  icon at 1440 px. The specific requirement wins: board/triage baselines change for the search control too.
- Header overflow: fit levels (drop primary label, view labels icon-only, narrow project picker), then the
  tool group moves to a second row. Title and primary actions stay on one centre line.

- AC8: the action menu used as proof is the board task card's menu. The draft said "project card", which has no menu.

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| SidebarNav rail toggle | SidebarNav on next mount | sessionStorage boolean `shipwright:nav-rail-expanded` |

## Confidence Calibration
- **Boundaries touched:** sessionStorage rail choice
- **Empirical probes run:** screenshots at 390, 820, 1000 and 1440 px (found three layout faults no test reported); rail choice
  written, navigated, re-read in a real browser; terminal test run with the touch.css exception removed (fails with 44x44, as intended).
- **Test Completeness Ledger:** in the F5 block of this run; every AC has a unit or browser test.
- **Confidence-pattern check:** not verifiable here and left to the owner's device test: iOS Safari keyboard behaviour on the header
  search and command sheet, the swipe feel, and safe areas on real hardware.

## Verification (medium+)
- **Surface:** web
- **Runner command:** `node e2e/isolated-stack.mjs` Playwright run of `e2e/flows/113-mobile-shell.spec.ts` (from `client/`)
- **Evidence path:** `client/e2e-results.json`

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Plan covers the brief; settle the second breakpoint source, the phone project picker and the triage search threshold.
- **Findings:** breakpoints (medium, fix: shell + board header read useWidthClass; TaskDetail/Mission/wizard keep 768/1024) · phone project picker (medium, fix: in header lead) · triage search threshold (medium, fix: icon always, filter guard removed) · BoardFilterToolbar binding (low, fix) · sheet drag vs scroll (low, fix: drag only on handle/header)
- **Known limitations:** screen internals (TaskDetail, Mission, wizard) stay on the 768/1024 hooks; campaign work.
- **Status:** 5 fixed

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** low
- **Summary:** Extending shared components with opt-in is the smallest option.
- **Findings:** hybrid/large touch devices (medium, fix: documented - `pointer: coarse` is the primary pointer and, per the brief, any touch device gets the rail by default; followed live) · fit-level flicker (low, fix: recomputed from level 0 on container width only) · swipe vs scroll and reduced motion (low, fix)
- **Known limitations:** none
- **Status:** 3 fixed

## External Plan Review
- **Verdicts:** glm=approve, openai=revise. All findings integrated: navigation matrix (compact: tab bar; medium any input: rail; expanded touch: rail; expanded mouse: sidebar), tab bar stays on every phone route except task detail (which has a back arrow), debounce cancelled on clear/unmount, More reuses the sidebar's Org/standalone gating, desktop palette and menu keep their primitives (phone-only sheet).

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-mobile-shell/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** AC11 components without consumer (low, rejected: the brief orders them for the campaign) · fit-level order should be written down (low, accepted: documented in the hook + test)
- **Reconciliation:** the global-header alternative stays rejected.
