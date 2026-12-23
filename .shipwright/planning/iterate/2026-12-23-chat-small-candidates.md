# Chat and phone polish: interrupted turn notice, switch knob, header at 600 px, one stale browser test

- **Run:** iterate-2026-12-23-chat-small-candidates
- **Type:** change, small
- **Spec impact:** ADD three criteria (FR-01.86: one; FR-01.38: two)

## What changes
1. **Interrupted turn.** When a chat is shown from its session file (no running Claude process) and its last turn was cut off (the last entry is a message of the user without any answer, or a step without a result), a muted line "This turn was interrupted" stands at the end of the conversation. It goes when a new turn starts. A turn the user stopped already reads "Request interrupted" and gets no second line.
2. **Switch knob on a phone.** The knob of a switch that is off sits inside the switch, at the left end and vertically centred. First reproduce at 390 px on the Remote Control row of a task's info panel and in Settings; if no switch is off place today, the unit adds the guarding test only and says so.
3. **Task header at 600 px.** Title and controls of the task page's header fit at 600 px; no sideways scroll, nothing cut off. First reproduce; same rule as point 2 if nothing is wrong.
4. **Stale browser test.** `client/e2e/flows/V9-mobile-a11y-guards.spec.ts` (about line 143) expects the painted Agents pill to be 44 px high. Since the tablet sizes change the pill is painted compact with a 44 px hit area (`client/src/styles/mission-sidebar.css`, `.env-row .env-pill-btn::after`). The test measures the hit area instead; its title stays.

## Not in scope
- Running the tablet-touch browser project in CI (a workflow change; the operator decides it separately).
- Tablet pictures in the gated visual capture (a tool of another repository).
- The stop button: it already is a 28 px circle.

## Acceptance criteria
See `iterate-2026-12-23-chat-small-candidates/ac.json` (three added).
