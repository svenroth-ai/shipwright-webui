# Campaign units: mobile-app

Repo: shipwright-webui. Campaign `mobile-app`. Brief:
`.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md` (rev 7). The
live unit specs under `.shipwright/planning/iterate/campaigns/mobile-app/`
are generated from the sections below; every unit also carries the "Common"
block. Complexity floor for every unit: medium (forces the plan and code
reviews). Units run serially from fresh `origin/main`.

## Common

The brief is the real spec: `.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md`.
Read sections 2 to 5 and 7 to 9 before you start; the hard rules of section 7
bind this unit. Prototype paths are relative to
`C:\01_Development\shipwright-webui\Spec\prototype-app\` (not in git, read
only). Read `IMPLEMENTATION-NOTES.md` there first. Re-read every cited path
before relying on it. English only. A unit that changes the UI passes the
visual review of brief section 9 before its pull request is merged. That is
part of this unit's own work: run it yourself, and without a PASS never write
`status: "complete"` to `result.json` - write `status: "failed"` with the
review findings as the error.

## Unit 0: No white line at the top of the installed app

Slug `top-bar`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Owner device test of the shell, 7 December 2026: a white line / bar sits on top
of the installed home-screen app, on the iPhone and the iPad. Research FIRST how
current iOS and iPadOS treat the top area of home-screen apps
(`client/index.html` has no `apple-mobile-web-app-status-bar-style`; window
controls since iPadOS 26), record the cause, then fix `client/index.html`, the
manifest if needed and the header / safe-area styles. No service worker, no
install entry, no splash (unit 11). The cause cannot be seen in Chromium, so
state in the unit result what is proven by test and what only the device shows.
Baselines: none.

### Acceptance criteria

- [ ] The page declares the status-bar style the research chose, and with an emulated top safe area the header's own colour reaches the top edge at 390, 820 and 1180 touch.
- [ ] The desktop layout is unchanged.
- [ ] User check on a real iPhone and iPad, installed app: no white line at the top (recorded as a user AC).
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 1: Board on phone and tablet

Slug `board-phone`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/board*.js`, `css/screens/board.css`. Phone: one column
at a time with the shared segmented control (Backlog / In progress / Done) and
swipe between columns (build the swipe gesture as a reusable primitive), cards
on the stone ground with the project colour rail, tags as plain text, compact
Launch / Resume (32 px visual, 44 px hit area), filters in a sheet, the card
menu as an action sheet, move with undo toast. Tablet: flatter cards. Undo is
offered only for a pure column move (`/column`), only after the move
succeeded, and applies only while the card is still in the column that move
produced. Show no undo toast for a move that goes through `/reopen` (out of
Done, CLAUDE.md DO-NOT #23) or through `/close` (a move to Done that ends a
running session, added by the separate assistant-work UI iterate; keep its
confirmation), and record the deviation.
New Task, Edit task and Continue pipeline open as a full-height sheet on the
phone with every field kept (including Runtime and model overrides). Plain
Claude start stays reachable.

Lanes (device test): on phone and tablet the Campaigns lane
(`client/src/components/external/CampaignsLane.tsx`, up to 40 percent of the
screen height) and the Pipelines lane (`PipelineLaneCard.tsx`) can each be
collapsed as a whole to one line and hidden through the board filter, also in
the phone filter sheet; both choices are remembered in the browser. Inside an
open lane each pipeline or campaign is a one-line strip (name, state, progress,
next step) that expands on demand; build the strip here, unit 2 uses it on the
desktop. Desktop stays unchanged in this unit.

Bottom gap (device test): the board leaves 32 px between the columns and the
tab bar (`TaskBoardColumns.tsx:232`, `pb-8`), and on the iPad the safe-area
padding adds to it. Make it about 8 px on phone and tablet, desktop unchanged.
Check the other screens for the same gap (for example `TaskBoardBody.tsx`,
`TaskBoardEmptyState.tsx`) and fix it there too.
Baselines: board.png, board-launch-failed.png.

### Acceptance criteria

- [ ] Given a card moved from Backlog to In progress from its menu at 390 touch, When Undo is tapped, Then it is in Backlog again and its state is unchanged.
- [ ] Given a failed move or a second move of the same card, When the first toast is used or shown, Then no newer column is overwritten.
- [ ] Given the board at 390 touch, When the user swipes, Then the column changes and the segmented control follows.
- [ ] Given the filter sheet, Then it offers every filter the desktop bar has.
- [ ] At 390 and 820 touch a collapsed lane takes one line and stays collapsed after a reload (Campaigns and Pipelines).
- [ ] With "hide campaigns" or "hide pipelines" set, that lane is not shown, the filter shows that something is hidden, and the choice survives a reload.
- [ ] At 390 and 820 touch the space between the board columns and the tab bar (or the bottom edge) is at most 12 px plus the device safe area, counted once; the desktop spacing is unchanged.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 2: Board on the desktop

