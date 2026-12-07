# Mini-Plan (run_id iterate-2026-12-07-assistant-work-ui)

## Files and steps
1. Server, derived session state: new `external/assistant-work/session-view.ts`
   (`workSessionState(task, pty)`: not done, `assistantWork`, live pty is Claude Code ->
   `screenWaitsForYou(peek)` ? `waiting_for_you` : `running`). `withLiveSession` adds it, so every
   task response (list, get, transcript, mutations) carries it. Test: shell pty, done card,
   ordinary card -> absent.
2. Server, Inbox: `assistantSessionNotices` also emits `noticeKind: "waiting"` for work cards in
   `waiting_for_you`, unless the Inbox already holds a question entry for the task. Test.
3. Server, items: `workProposalTexts` returns `{text, matches}`; the items view sets
   `work: "startable" | "mismatch"`. Type mirrored in `types/org-items.ts`. Test.
4. Client, Done: `lib/workSession.ts` (predicates) + `useCloseGuard` hook with
   `ConfirmEndSessionDialog`; used by board drag, card menu (move + close), list close, header menu
   close. `useSetBoardColumn` gets a `close` flag (calls `/close`, optimistic done). Tests per path.
5. Client, CTAs: `OpenTerminalButton` replaces Launch/Resume on card, list row and detail header
   while `assistantWorkSession` is set; failure recovery and the feed's "Answer" are hidden. Tests.
6. Client, Waiting chip on the card; Inbox row model for `waiting`. Tests.
7. Client, proposals: `assistantItemModel` (label, chip, title, sentence, canApprove, note); the
   three surfaces hide `reason` for work proposals. Tests.
8. Playwright flow spec, spec.md ACs, architecture note.

Grandfathered files (TaskCard, TaskList, externalApi) must not grow past their baseline: new logic
goes into new small modules.

## Test strategy
Vitest per step (server and client), one Playwright flow against the isolated stack with stubbed
task list and items routes.

## Alternative approach
Client derives "running" from `assistantWork` plus `liveSession` with no server change. Rejected:
`liveSession` is pty existence, so a plain shell opened after the session ended would still hide
Resume, and the prompt on screen is only visible to the server.
