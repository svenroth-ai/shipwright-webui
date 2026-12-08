# Sub-Iterate: 0 — No white line at the top of the installed app

Complexity: medium

## Scope

Slug `top-bar`. depends_on: none. Requirement FR-01.38 (FOLD).

Owner device test of the shell, 7 December 2026: a white line / bar sits on top
of the installed home-screen app, on the iPhone and the iPad. Research FIRST how
current iOS and iPadOS treat the top area of home-screen apps
(`client/index.html` has no `apple-mobile-web-app-status-bar-style`; window
controls since iPadOS 26), record the cause, then fix `client/index.html`, the
manifest if needed and the header / safe-area styles. No service worker, no
install entry, no splash (unit 11). The cause cannot be seen in Chromium, so
state in the unit result what is proven by test and what only the device shows.
Baselines: none.

The brief is the real spec: `.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md`.
Read sections 2 to 5 and 7 to 9 before you start; the hard rules of section 7
bind this unit. Prototype paths are relative to
`<prototype folder>` (not in git, read
only). Read `IMPLEMENTATION-NOTES.md` there first. Re-read every cited path
before relying on it. English only. A unit that changes the UI passes the
visual review of brief section 9 before its pull request is merged. That is
part of this unit's own work: run it yourself, and without a PASS never write
`status: "complete"` to `result.json` - write `status: "failed"` with the
review findings as the error.

## Acceptance Criteria

- [ ] The page declares the status-bar style the research chose, and with an emulated top safe area the header's own colour reaches the top edge at 390, 820 and 1180 touch.
- [ ] The desktop layout is unchanged.
- [ ] User check on a real iPhone and iPad, installed app: no white line at the top (recorded as a user AC).
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.
