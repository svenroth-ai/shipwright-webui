# Mini-plan: one decision mechanism for assistant items and Shipwright 2.0 rows

Run: iterate-2026-12-30-sw-inbox-one-decision

1. `client/src/lib/heldDecision.ts`: the generic hold/failure/re-read hook, moved out of `useItemDecision`.
   `client/src/components/common/DecisionNotes.tsx`: the lines under the buttons. Neither imports from
   `assistant-items` nor from the 2.0 path.
2. `useItemDecision` and `ItemDecisionNotes` become thin users of 1, behaviour unchanged.
3. `pages/inbox/useSwDecision.ts` + `SwInboxRow.tsx`: a 2.0 confirmation offers Approve in row, menu, swipe
   and details; `SwActionPanel` decides through the same hook.
4. Server: `confirmation_fingerprint` passes from the export to `sw decide`; a killed write is reported as
   outcome unknown.

Held, not in this iterate: Resume for a stop with answer kind `resume` (changes a frozen criterion).
Written answers of a stop stay in the details only (no counterpart in the row places).
