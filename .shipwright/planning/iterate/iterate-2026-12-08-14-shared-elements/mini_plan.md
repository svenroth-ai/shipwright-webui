# Mini-plan: shared elements on phone and tablet (FR-01.38)

## Approach
One shared place per element instead of per-screen fixes:

- Two new stylesheets loaded after the component styles: one for buttons, state labels, fields, form sheets and dialogs; one for the app chrome (back arrow, bottom bar, icon rail, phone board header, view toggle). Every rule keys on the root attribute `data-input="touch"` or `data-width="compact"`, so a mouse desktop is untouched.
- Components only gain marker classes or data attributes (button class on dialog footers, chip class and dot colour on the task state badge, state attribute on session state labels).
- Phone board header: the existing split button becomes one plus on compact width; plain Claude and preview become the first entries of its menu; the all-projects phone menu gains a "plain Claude in" step. The header search moves before the actions (same component instances, keyed, so nothing remounts on rotation).
- Touch icon rail: a short name under each icon; the full label stays the accessible name.
- Delete confirmation: mention a running command line only for states that may have one.
- Carried fixes: dialog touch sizes move from the board stylesheet to the touch stylesheet; settings state rules are scoped to the settings card; failed-mail banner keeps its inset; real 44px sizes where tap areas overlapped; forced-colours rule for the chosen segment.

## Alternative considered
A new button/chip/field component library replacing the ad-hoc classes across all screens: rejected because it would rewrite desktop markup, which this unit must not change, and collide with units still in flight.

## Tests
Unit tests for the phone create menu and the delete text; a browser spec at 390 touch, 820 touch and 1440 mouse; existing phone specs updated where they test the replaced header.

## Risks
Broad selectors (field border colour) could draw a frame where none is wanted: focus, invalid, borderless and terminal fields are excluded. Units 2, 4 and 5 are still open and touch the board, buttons and inbox styles; items that depend on them stay open.
