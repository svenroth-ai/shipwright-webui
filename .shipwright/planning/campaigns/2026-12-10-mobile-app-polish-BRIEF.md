# Campaign brief: the findings of the final comparison (`mobile-app-polish`)

Date: 2026-12-10. Status: rev 1, campaign definition only, nothing built. Branch
strategy: `serial`. Unit details: `2026-12-10-mobile-app-polish-UNITS.md` next
to this file.

Start (only after section 2 holds):

    /shipwright-iterate --campaign mobile-app-polish --autonomous

Precedence: where this brief and a unit disagree, this brief wins; where this
brief and the code disagree, the code wins and the unit records the gap.

## 1. Goal

The campaign `mobile-app` (15 units, merged by 10 December 2026) was checked
unit by unit against the prototype, but never as a whole. The final comparison
at 390, 820, 1180 and 1440 found one main gap: **the desktop at 1440 does not
use the shared elements the tablet and the phone got** (segmented control,
toggle, select, chips, menus), plus smaller gaps on the tablet title bar, on
phone pages and sheets, and for keyboard users. This campaign closes them in
five units, none larger than medium.

## 2. Preconditions (verify before the first unit is claimed)

- PR 731 (`a11y-audit`, the last unit of `mobile-app`) is merged.
- The iterate for triage card `trg-a8b55aeb` is merged and the CI run on `main`
  is green (the server test `triage-origin-async` no longer times out).

If one is missing, stop and report; do not fix it inside a unit.

## 3. What binds every unit

1. **The brief of the first campaign still holds:**
   `.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md`, sections 3
   (decisions), 4 (prototype reference), 5 (per-unit proof), 7 (hard rules), 8
   (shell API) and 9 (visual review before every merge). Read them first. The
   owner's decisions during that run also hold; they are restated in the units
   where they matter.
2. **Decision 10 is the yardstick: same element, same UI, at every width.**
   Decision 1 ("desktop keeps today's arrangement") is about where things sit,
   not about which control is drawn. A segmented control, toggle, select, chip
   or menu that exists in the shared form on the tablet is drawn in that same
   form at 1440.
3. **Reproduce first.** Every item in a unit comes from stored screenshots,
   some older than the final state. Reproduce each item on the isolated stack
   before changing anything; an item that is already fixed is dropped and
   named in the unit result. An item you cannot reproduce is reported, not
   guessed at.
4. **No unit larger than medium.** If the reproduced work is larger, stop and
   report with a proposal for a split; do not shrink the acceptance criteria.
5. **Redesign, not new features** (decision 3 of the first brief): no new
   server route, no new API field.
6. **Seed rows.** Inbox, Triage and Org screenshots and specs use seeded
   entries (several projects, long titles, each state). An empty list proves
   nothing about a row.
7. **Kept as they are, by the owner's decision (10 December 2026); never
   reopen them in a review:** grade colours follow FR-01.43 (A green, B amber,
   C red); "New assistant" in Org stays the teal primary button; "Last night"
   stays a page on the phone; the assistant page keeps one Edit button per
   row; non-modal menus may let a click outside reach the element behind;
   desktop dialogs keep their uppercase labels and beige body.

## 4. Visual review, in addition to section 9 of the first brief

- Screenshots at **all four** sizes: 390 x 844 touch, 820 x 1180 touch,
  1180 x 820 touch, 1440 x 900 mouse.
- The reviewer also compares **the same screen at 1440 against 820**: every
  shared element (segmented control, toggle, select, chip, menu, button) must
  look the same. This comparison was missing in the first campaign.
- Folder (not in git):
  `C:\01_Development\shipwright-webui\.shipwright\planning\iterate\campaigns\mobile-app-polish\screenshots\<unit-slug>\`.
- Stored material of the final comparison (read only, evidence for the items):
  `C:\01_Development\shipwright-webui\.shipwright\planning\iterate\campaigns\mobile-app\screenshots\`
  and `follow-up-iterates.md` one level above it.
- Desktop visual baselines change in units 1, 2 and 3. Regenerate only through
  `.github/workflows/visual-baselines.yml`, commit only the PNGs on the unit's
  "Baselines" list; any other changed baseline means stop and report.

## 5. Runner and orchestrator rules learned in the first campaign

1. **Evidence last.** The test-results block (F5) and the iterate entry (F5c)
   are written after the last test run of the unit. A fix round that changes
   code re-runs the tests and renews both records before its commit. A runner
   that cannot replace its own record stops and reports; it never commits a
   record that belongs to an earlier run. (In `mobile-app` unit 13 a stale
   entry cost three manual replacements by the owner. Durable fix: Shipwright
   triage card `trg-665926b1`.)
2. **A gate is never edited.** A runner whose lease check or any other gate
   answers BLOCK stops and reports. It does not change or remove the check.
3. **A revoked unit is reassigned the regular way** (held, then pending, then
   claim). The orchestrator never continues a runner whose lease it revoked
   with a forced mark.
4. A check that is red for a reason outside the unit (a flaky test on `main`)
   is reported with the evidence that `main` shows the same; it is re-run at
   most once and never waved through silently.

## 6. Closing step (part of the campaign, not optional)

After the last unit is merged and before the campaign is reported as done, the
orchestrator takes fresh screenshots of `main` on the isolated stack with
seeded data: every screen of section 4 of the first brief plus the assistant
page, Last night, the new-assistant wizard, the Markdown editor, every sheet
and menu touched by this campaign, at the four sizes. A fresh review subagent
(review tier) compares them with the prototype and with each other across
widths and writes `final-comparison.md` into the campaign's screenshot folder.
The closing report states its verdict and lists every remaining difference. A
closing report without this file is incomplete.

Then the owner tests on a real iPhone and iPad (soft keyboard in the Markdown
editor, swipe actions, the installed app, the Inbox with a late assistant
answer).

## 7. Not part of this campaign

- A stored link between a campaign step and its task (needs a new task field).
- The Inbox layout shift when a late assistant answer is paired: the owner
  judges it on the device first.
- Optional polish, not scheduled: Ship's Log phone spacing (grade card gap, FR
  pill, state column), Remove dialog width, colour presets, More page spacing
  at 1440, the half-empty phone create sheet, Inbox detail button text size,
  the Org document grid at 820, full-height detail sheets at 820.
