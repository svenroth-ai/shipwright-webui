# One shared tooltip layer and one primary colour for launch actions

Run: iterate-2026-12-17-design-check-controls. Source: the owner's design check of 16 December 2026 (package A).

## Decision 1: a delegated tooltip layer, not a wrapper per button

Icon-only buttons need a hover and keyboard-focus text on about forty screens. A single `IconTooltipLayer` mounted in `MainLayout` listens on the document (pointerover, focusin, Escape) and shows the control's accessible name, or `data-tooltip` where it must say more (an active filter: "Task state: Paused").

Why: a new icon-only button gets its text with no wiring, the text cannot drift from the accessible name, and Radix menu triggers, focus return and the terminal's keys are untouched because the layer adds no ARIA and never moves focus. It never shows on touch.

Rejected: wrapping every button in `@radix-ui/react-tooltip` (about forty edits, easy to forget on the next button, nests a Trigger inside every DropdownMenu.Trigger) and keeping the native `title` (no keyboard focus, slow, double bubble next to a custom one).

## Decision 2: Launch, Resume and Retry share the primary teal

Launch was a status green (`--color-success`, hover `#047857`), Resume the teal. The owner asked for one colour. All three now use `--btn-primary-bg` and `--btn-primary-bg-hover`; green stays for status only. This replaces the earlier rule "Launch green, Resume teal" (iterate-2026-12-11-2-chips-menus-accent).

Not changed: the secondary outlined Retry and Resume links inside the launch failure notice, and the Open Terminal button.

## Smaller consequences

- Title-bar icon tools share `TOOLBAR_ICON_BUTTON` (`components/common/toolbarStyles.ts`): boxed, 36 px on a pointer, 44 px on touch, so Board, Triage and Projects look alike.
- The segmented control in dialogs keeps its darker track but loses the dark outline on the chosen segment.
- Board / List uses the dark tone: 36 px track, 28 px segments, 4 px inset; on touch the 44 px target is the segment plus an `::after` hit area.
- The command palette now returns focus to the control that opened it (Jump to, chord).
