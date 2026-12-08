# Sub-Iterate: 1 — Board on phone and tablet

Complexity: medium

## Scope

Slug `board-phone`. depends_on: none. Requirement FR-01.38 (FOLD).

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

The brief is the real spec: `.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md`.
Read sections 2 to 5 and 7 to 9 before you start; the hard rules of section 7
bind this unit. Prototype paths are relative to
the prototype folder (not in git, read
only). Read `IMPLEMENTATION-NOTES.md` there first. Re-read every cited path
before relying on it. English only. A unit that changes the UI passes the
visual review of brief section 9 before its pull request is merged. That is
part of this unit's own work: run it yourself, and without a PASS never write
`status: "complete"` to `result.json` - write `status: "failed"` with the
review findings as the error.

## Acceptance Criteria

- [ ] Given a card moved from Backlog to In progress from its menu at 390 touch, When Undo is tapped, Then it is in Backlog again and its state is unchanged.
- [ ] Given a failed move or a second move of the same card, When the first toast is used or shown, Then no newer column is overwritten.
- [ ] Given the board at 390 touch, When the user swipes, Then the column changes and the segmented control follows.
- [ ] Given the filter sheet, Then it offers every filter the desktop bar has.
- [ ] At 390 and 820 touch a collapsed lane takes one line and stays collapsed after a reload (Campaigns and Pipelines).
- [ ] With "hide campaigns" or "hide pipelines" set, that lane is not shown, the filter shows that something is hidden, and the choice survives a reload.
- [ ] At 390 and 820 touch the space between the board columns and the tab bar (or the bottom edge) is at most 12 px plus the device safe area, counted once; the desktop spacing is unchanged.
- [ ] The visual review of brief section 9 returned PASS and its report is in the unit's screenshot folder.
