# Mini-plan — iterate-2026-12-03-watcher-under-session

## Files
- new `client/src/pages/inbox/watcherPlacement.ts` — pure: `isWatcherItem`, `inboxListed` (drops `question: "gone"`),
  `placeWatcherItems(groups, watchers, tasksById, projectsById)` -> groups with `watchers` (paired by session uuid, or
  plain), `withWatcherCounts(counts, n)`, `watchersShownUnder(filter)`.
- edit `client/src/pages/inbox/types.ts` — `ProjectGroup.watchers?: PlacedWatcher[]` (`{ item, pairedWith: { sessionUuid,
  rowId } | null }`).
- new `client/src/pages/inbox/WatcherInboxItem.tsx` — the row (pair or plain) + its own detail sheet (sibling).
- edit `client/src/pages/inbox/AssistantItems.tsx` — export the row so both places share it; the page passes it only the
  non-watcher items.
- edit `client/src/pages/inbox/InboxRow.tsx` / `InboxCard.tsx` — an `id` on the row (`inbox-q-<key>`), the target of the
  pair's `aria-describedby`.
- edit `client/src/pages/inbox/InboxProjectSection.tsx` — after each session's rows its paired watcher items; plain
  watcher items after the sessions.
- edit `client/src/pages/InboxPage.tsx` — split items, place watchers after filtering, counts, empty state, group list
  shown when only watchers exist.
- edit `client/src/components/assistant-items/assistantItemModel.ts` — `itemSentence(item, { above })` wording for a pair.
- edit `client/src/styles/assistant-items.css` — `.ax-pair`, `.ax-pair-hook` (mockup values).
- tests: new `watcherPlacement.test.ts`; rewrite `AssistantItems.watcher.test.tsx` (pair, plain, unassigned, gone hidden,
  not in Your assistants, filter); update e2e `assistant-watcher-items.spec.ts` (route the inbox + tasks reads to get a
  session row; pair at 375 px; gone hidden; plain).
- spec `.shipwright/planning/01-adopted/spec.md` FR-01.71: AC65/AC66 reworded, one AC added, one Updates sentence.
- WU 12 design-decision note: the superseding note lives in this run's ADR and the mini-plan of WU 12 gets a pointer line.
- CHANGELOG fragment (Changed).

## Work breakdown
1. `watcherPlacement.ts` + unit tests (pairing by `sessionTaskId` == session group `taskId`, the last session group of
   that task; orphan -> task's project or Unassigned; group created when missing; totalItems includes watchers; gone
   dropped).
2. Row id on InboxRow; WatcherInboxItem (pair/plain) reusing the AssistantItems row markup.
3. InboxProjectSection + InboxPage wiring; counts and empty state.
4. CSS.
5. Tests (unit + e2e), spec, ADR, changelog.

## Component hierarchy
InboxPage -> InboxGroupList -> InboxProjectSection -> [ReminderCard*, (session: InboxCard* + WatcherInboxItem(pair)*)*,
WatcherInboxItem(plain)*]; InboxPage -> AssistantItems (non-watcher items only).

## Data model
None (client-only).

## Test strategy
Vitest for placement and page rendering; Playwright flow at 375 px and desktop for pair/plain/gone.

## Alternative approach
Render the watcher items inside `useInboxData` as a new `InboxItem` kind (`watcher_answer`) so they flow through
`InboxCard`/`inboxRowModel`. Rejected: `InboxItem` is the server's `/api/external/inbox` contract (exhaustive kind
switches, schema-sync tests); mixing Leadwright items into it would widen that contract for a client-only placement, and
the actions/sheet already exist as `AssistantItemActions`/`AssistantItemDialog`.
