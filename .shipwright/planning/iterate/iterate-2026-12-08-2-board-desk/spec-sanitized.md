# Iterate Spec: board-desk

- **Run ID:** iterate-2026-12-08-2-board-desk
- **Type:** change
- **Complexity:** medium
- **Status:** built

## Goal
The Task Board on the desktop matches the signed-off prototype, and no project picker opens by itself behind the
New Task or Plain Claude form.

## Acceptance Criteria
- [ ] At 1440 the three columns are each 300 to 400 px wide and the group is centred within 2 px.
- [ ] A pipeline or campaign strip is one line until it is opened.
- [ ] At 1440 each lane collapses to one line and hides through the board filter; the filter shows that something
      is hidden; the choice survives a reload.
- [ ] New Task and Plain Claude open at 390, 820 and 1440 without any picker opening by itself.
- [ ] Visual review of brief section 9: PASS (run by the campaign coordinator).

**Pre-build AC record (Step 2a):** frozen in `iterate-2026-12-08-2-board-desk/ac-record.jsonl` (mode auto). Two
existing criteria changed without an operator: FR-01.38.AC03 (column width) and FR-01.33.AC08 (campaign card
collapsed by default is now the one-line strip).

## Spec Impact
- **Classification:** modify
- **ADD:** four criteria on FR-01.38, one on FR-01.01
- **MODIFY:** FR-01.38.AC03, FR-01.33.AC08
- **REMOVE:** none

## Out of Scope
Task Detail, Inbox, Triage and Projects screens (other units); any server or API change.

## Design Notes
Reference: signed-off prototype (`Spec/prototype-app`, board screen,). New rules are in
`client/src/styles/board-desk.css`; strips, lane collapse/hide and the board filter are the ones unit 1 built.

Not built, or different, with reason:
- Strips keep unit 1's arrangement: stacked under a lane heading, next step as text. The prototype puts pipeline
  and campaign strips side by side without headings, with a button in the strip.
- The list keeps today's columns; the prototype's group rows and Project column are not built (redesign only).
- A campaign is dismissed from its opened card, as in the prototype.
- Columns reach the lower edge (prototype and tablet) instead of ending below the last card; the mouse bottom gap
  is 24 px instead of 32 px.
- Below three times 300 px of room the columns shrink further rather than scroll sideways.
- The German lane toggle "erledigt" / "anzeigen" is older text and is not touched.

## Self-opening project picker
Cause found in the browser: choosing "New task" in the All-projects menu opened the dialog while the menu was still
closing; the menu then moved the focus to its own button behind the dialog, and the next Space or Enter opened the
project menu over the form. `hooks/useDialogHandoff.ts` opens the dialog only after the menu has given focus back.
Whether this is exactly what the owner saw on the iPad cannot be proven in Chromium; owner check needed.

## Affected Boundaries
n/a: no serialized format changes. The existing browser keys for lane preferences and campaign card state are
read and written as before.

## Confidence Calibration
- **Boundaries touched:** none (browser layout only).
- **Empirical probes run:** see the test completeness ledger; real-browser specs on the isolated stack.

## Verification (medium+)
- **Surface:** web
- **Runner command:** `node e2e/isolated-stack.mjs --project=chromium e2e/flows/117-board-desk.spec.ts`
- **Evidence path:** `.shipwright/runs/iterate-2026-12-08-2-board-desk/surface_verification.log`
