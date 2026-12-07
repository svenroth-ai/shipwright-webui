# Iterate Spec: touch foundations

- **Run ID:** iterate-2026-12-07-touch-foundations
- **Type:** change
- **Complexity:** medium
- **Status:** implemented
- **Source brief:** `Spec/prototype-app/briefs/touch-foundations.md` (operator checkout, not tracked)

## Goal
The Command Center meets the touch basics on phone and tablet without changing any layout:
no iOS zoom on input focus, no text too small to read, nothing under the notch in landscape,
scrollbars that suit the dark surfaces, and touch targets large enough to hit.

## Acceptance Criteria
- [x] AC1 At 390x844 with touch emulation, on Board, Task detail, Inbox, Triage, Projects, Ship's Log,
      Org, Settings and Diagnostics: no `input`, `select`, `textarea` or editable field has a computed
      font size below 16px.
- [x] AC2 At 390x844 (touch) and 1440x900 (mouse), on the same screens: no visible text node has a
      computed font size below 12px.
- [x] AC3 At 390x844 (touch), on the same screens: no interactive element has a hit area below 44x44px
      (hit area, not drawn size).
- [x] AC4 At 1440x900 with a mouse, input font sizes are the same as before the change.
- [x] AC5 At 844x390 with 47px safe-area insets left and right: no interactive element or text lies
      inside the insets, on the same screens and in an open dialog.
- [x] AC6 A scrolling board column, Inbox list and Triage list have a transparent scrollbar track and a
      semi-transparent thumb.

**Measurement definitions.** Touch = `(pointer: coarse)` (asserted as a precondition in the test).
Hit area = `elementFromPoint` reach from the element's centre. Exempt from AC1-AC3: the xterm tree
(metrics pinned, ADR-097), `sr-only` / `aria-hidden` nodes, links inside a running sentence
(WCAG 2.5.8). Side insets are simulated by overriding `--safe-l` / `--safe-r`; a unit guard asserts
that these tokens are defined from `env()`.

## Spec Impact
- **Classification:** modify
- **ADD** (new FR appended): none
- **MODIFY** (existing FR changed): FR-01.38 (responsive tablet / phone layout) - touch basics added
- **REMOVE:** none

## Out of Scope
- Any layout change, the mobile shell (tab bar, sheets), restyling of screens.
- `client/src/router.tsx`, `client/src/layouts/MainLayout.tsx`, `client/src/main.tsx`,
  `client/vite.config.ts`, `server/**` (changed in parallel by wave 1).

## Design Notes
- Reference: `Spec/prototype-app/` (`css/tokens.css`, `css/polish-b.css`).
- New tokens: `--safe-t/r/b/l`, `--safe-w`, `--sb-thumb*`.
- Type scale loses the 11px step; 12px is the floor. The scale guard enforces it for classes,
  inline styles and stylesheets.

## Affected Boundaries
n/a - presentation only; no serialized format, API or persisted state changes.

## Confidence Calibration
- **Boundaries touched:** none (CSS cascade only).
- **Empirical probes run:** red baseline 8 of 10 measurement tests; screenshots phone, desktop, landscape before and after (found overlapping title-bar controls); `elementFromPoint` ownership over nine screens and an open card menu; repaired size guard found one remaining 11px size.
- **Test Completeness Ledger:** recorded in the run entry (F5/F5c): AC1-AC6 tested by `e2e/flows/112-touch-foundations.spec.ts` and the `src/styles` guards; real iOS Safari is not reachable from this host.
- **Confidence-pattern check:** two reviews found tap-stealing the sweep did not open (menus, popovers); the sweep sees screens in their first state only, so further popups are the residual risk.

