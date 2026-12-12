# Shared surfaces for responsive pages and sheets

Status: implemented. Campaign `mobile-app-polish`, unit 3. Run `iterate-2026-12-12-3-pages-sheets-states`.

## Decision and scope

Reuse the existing sheets, controls and swipe row. One opaque panel serves settled Inbox and Triage empty states. Phone settings and utility pages use a solid reading ground; wider More retains the photo. Keep the double footer, control arrangement, actions, routes, and API unchanged. The previous touch-target and footer rules (ADR-208 and ADR-333) and the Inbox row/dialog split (ADR-444) still apply. No API, schema, backend, dependency, or persistence changes.

## Acceptance checks

- [x] Empty Inbox and Triage, solid phone Settings and sections, Diagnostics and More: `mobile-app-pages-surfaces.spec.ts`; independent visual review.
- [x] Named phone forms, handle, labels and paired footer geometry: `mobile-app-form-footers.spec.ts`; independent visual review.
- [x] Creation dialog contrast, keyboard focus, forced colors and touch targets: `mobile-app-dialog-contrast.spec.ts`; independent visual review.
- [x] Phone swipe visible fraction through release and compact resize, reachable actions, no release effect: `mobile-app-inbox-swipe.spec.ts` and `118-inbox-devices.spec.ts`.
- [x] Board labels and placeholders, unnumbered pending counts and wider Board-current cue: `mobile-app-pages-surfaces.spec.ts`.
- [x] English editor and invalid source, project swatch, More backdrop and CLI link: editor browser and unit tests, phone forms and surfaces tests, independent visual review.

## Confidence calibration

Boundaries: browser geometry, keyboard/forced-colors rendering, scroll and focus, swipe and resize, editor command and validation behavior. No new external read or write contract. In the 820 px journey, the header alternated between two heights at one width; ignoring equal-width resize observations still permits a fresh fit when the width changes. At 390 to 320 px, old swipe geometry left only 42 px visible after resize; observe both row and open action strip and check the visible fraction after they settle. Await More image decoding before evaluating its photo.

The per-run test-results entry supplies the behavior ledger and final counts. A physical swipe followed directly by a finger tap was not tested. Chromium also suppressed the injected tap after drag on a static control outside the app; the suite therefore checks the drag and release geometry and trial hit-testing separately from action clicks. The visual receipt binds reviewed images to application source, not native iOS browser chrome. The tablet header redesign and Apple compositor investigation remain outside this unit.

## Code review disposition

The final application review returned GLM `revise` and Opus `approve`; preserve both original verdicts. The compact-only swipe cap matches the frozen phone-only acceptance criterion. The reviewer handout's shortened line did not restate that qualifier; it did not extend the criterion to tablets. No tablets were recapped. The Inbox icon inherits the panel's light foreground; its translucent white chip is on the dark panel, and the old compact card rule still serves offline, late-source and Triage loading states. Triage's filtered Clear button inherits light text and uses the panel's light `--ink` on hover, not an accent token. Filtered contrast was checked from the cascade; the automated computed-contrast assertion covers the settled empty message, not the filtered button.

The seven existing Task Detail badge names are unchanged; Board filters call the same label function. The shortened Start iterate label preserves its click and pending state and has no old exact-label test callers. No test references remain for the replaced German labels. Sidebar callers supply simple absolute paths. The actual arrow-key selection/focus behavior is intentionally exercised. The no-observer branch retains the former per-render measurement. Pending headers already omit numbers; the new test demonstrates it on the phone. The CLI warning is present in the narrow More fixture and independently reviewed; an additional long raw-version stress case is optional. No release branch calls an action, and the browser also checks dialog, route and write effects. Both Autonomy glyphs were visually checked; only the Autonomous regression has the new geometry assertion. The table test supplement uses real editor commands; it checks role wiring and resulting size, not every possible inserted position.
