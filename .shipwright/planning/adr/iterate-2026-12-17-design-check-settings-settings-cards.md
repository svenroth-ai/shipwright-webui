# Settings pages share one card structure and visible field frames

Run: iterate-2026-12-17-design-check-settings. Source: the owner's design check of 16 December 2026 (package B).

## Decision 1: one row structure at every width, wide-only chrome in one file

Every Settings card is a header row (the title, a hairline below) followed by one row per setting with a hairline between rows. Switches and short selects sit at the right end of the row, text fields run across the card. The row rules in `settings-pages.css` now apply at all widths; the wide-only chrome (header row, 720 px card centred with the navigation, grid rows) lives in the new `settings-cards.css`. The phone keeps its own surface box.

Why: a single structure removes the phone-versus-desktop drift the design check found, and the chrome file stays under the 300 line limit.

Rejected: a second markup per width (two trees to keep in step) and a media query per component.

## Decision 2: narrow cards stack by container query, not by viewport

The card is a size container. Under 540 px a select with long options (`settings-row--long`) goes under its label; under 400 px every inline row stacks. A tablet beside the 240 px navigation therefore keeps short selects at the right while a medium window (600 to 800 px) never squeezes a label.

Rejected: viewport media queries (the card width depends on the navigation and the rail, not on the viewport alone).

## Decision 3: one field frame token

`--field-line` (#8E847E, 3.65:1 on white) frames every text field and drop-down in Settings and Project settings, scoped by `.settings-card` and `.ps-form`; touch no longer lightens it. Fields fill with `--color-surface`, never the page ground; a disabled field fills with `--color-muted-bg`. The note in the New dialogs is a neutral grey box (`.new-issue-note`) instead of the mode colours.

Not changed: the New dialog fields keep their own `--surface-form-line`; the phone layout of the cards.