Slug `board-desk`. depends_on: 1. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `css/desk.css`, `js/screens/board*.js`. Tinted columns as today,
300 to 400 px wide and centred as a group; list view rows on a slightly darker
ground, keeping every column and sort it has today (including Commit); filter
label "Assistants" instead of "Lead tags"; Pipelines and Campaigns as the
one-line strips built in unit 1, and both lanes can be collapsed and hidden
through the board filter as unit 1 built it for phone and tablet (same
remembered choice; default open and shown); header search
through the shell API. Fix the tablet bug: the project picker of New Task /
Plain Claude opens by itself (cause not investigated, probably initial focus).
Baselines: board.png, board-launch-failed.png, palette-open.png.

### Acceptance criteria

- [ ] At 1440 the three columns are each 300 to 400 px wide and the group is centred within 2 px.
- [ ] A pipeline or campaign strip is one line until expanded.
- [ ] At 1440 each lane can be collapsed to one line and hidden through the board filter; the filter shows that something is hidden and the choice survives a reload.
- [ ] New Task and Plain Claude open at 390, 820 and 1440 without any picker opening by itself.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 3: Task detail

Slug `task-detail`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/task*.js`, `css/screens/task.css`. Phone: four tabs
Mission | Terminal | Files | Info (Mission = state, then the activity feed,
then agents, no sub-tabs; Info = everything to look up), the header menu as a
sheet, the terminal key bar in two rows with exactly today's keys, the viewer
opening when a file is tapped. Tablet: today's three columns with left 220 px
and right 280 px; when the middle would be under 480 px the files move into the
right column's tabs; when it would still be under 480 px (820 portrait) the
right column starts collapsed and can be opened. Desktop: today's arrangement
in both tabs; visible card borders in Info; file tree indentation as today with
the file name on hover. The Mission activity feed is NOT redesigned (12 px
minimum text and translucent scrollbar only). The terminal is never torn down
by a tab switch (existing guard holds). Ship's Log: add a Mission deep link
(a parameter in `client/src/lib/taskDeepLink.ts`, next to `pane=terminal`) and
use it in `client/src/components/shipslog/LogEntryList.tsx`; every other entry
point keeps its default. "Watched by" is a chip with a menu, in the tab row
next to Shiplog and on the phone in Info (prototype `js/screens/task-menu.js`;
a separate fix iterate may already have done this - keep it).
Baselines: task-detail-*.png, design-gate.png.

### Acceptance criteria

- [ ] At 390 touch the four tabs switch without remounting the terminal (the WebSocket stays open).
- [ ] No tab label is clipped between 600 and 1440 px (checked in 100 px steps, no horizontal overflow).
- [ ] At 820x1180 and 1180x820 touch the terminal is at least 480 px wide.
- [ ] A Ship's Log entry opens the task on the Mission tab.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 4: Markdown editor on the phone

Slug `md-editor`. depends_on: 3. Requirement FR-01.38 (FOLD).

### Scope

`client/src/components/external/SmartViewer/MarkdownEditorModal.tsx`. Not
designed in the prototype; the owner decided to implement it directly. Desktop
keeps its structure with the general improvements; on the phone it is a
full-screen sheet with the toolbar above the keyboard. Baselines: none.

### Acceptance criteria

- [ ] At 390x844 touch the editor is full screen and every toolbar function of the desktop editor is reachable.
- [ ] At 390x500 touch (standing in for the open soft keyboard) toolbar and Save are inside the visible viewport.
- [ ] User check on a real iPhone: toolbar and Save stay reachable with the keyboard open (recorded as a user AC).
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 5: Inbox

Slug `inbox`. depends_on: 1. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/inbox*.js`, `js/screens/swipe-rows.js`,
`css/screens/inbox.css`, `css/desk.css`, `css/desk-panel.css`. The look of
brief decision 5 at every width; build the row action zone and the row swipe as
reusable primitives (swipe gesture from unit 1). On desktop and landscape
tablet the detail opens as a panel to the right of the list instead of a
dialog, top-aligned with the list; on phone and portrait tablet as a bottom
sheet. Assistant rows show Approve, Discuss and Decline (today's hover shows
only Approve); "Your assistants" is its own panel. Approve, Decline need a tap
on a button; Decline always opens the reason field with today's limit. New
reminder uses the shell sheet on touch. Baselines: inbox*.png.

