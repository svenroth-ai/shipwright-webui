# Iterate Spec: board-phone (campaign mobile-app, unit 1)

- **Run ID:** iterate-2026-12-08-1-board-phone
- **Type:** feature
- **Complexity:** medium
- **Status:** implemented

## Goal
The Task Board feels like an app on a phone and a tablet and stays as it is on a desktop with a mouse.

## Acceptance Criteria
- [x] AC1 At 390 touch a card moved Backlog to In progress from its menu offers Undo; Undo puts it back;
      the session state is unchanged.
- [x] AC2 A failed move offers nothing; a second move of the same card withdraws the first Undo, which
      never overwrites the newer column.
- [x] AC3 At 390 touch a sideways swipe changes the column and the segmented control follows.
- [x] AC4 The phone filter sheet offers every filter of the desktop bar, plus view and row density.
- [x] AC5 At 390 and 820 touch a collapsed lane takes one line and stays collapsed after a reload.
- [x] AC6 A lane hidden in the board filter is not shown, the filter says so, and it survives a reload.
- [x] AC7 At 390 and 820 touch at most 12 px plus the safe area remain below the columns; desktop unchanged.
- [ ] AC8 Visual review PASS (screenshots, brief section 9).

**Pre-build AC record (Step 2a):** frozen in `iterate-2026-12-08-1-board-phone/ac-record.jsonl` (mode auto).

## Spec Impact
- **Classification:** modify
- **ADD:** FR-01.38 (AD)-(AK)
- **MODIFY:** FR-01.38 (G): the phone no longer uses the side-scrolling carousel
- **REMOVE:** none

## Out of Scope
Task Detail, Inbox, Triage and Projects screens (later units); any server or API change.

## Design Notes
Reference: signed-off prototype (`Spec/prototype-app`, board screen).
Not built, or different, with reason:
- Long press opening the card menu: the card keeps its menu button; a long press is the drag gesture on tablets.
- A launch button in a lane strip: the dependency check runs only inside the opened card, so the strip names
  the next step and the opened card launches it.
- Undo only on phone and tablet; none for a move that reopens or ends a session, nor for the menu's
  "Move to backlog" and "Close" (they change the session state, which a column move cannot restore).
- A mouse window of 600 to 1199 px gets the tablet board (lane strips, lane filter, Undo, narrow bottom
  gap), because the shell already treats that width as a tablet; "desktop unchanged" holds from 1200 px.
- Tablet keeps three columns (the prototype scrolls wider columns sideways); card titles wrap in full
  there, and the card menu rows share one 44px height (visual review follow-up).
- No drag and drop on the phone: with one column on screen there is nowhere to drop.
- A window between 600 and 767 px (not a phone) keeps the side-scrolling columns.
- No Undo for a move whose way back would put the card into Done (Done has its own question).
- Undo is a plain column move back; it leaves the session state alone, and the card then carries an
  explicit column choice, as after a move back by hand.
- Accepted limit: the column route has no conditional write, so a change made in another window between
  Undo's fresh read and its write can be overwritten.

### Element-by-element comparison with the prototype

Brought in line: segmented control (active and inactive contrast), funnel filter
button (filled while something is filtered or hidden), line naming the active
filters, card status icon on the first line, larger card menu button, card
spacing, card action sheet (task name, icons, sub-pages, Cancel), filter sheet
("All" rows, checkbox and radio style, equal footer buttons), grouped list rows,
dashed empty column, flat empty card, teal focus ring in dialogs, Undo toast
right of the sidebar, fade on a cut lane. On/off rows use the shared switch,
drop-downs in the form sheets the shared chevron style (both from unit 9).
Lane strips carry a segment per step: a bar under the line on a phone, short
marks after the count on a tablet.

### Style changes that reach beyond the board

- Focus ring in any dialog or sheet: accent colour on phone, tablet and touch.
- Phone app bar of every page: rows align to the top (`align-content`), so a
  one-row bar sits 1px higher (checked on Board, Inbox, Triage, Projects, More,
  Settings, Diagnostics and Org; Task Detail has its own bar).
- Every bottom sheet: title 16px on one line with an ellipsis; action rows 16px
  on touch; toasts 16px on touch and right of an inline sidebar.
- Every form sheet: cannot be dragged and has no grab handle; it stays a bottom
  sheet when the phone is turned.
- Every create button: 44px high on a coarse pointer, and the split button's
  caret 44px wide (guard #26).
- On touch, whatever a finger can press on the board is drawn at least 32px
  (44px tap area): card Launch/Resume and menu, opened lane cards, the list
  table, dialog close, tag remove, the autonomy choice; the delete and
  end-session questions have 44px buttons. A mouse keeps the desktop sizes.
- "Clear filters" on the phone also brings hidden lanes back, because a hidden
  lane counts in the line beside it.

Left as they differ, with the reason:

- Header and tab bar belong to the shell, which was accepted before this
  campaign: project chip instead of a title, Plain Claude button, split create
  button after the search button's place, all tab labels white.
- Cards and rows keep the app's own project chip, state dot and phase badge.
- List titles may take two lines (the prototype cuts them after one).
- Tablet keeps three columns and the desktop title bar and card menu
  (desktop look with touch sizes); the prototype shows two columns and a peek.
- Lanes follow the unit text (collapsible strips), not the prototype's one chip.
- Not built because the app has no such value: session id on a backlog card.

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Lane header / lane filter | Lanes and filter on next load | localStorage JSON `webui.boardLanes` |
| Phone column switch | Phone board on next mount | sessionStorage string `webui.boardPhoneColumn` |

## Confidence Calibration
- Boundaries: `localStorage` "webui.boardLanes" and `sessionStorage` "webui.boardPhoneColumn" (writer and reader are both this client).
- Probe 1, storage holds a value and then refuses a write: **finding**, the old stored value won over the new choice. Fixed in `lib/boardLanePrefs.ts`; test extended.
- Probe 2, unreadable or foreign values (null, empty, non-JSON, array, wrong types, unknown column name): no finding (unit test; `readColumn` accepts known columns only).
- Probe 3, real round trip across a page reload in a real browser (E2E 116, collapse and hide): no finding.
- Not probed: two tabs writing at once (last write wins, display preference only).