## Verification (medium+)
- **Surface:** web
- **Runner command:** `npm run test:e2e:chromium -- e2e/flows/112-touch-foundations.spec.ts` (in `client/`)
- **Evidence path:** `client/e2e-results.json`

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** direction sound; cascade layers, hit-area side effects and measurement method were underspecified.
- **Findings:**
  - input rule layer/specificity (high): fix - unlayered, `!important`, `.text-lg/.text-xl` fields excluded.
  - hit-area pseudo-element side effects (high): fix - `::before` (not `::after`, ViewToggle uses it), zero specificity in `@layer base`, clipped or overlapping targets get a real minimum size; ownership is measured.
  - AC3 not measurable (high): fix - elementFromPoint probe and exemption list above.
  - env() wiring unproven (medium): fix - unit guard on the tokens.
  - shell padding shows a strip beside the content (medium): disclose.
  - terminal exemptions (medium): fix - listed above.
  - guard misses CSS/rem sizes (medium): fix - guard scans stylesheets and rem/em classes.
  - pointer: coarse traps (medium): fix the precondition; decline `any-pointer` - the brief names `pointer: coarse`.
  - scrollbar token (low): fix - surfaces override `--sb-thumb` only.
  - per-dialog caps (low): decline - a role selector would override each dialog's own max-width.
- **Known limitations:** in landscape on a notched phone the side strips take the navigation colour instead of the page photo; hybrid devices reporting a fine pointer keep desktop sizes; real-device Safari behaviour is not covered by the Chromium test.
- **Status:** 7 fixed, 1 disclosed, 2 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** build as proposed; settle pointer query, safe-area test gap, hit-area overlap, desktop cost of the floor.
- **Findings:** viewport-fit (medium): already present in `client/index.html`; query named (medium): fixed; overlap (medium): fixed by the ownership probe; 12px on desktop (medium): intended by the brief, baselines regenerated; Chromium-only scrollbar check (low): disclosed; no options listed (low), no security gap (low): noted.
- **Known limitations:** scrollbar and inset checks run in Chromium only.
- **Status:** 3 fixed, 1 disclosed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-touch-foundations/architecture_brief.md`
- **Verdicts:** glm=approve, openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** guard scope could be heavier than needed (glm, low): rejected - it stays inside the existing type-scale test, no second tool.
- **Reconciliation:** nothing to reconcile.

**External plan review:** glm=approve, openai=revise. Taken: ownership probe for dense rows, safe-area
on overlays and not only widths, token guard. Not taken: `scrollbar-color` only (the brief asks for thin).

## External Code Review - dispositions (glm=revise, openai=revise)
- Size guard regexes carried control characters and matched nothing: fixed; it then found one 11px size, also fixed.
- Wizard bottom sheet lost its side insets to a later shorthand: fixed.
- Probe skipped a target covered by a neighbour and tolerated 43px: fixed.
- Range inputs, editable fields, role=checkbox/radio without a minimum: fixed.
- Desktop field check covered Settings only: fixed (all screens). Scrollbar check not tied to the named lists: fixed.
- Touch precondition asserted once: fixed. Dead `scroll-themed` class: removed.
- Checkbox/radio/range excluded from the 16px rule: kept - they hold no text and do not zoom.
- 16px could shrink a larger field: kept - the only larger field (`text-lg`) is excluded; `max(16px, 1em)` would read the parent size.
- Dialog guard only covers 80-99vw: kept - narrower dialogs fit inside the insets.

## Code Review - dispositions
All eight findings fixed. High: menu and list entries get a real 44px height instead of the overlay (a Delete overlay reached into Close); covered by an E2E over the open card menu.

## Design Note - board title bar on touch
At 44px the board's controls no longer fit one row (they already overlapped before this change). The controls cluster scrolls sideways under a coarse pointer; wrapping was tried and rejected because it took half the height in landscape.
Known limitation: the scroll has no visible cue until the mobile shell redesigns this bar.

## Doubt Review - dispositions
- High (popover buttons took taps from each other) and the in-field buttons, table rows and paint order: fixed.
- File chips in running text: exempt as inline targets (WCAG 2.5.8), like text links. Accepted limitation: they stay small.
- `:has()` for checkbox labels: accepted - Tailwind 4 already requires Safari 16.4, which has it.