### Acceptance criteria

- [ ] With a mouse, a row's actions are invisible at rest and visible on hover and keyboard focus, and the row height does not change.
- [ ] On touch the `...` button and the swipe expose the same actions; a full swipe released without a tap sends no request.
- [ ] The detail panel's top equals the list's top within 1 px at 1180 and 1440; Escape closes it and focus returns to the row it came from.
- [ ] Row title contrast on the dark panels is at least 4.5 to 1.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 6: Triage

Slug `triage`. depends_on: 5. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/triage*.js`, `css/screens/triage.css`,
`css/desk-panel.css`. Same row look, panel and sheet rules as the Inbox, using
its primitives. One row of scrollable status pills instead of four tiles on
phone and tablet, legend behind a `?` button where the row is full, header
search through the shell API, the real actions (Fix now opening the prefilled
New Task dialog, Promote, Snooze, Dismiss with reason, Resolve, quick edit);
their dialogs and popovers use the shell sheet on touch. Baselines: triage.png.

### Acceptance criteria

- [ ] Row actions behave as in the Inbox (hover and focus with a mouse; `...` and swipe on touch; no request from a swipe alone).
- [ ] The detail panel's top equals the list's top within 1 px at 1180 and 1440; Escape closes it and focus returns to the row.
- [ ] Fix now opens the New Task dialog prefilled and never a terminal.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 7: Org, assistant page, Last night, new-assistant wizard

Slug `org`. depends_on: 5. Requirement FR-01.71 (FOLD).

### Scope

Prototype: `js/screens/org.js`, `css/screens/org.css`, `css/desk-more.css`.
Org: dark panels with light cards inside (no white card directly on the photo,
no coloured top edge), org chart with connectors and the `You` node, assistants
in one panel with equal-height cards, "Last night" with a hint. Assistant page
(`client/src/pages/AssistantPage.tsx`), inventory ("Last night") and the
new-assistant wizard are not redesigned but use the same elements at every
width: the Org panel look, the shared segmented control for watches / proposes
/ acts, the shared button sizes, hairline rows, and a single column with
actions in a sheet on the phone. The "Organization documents" box has the
same width and corners as the other panels. The assistant page keeps its
styles on a direct load of its URL. The only mockup is the prototype; for pages
it does not show, this text and the look of its `#/org` screen apply.
Baselines: none.

Assistant page, element by element (brief decision 10, no own variants):
- every box ("Its job", Settings, Doing now, Waiting for you, What it learned,
  What it finished): the Org panel with the same padding, corners and heading;
- Settings: hairline rows as on the Settings page, label and value aligned, the
  shared small button for each Edit, "Make inactive" and "Archive";
- Stage watches / proposes / acts: the shared segmented control;
- Waiting for you: the Inbox row card with its actions (built in unit 5);
- primary actions ("Fold into the skill"): the standard primary button;
- title bar: the same PageHead controls as the other pages.

### Acceptance criteria

- [ ] No Org panel has a coloured top border and all panels share one width at 1440.
- [ ] The assistant page at 1440 has no white card whose parent is the photo background.
- [ ] At 390 every settings row of the assistant page is one column and each Edit is a 44 px target.
- [ ] The stage control is the shared segmented control at all three widths.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.
- [ ] Each part of the assistant page uses the element named in the scope: the same component or class as on the page it comes from.

## Unit 8: Ship's Log and Projects

