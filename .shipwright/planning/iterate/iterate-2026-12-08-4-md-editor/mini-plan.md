# Mini-plan: Markdown editor on phone and tablet (campaign mobile-app, unit 4)

## Goal
The in-app Markdown editor (also the plain-text editor for an assistant's skill
file) is usable on a phone: full screen, formatting row directly above the soft
keyboard, large Cancel / primary buttons. Tablet: today's dialog with finger
sizes. Desktop: unchanged.

## Approach
1. Layout is CSS only (new stylesheet), keyed on a max-width 599px media query
   (phone), `pointer: coarse` (phone and tablet) and the existing soft-keyboard
   flags on the root element. No element is added or removed on a width change,
   so turning the device cannot lose typed text.
2. Grouping wrappers around the notices and the formatting rows use
   `display: contents` outside the phone layout, so the desktop box tree is as
   before. On a phone they become a capped, scrolling notices box and a block
   placed after the text.
3. Title bar on a phone: the app's shared sheet title bar classes with
   "Edit <file name>"; only class names and text differ.
4. On touch, pressing a formatting button does not move focus out of the text
   (that would close the keyboard).
5. The pop-out preview page has no app shell, so it mounts the existing
   soft-keyboard hook itself.

## Alternative considered
Render the editor inside the shared bottom-sheet component on a phone. That
swaps the component tree when the width class changes, which remounts the editor
and loses unsaved rich-editor text.

## Tests
Unit tests for title bar and focus behaviour; browser spec at 390x844, 390x500,
820x1180, 1180x820 touch and 1440x900 mouse.

## Out of scope
Existing German toolbar labels; the two-step review-then-save flow; app-wide
button looks (a later unit).
