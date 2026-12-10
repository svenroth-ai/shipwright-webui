# Campaign units: mobile-app-polish

Repo: shipwright-webui. Campaign `mobile-app-polish`. Brief:
`.shipwright/planning/campaigns/2026-12-10-mobile-app-polish-BRIEF.md` (rev 1).
The live unit specs under
`.shipwright/planning/iterate/campaigns/mobile-app-polish/` are generated from
the sections below; every unit also carries the "Common" block. Complexity of
every unit: medium (floor and ceiling, brief section 3 point 4). Units run
serially from fresh `origin/main`.

## Common

The brief is the real spec: `.shipwright/planning/campaigns/2026-12-10-mobile-app-polish-BRIEF.md`.
Read all of it, and the sections of
`.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md` it names,
before you start. Reproduce every item of this unit on the isolated stack
before you change anything; drop and name what is already fixed (brief section
3 point 3). Evidence paths are relative to
`C:\01_Development\shipwright-webui\.shipwright\planning\iterate\campaigns\mobile-app\screenshots\`
(not in git, read only). Re-read every cited path before relying on it. English
only. Write the test-results block and the iterate entry after the last test
run, and renew both in every fix round (brief section 5). A unit that changes
the UI passes the visual review of brief section 4 before its pull request is
merged. That is part of this unit's own work: run it yourself, and without a
PASS never write `status: "complete"` to `result.json` - write
`status: "failed"` with the review findings as the error.

## Unit 1: The desktop uses the same controls as the tablet

Slug `desktop-controls`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

At 1440 with a mouse several controls are drawn differently from 820 and 1180
and from the prototype. Find out why the shared form does not apply with a
mouse (probably styles scoped to touch input or to the width classes) and fix
the cause, not each place.

- Segmented control: grey track, white active segment, no teal. Places: the
  Board / List switch, the Runtime switch in New task and Edit task, the Codex
  "Default runtime" control in Settings, Runtime and Autonomy in the Fix-now
  sheet (also on the phone). Evidence: `a11y-audit/after-board-1440x900.png`,
  `a11y-audit/after-new-task-1440x900.png` against
  `a11y-audit/after-new-task-1180x820.png`;
  `settings-diag-more/app-settings-1440-full.png`; `triage/390-fix-now.png`.
- Toggle instead of a browser checkbox: the on/off settings in Settings
  (reminder mail, summary, GPU acceleration, hide Triage and Ship's Log),
  "Keep Web UI data in the repo" in Project settings, "Show ignored entries"
  in the task detail. Evidence: `pwa/app-settings-1440.png` against
  `pwa/app-settings-1180.png`; `shipslog-projects/1440-projects-settings.png`
  against `820-projects-settings.png`; `a11y-audit/after-task-1440x900.png`.
- The styled select instead of the browser select: Settings at 1440, Edit
  task, Triage promote at 1440, Triage edit, Assistant edit. No select clips
  its value (Fix-now sheet: "Project defaul").
- Buttons of one row have one height: Org title bar at 1440, the Markdown
  editor's Cancel and "Review changes" at 1440, the Assistant edit footer.
- The close button of Edit task shows the teal focus ring, not a black one.

Kept (owner decision): uppercase labels and the beige body of desktop dialogs.
Baselines: board.png, board-launch-failed.png, settings.png, projects.png,
task-detail-terminal.png, task-detail-mission.png, task-detail-mission-live.png,
task-detail-launch-failed.png.

### Acceptance criteria

- [ ] At 1440 mouse and at 820 touch every segmented control named in the scope has the same track and active-segment colours, and none uses the accent colour (asserted on computed styles in an E2E spec).
- [ ] At 1440 mouse no on/off setting named in the scope is a bare browser checkbox; each is the shared toggle with the same accessible name and state as before.
- [ ] At 1440 mouse every select named in the scope is the shared styled select, keeps its options and value, and shows its full value at 390, 820 and 1440.
- [ ] Buttons that share a row in the three named places have equal height at 1440.
- [ ] Keyboard: every changed control is reachable, operable and shows the teal focus ring; spec 123 (accessibility audit) stays green.
- [ ] The unit result names the cause found and every item dropped as already fixed.
- [ ] The visual review of brief section 4 returned PASS and its report is in the unit's screenshot folder.

## Unit 2: Chips, menus and the accent colour are the same everywhere

Slug `chips-menus-accent`. depends_on: 1. Requirement FR-01.38 (FOLD).

### Scope

- Chips at 1440 follow the tablet and prototype form: the state reads "Draft"
  (not a dot with lowercase "draft"), the phase chip is the blue outlined chip
  with its icon on cards, in the list and in the task header (today amber at
  1180 and 1440 in the header and at 1440 on cards), Blocked / Paused / Under
  review are grey chips with a coloured dot, the project settings chip reads
  "Bundled", the task-state chips in Settings are grey chips with a dot.
  Evidence: `shared-elements/card-menu-1440.png` against `card-menu-820.png`
  and `reference/board-1440.png`; `shared-elements/board-list-1440.png`;
  `shared-elements/task-menu-1180.png`.
- The status circle of a card keeps its size when the title wraps (1440).
- Menus on tablet and desktop have icons and a divider before Delete, like the
  phone action sheets: the card menu, the task menu (same icons and order as
  the phone sheet; Close and Stop do not share one icon), the Triage snooze
  menu at 1440 (same rows as at 1180), the Triage filter menu with a visible
  checkbox on unchecked rows. Evidence: `shared-elements/card-menu-820.png`
  against `board-phone/reference/proto-02-card-menu-820.png`;
  `shared-elements/task-menu-1440.png` against
  `task-detail/reference/04-menu-1440.png`; `triage/1440-snooze.png` against
  `triage/1180-snooze.png`; `triage/820-filters.png`.
- Accent (decision 4 of the first brief): the lane buttons "Launch ..." in the
  Pipelines and Campaigns lanes are not a second and third teal button beside
  the create button - Launch is green as on the cards; no teal tint on the
  Grade chip; the current pipeline step has no black border that reads as a
  focus ring; no teal-tinted icon tile in the Ship's Log "New" menu; the
  assistant link in the Inbox detail uses the link colour.

Kept (owner decisions): grade colours follow FR-01.43; "New assistant" in Org
stays the teal primary button.
Baselines: board.png, board-launch-failed.png, ships-log.png, triage.png,
settings.png, task-detail-terminal.png, task-detail-mission.png,
task-detail-mission-live.png, task-detail-launch-failed.png,
inbox-populated.png.

### Acceptance criteria

- [ ] A seeded task shows the same state and phase chip (text, colours, icon) on a card at 1440 and at 820, in the list view and in the task header.
- [ ] Given a card whose title wraps to two lines at 1440, Then its status circle has the same size as on a one-line card.
- [ ] The card menu and the task menu at 820 and 1440 show an icon per row and a divider before the destructive row; the row order equals the phone sheet's; every action still works.
- [ ] The Triage snooze menu has the same rows at 1440 and 1180; unchecked rows of the Triage filter menu show an empty checkbox.
- [ ] On the board with both lanes open at 390, 820 and 1440 exactly one control uses the accent fill (the create button); lane Launch buttons are green.
- [ ] The Grade chip, the current pipeline step and the Ship's Log "New" menu carry no accent tint and no black border.
- [ ] The visual review of brief section 4 returned PASS and its report is in the unit's screenshot folder.

## Unit 3: Phone pages and sheets look alike and show their state

Slug `pages-sheets-states`. depends_on: 1. Requirement FR-01.38 (FOLD).

### Scope

- Empty states: one form per page type at every width, never a white card or
  bare grey text directly on the photo. Today Triage is a white card at 390, a
  white card on the photo at 820 and 1180 and bare text on the sky at 1440;
  Inbox is a white card at 390 and a dark panel elsewhere. Evidence:
  `shared-elements/triage-390.png`, `triage-820.png`, `triage-1440.png`,
  `inbox-390.png`, `inbox-820.png`.
- Phone Settings (main and every section), Diagnostics and More use the same
  ground as phone Projects and Ship's Log; no white card directly on the
  photo; the section labels on More are readable. Evidence:
  `pwa/app-settings-390.png`, `settings-diag-more/app-diagnostics-390.png`,
  `a11y-audit/after-more-390x844.png` against `pwa/ref-more-390.png`.
- Sheets and dialogs: one footer form on the phone (the full-width pair, as in
  Triage promote), one label style per width, a grab handle on every form
  sheet. Places: Inbox decline and new reminder, Triage promote / dismiss /
  edit / fix-now, Assistant edit, Project settings, plan and remove sheets.
- Inbox swipe-left keeps part of the row visible (today the row slides about
  300 px and its content disappears). A swipe still never runs an action.
- State and text:
  - the phone board filter sheet shows state names through
    `sessionStateLabel`, not raw ids;
  - the header counts of Inbox and Triage show no number while loading;
  - the empty-column placeholder on the board is at least 12 px and readable;
  - the task detail page marks the board as the active navigation item at
    820, 1180 and 1440;
  - the Markdown editor's table bar is English ("Tabelle", "Als Markdown");
  - the selected project colour shows a ring;
  - the header photo of the More page has no visible seam at 820, 1180 and
    1440 (verify first: it may be the photo itself);
  - the outdated-CLI banner at 390 does not leave the arrow of its link alone
    on a line.

Kept (owner decisions): "Last night" stays a page on the phone; the assistant
page keeps one Edit button per row.
Baselines: triage.png, inbox.png, inbox-populated.png, inbox-reminders.png,
board.png, task-detail-terminal.png, task-detail-mission.png.

### Acceptance criteria

- [ ] With no items, Triage and Inbox each show the same empty-state form at 390, 820, 1180 and 1440, on a panel, with text contrast of at least 4.5:1.
- [ ] At 390 touch, Settings, each Settings section, Diagnostics and More show no white card directly on the photo.
- [ ] Every form sheet named in the scope has, at 390 touch, a grab handle and the full-width button pair, with targets of at least 44 px.
- [ ] Given an Inbox row swiped left at 390, Then at least a third of the row stays visible and no action has run on release.
- [ ] The filter sheet lists the same state names as the cards; while Inbox or Triage is loading the header shows no count.
- [ ] No German word remains in the Markdown editor; the selected project colour is marked; the task detail page marks the board in the navigation.
- [ ] The visual review of brief section 4 returned PASS and its report is in the unit's screenshot folder.

## Unit 4: The tablet title bar stays on one row and the board is readable

Slug `tablet-head`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

At 820 with touch the title bar of the board and of Triage wraps to two rows
and flips between a head height of 134 and 92 px without end (reproduced on
`main` by the units 12 and 13 of the first campaign; reported there: the New
task button sits over the project picker). Owner decision, 10 December 2026:

- At 820 the board tools (filter, flag, tags, layers, density) move behind one
  "View and filters" button that opens the shared sheet; the title bar is one
  row of stable height. Every tool stays reachable (decision 3 of the first
  brief). Triage gets the same treatment for its tools.
- At 820 the board columns page horizontally as in the prototype (columns of
  about 285 px with page dots) instead of three columns of about 205 px whose
  titles wrap to five or six lines. Evidence: `shared-elements/card-menu-820.png`
  against `shared-elements/reference/board-820.png`. Reuse the swipe primitive
  of the phone board; a swipe never runs an action.
- The Ship's Log search at 820 opens inside the one row, not as a second row.
- Title-bar tools are either all boxed or all plain within one bar (board,
  Triage); the Triage legend opens under its "?" button with text of at least
  12 px.
- Tighten spec 120: its layout-shift counter no longer ignores shifts inside
  `.page-head-tools` / `.page-head-end`.

1180 and 1440 keep their arrangement.
Baselines: none (desktop unchanged; any changed baseline means stop and report).

### Acceptance criteria

- [ ] At 820 x 1180 touch the title bar of Board, Triage and Ship's Log keeps one constant height over 5 seconds after load, with the search open and closed (measured in an E2E spec), and no control overlaps another.
- [ ] Every board and Triage tool that the bar had is reachable from the "View and filters" sheet and works.
- [ ] At 820 touch a card title of 60 characters wraps to at most three lines; the user can reach every column by swipe and by a visible control; the keyboard reaches every column.
- [ ] Spec 120 counts shifts inside the title bar and passes.
- [ ] At 1180 touch and 1440 mouse the board and Triage title bars are unchanged.
- [ ] The visual review of brief section 4 returned PASS and its report is in the unit's screenshot folder.

## Unit 5: Everything works with the keyboard

Slug `keyboard`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Open items of the accessibility audit (unit 13 of the first campaign, PR 731;
its report: `a11y-audit/audit-report.md`).

- Terminal Tab trap (WCAG 2.1.2, level A): the embedded terminal takes Tab and
  Shift+Tab for the shell. Add a skip link before the terminal and one exit
  key combination. Choose the combination in this unit after checking what
  Claude Code, Codex and the browsers (Chrome, Safari, Firefox) already use,
  record the check, and tell the user about the combination where a keyboard
  user meets the terminal. The terminal's own key handling is otherwise
  unchanged (CLAUDE.md DO-NOT 17 to 22, 28, 29).
- The remaining modal Radix dropdown menus get the treatment of the create
  menu and the project switcher (`modal={false}` plus the `isTypingContext`
  fence), one menu at a time, each with an arrow-key check; then close the
  `region` findings of portalled content.
- Closing the New task dialog with Escape returns focus to the control that
  opened it (today `test.fixme` in spec 123).
- A card with role link no longer holds buttons: the title is the link and
  covers the card (stretched link); a board card is one keyboard stop, not
  two. Drag and drop keeps working with mouse, touch and keyboard.
- The runtime buttons show the full focus ring.
- Test helper: `walkOpenMenu` fails when no menu is open and polls for focus
  instead of fixed sleeps; split `client/e2e/helpers/a11y-audit.ts` by
  responsibility before adding to it (it is at the 300-line limit, as is spec
  123).

Accepted (owner decision): a non-modal menu lets a click outside reach the
element behind it.
Baselines: none expected; a changed baseline means stop and report.

### Acceptance criteria

- [ ] Given focus inside the terminal at 390, 820 and 1440, When the user presses the exit combination, Then focus moves to the next control after the terminal, and the skip link before the terminal moves focus past it; spec 123 records no terminal trap.
- [ ] The exit combination is shown to the user and the unit result records what it was checked against.
- [ ] With any dropdown menu of the app open, axe reports no serious or critical finding, and ArrowDown moves inside the menu.
- [ ] The `test.fixme` for the Escape focus return is a passing test.
- [ ] axe reports no nested-interactive finding on the board and in Ship's Log; a board card is exactly one Tab stop; moving a card by mouse, touch and keyboard still works.
- [ ] The helper fails a walk when no menu is open (negative test), and no file under `client/e2e/helpers/` or the audit spec exceeds 300 lines.
- [ ] The visual review of brief section 4 returned PASS and its report is in the unit's screenshot folder.