Slug `shipslog-projects`. depends_on: 3. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/log*.js`, `js/screens/projects*.js`, matching
`css/screens/`. Ship's Log: grade card collapsed by default, "Why an A?"
expands in place; the logbook as one grid with fixed columns (date, kind,
title, FR, gates, commit), two lines per row under 760 px; right column 392 px
at 1440; header search. Projects: general improvements and the phone layout;
project settings and Remove use the shell sheet. Do not change the logbook's
navigation (unit 3 owns it). Baselines: ships-log.png, projects.png.

### Acceptance criteria

- [ ] Logbook cells of every row share the same left edge per column at 1440, 820 and 390.
- [ ] The grade details are hidden until "Why an A?" is used.
- [ ] Every project action of the desktop page is reachable at 390 touch.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 9: Settings, Diagnostics, More

Slug `settings-diag-more`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Prototype: `js/screens/settings*.js`, `js/screens/diagnostics.js`,
`js/screens/more.js`, matching `css/screens/`. Settings: only today's cards; on
the phone a list that opens one card per page, a control below its help text
instead of beside it; task states as light rows with hairlines inside one card,
the colour dot showing the chosen colour. Diagnostics and More: general
improvements and the phone layout. Baselines: settings.png, diagnostics.png.

### Acceptance criteria

- [ ] At 390 in Settings every control's top is below its help text's bottom.
- [ ] No Settings input is below 16 px on touch.
- [ ] Every Settings card of the desktop page can be opened at 390 and left again with Back.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 10: A failed build gate leaves the served client untouched

Slug `build-staging`. depends_on: none. Requirement FR-01.38 (FOLD).

### Scope

Carried over from wave 1 (`IMPLEMENTATION-NOTES.md`). The first-load budget and
the hash check run after `vite build` has already rewritten `client/dist`.
Build into a staging directory and swap it in only after the gates pass (mind
open file handles on Windows), and correct the message of
`scripts/start-server-production.*`. Baselines: none.

### Acceptance criteria

- [ ] Given a build that fails a gate, Then `client/dist` is unchanged and the script says so truthfully.
- [ ] Given a passing build, Then `client/dist` holds exactly the new files, on Windows with the old server running.

## Unit 11: Installable app (PWA)

Slug `pwa`. depends_on: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10. Requirement: MINT-vs-FOLD
decided in the unit (candidate: a new requirement "Installable app").

### Scope

`vite-plugin-pwa` or a hand-written service worker if a review prefers it.
Precache only versioned static assets (including every lazy chunk) and a shell
without user data; list the precache content in the unit result. Never cache
`/api`, WebSocket or terminal traffic, and add no runtime cache for other
responses. Define when a new worker takes control and how it works with wave
1's one-time self-reload (`client/src/lib/lazyPage.ts`); an open tab is told
once. The worker script and manifest stay `no-cache`
(`server/src/core/static-delivery.ts`). Ship a kill switch: a documented way to
serve a self-unregistering worker. Install entry on the More page and in
Settings; on iOS and iPadOS it shows the Share, "Add to Home Screen" steps;
hidden when already running installed. Remaining iOS meta tags and splash (the
top bar is unit 0; do not undo it). Offline: the shell opens and says it is offline; the
terminal stays online only. Test only on the isolated stack. Baselines: only
settings.png.

### Acceptance criteria

- [ ] On the production build the DevTools protocol call `Page.getInstallabilityErrors` returns none and the worker controls the page.
- [ ] With the network off, opening a deep link renders an offline notice without user data, not a blank page.
- [ ] No `/api` response is ever answered from or stored in Cache Storage.
- [ ] After a new build the next visit runs the new version without a manual cache clear.
- [ ] Given a tab open across a new build, When it opens a screen it had not loaded, Then it reaches the new version and not an old cached start page.
- [ ] Given the kill switch is served, Then the next visit unregisters the worker and clears its caches.
- [ ] The worker script and manifest are served with `no-cache`; the first-load budget still passes.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 12: Motion and loading placeholders

Slug `motion-skeletons`. depends_on: 1, 2, 3, 4, 5, 6, 7, 8, 9. Requirement
FR-01.64 (FOLD).

### Scope

Page transitions only where they mean something and none under reduced motion
(motion tokens only, CLAUDE.md Conventions). Skeleton placeholders for the
lists that load over the network (board, inbox, triage, projects) replacing
blank states. Baselines: any desktop baseline whose only change is a loading
state; none expected.

### Acceptance criteria

- [ ] Under `prefers-reduced-motion: reduce`, after a navigation no element is mid-transition (opacity or transform) and each screen shows its loading, ready or error state in full.
- [ ] Cumulative layout shift stays under 0.1 on board, inbox and triage when the data arrives.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.

## Unit 13: Accessibility audit

Slug `a11y-audit`. depends_on: 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12. Requirement
FR-01.38 (FOLD).

### Scope

Add `@axe-core/playwright` as a dev dependency. Audit board, task detail
(Mission and Terminal), inbox, triage, projects, Ship's Log, org, assistant
page, settings, diagnostics and more at 390, 820 and 1440: focus order, visible
focus, names and roles, contrast of text and controls. Serious and critical
findings are fixed; a finding inside the xterm DOM is recorded with its reason
and excluded by selector; lesser findings are fixed or recorded. If the fixes
outgrow one unit, record the rest as findings for follow-up iterates.
Baselines: only where a contrast or focus fix changes a desktop screen, each
named in the unit result.

### Acceptance criteria

- [ ] axe reports no serious or critical violation on the listed screens at 390, 820 and 1440, apart from the recorded xterm exclusions.
- [ ] Every action on those screens is reachable by keyboard with a visible focus.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.
