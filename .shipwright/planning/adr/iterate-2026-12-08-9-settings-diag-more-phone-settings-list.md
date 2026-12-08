# Phone Settings is a list of cards at their own addresses

Run-ID: iterate-2026-12-08-9-settings-diag-more. Spec: ../iterate/2026-12-08-9-settings-diag-more.md

## Review dispositions
- Internal architecture review: approve. External architecture review: approve (both reviewers).
- Plan review (internal and external): unknown addresses behind the new root error element say "page does not exist" (fixed); card summaries are best effort; focus loss when the width class reorders help and control is accepted; a wide screen shows every card for a card address; the summary requests per project are the same ones the desktop page makes.
- External code review: help-pair test hardened and the GPU help kept clickable (fixed); draft loss when resizing from the list rejected.
- Code review: shared card surface style, indentation, comment and test cleanup (fixed). The `!important` overrides and negative intro margins stay until a card's inline styles move to classes.
- Doubt review: the phone spec 90b and the Inbox mail notice now open the card's own address (fixed); the upload icon stays inside Settings (fixed). Leaving a card with Back drops unsaved input like leaving the page does (accepted).

- Visual review round 1 (FAIL): on/off settings are switches on touch, the default runtime is the shared segmented control on touch, the phone GPU block opens with its title (fixed); also the More column width, the action buttons and the error screen outside the shell (fixed).

- Re-review before merge: cards a wide screen showed stay mounted and hidden behind the phone list, so a rotation keeps typed input (fixed); the switch has forced-colours and disabled styles; the phone GPU help describes the switch instead of labelling it (fixed). Task states and Standalone view keep their own card style, because the shared one would change their desktop corner radius and shadow. The switch's off track stays: the prototype's is lighter.

- Visual review of 74a8261e (FAIL): the shared segmented control has a visible track and a semibold active pill; drop-downs on touch carry one chevron style; tablet buttons are drawn at 44px (fixed). Left for a decision because they would give a shared element a second look: button label size (primary button), task state chips (shared badge).

## Self-Review
All seven items pass: spec compliance, error handling, security basics (no new input path), test quality, performance, naming and structure, affected boundaries (the card address; no serialized format changed).

## Confidence Calibration
- Probe 1, card addresses: unknown, wrong case, trailing slash, percent-encoded, `__proto__`, `constructor`. All resolve to the card or the list. No finding.
- Probe 2, existing deep links and phone specs against the new list (155 browser tests, desktop and phone). One finding before it (90b and the mail notice, found by the doubt review), fixed; the rerun found nothing.
- Not probed: iOS Safari's own rendering of native selects and tick boxes (device only).

## Desktop changes
Task states rows with hairlines (named by the unit), the Diagnostics cards with one row per fact (the unit names general improvements), and the Task states and Standalone view titles, which were white on white.
