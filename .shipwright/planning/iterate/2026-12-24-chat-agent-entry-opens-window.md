# Iterate: the agent entry above the message field opens the Agents window on that agent

- **Run:** iterate-2026-12-24-chat-agent-entry-opens-window
- **Type:** change · **Complexity:** small · **Requirement:** FR-01.86
- **Ordered by:** the operator on 23 December 2026 ("the link of a subagent in the status strip and the link in the info panel go to different places") and confirmed on 24 December 2026 ("ja (aber der agent wäre offen ...)": the window opens and the clicked agent is the one selected).

## Why
A running agent is reachable from two places: the entry above the message field and the "agents running" entry of the info panel. The first opened the agent's step, the second the Agents window. Two targets for the same thing.

## What changes
1. Selecting a running agent above the message field opens the Agents window of the place the chat is shown at (Mission tab or Files & Chat tab) with that agent selected.
2. When the window does not know the agent yet (its list is read from the session and can lag by a moment), the entry does what it did before: it selects the agent's step. The window's list is refreshed by that attempt, so the next click opens the window.
3. Shell entries are unchanged: they select their step.
4. Closing the window returns the focus to the entry.

## Criteria
- MODIFY: Given a running agent shown above the message field, when the user selects it, then the Agents window opens with that agent selected, the same window and the same view the info panel's agents entry opens, with its task, what it is doing now, its recent steps and, once it has finished, what it returned; when the window does not know the agent yet, its step is shown instead; and when the window is closed, the focus returns to the entry that was selected.
- MODIFY: Given a wide screen with the info panel beside the chat, when the user selects a running shell above the message field, or a running agent the Agents window does not know yet, then the panel shows its step and the conversation stays as it was: no activity line opens, no hidden line comes back and the conversation does not scroll; and when the step is closed, the focus returns to the entry that was selected.

## Design
- New `client/src/components/external/agentsWindowSlot.tsx`, the same pattern as `stepDetailSlot.tsx`: a page-scope registry in a React context. A host registers the `openFor` of its `useMissionAgents` controller under its `ChatPlace` (`MissionBody` as "mission", `FilesTerminalSides` as "home") in a layout effect and removes it on unmount. `useAgentsOpener()` returns `(ids: string[]) => boolean`: it takes the controller of the active chat place (`useActiveChatPlace`), tries each id with `openFor` and returns true at the first that opens; false when no host is registered or no id is known.
- The provider is mounted beside `StepSelectionProvider` in `pages/TaskDetailPage.tsx`. Without a provider the opener returns false, so a chat on its own keeps today's behaviour.
- `ChatRunning.tsx`: an agent entry carries the ids to try (the agent's task id, then the id of its tool item). On click: `opened = open(ids)`; when false, `store.select(itemId, true, button)` as today. A shell entry is untouched.
- `useMissionAgents.setOpen` already remembers `document.activeElement` as the element to return the focus to; the clicked button has the focus, so nothing is added there.
- `components/chat/` must not be imported from `components/external/` (the existing fence test); the slot knows nothing about the chat.

## Revision after the first build (binding; wins over "Design" where they differ)
1. **Phone.** A phone shows one pane, so the right card of Files & Chat is hidden while the chat is on screen. Its Agents window is hosted (controller, registration, close-on-hide) while the card OR the chat beside it is on screen (`chatOnScreen`); nothing is read in the terminal view or on a hidden tab. The Mission tab never shows the chat on a phone.
2. **A freshly started agent.** The Files & Chat host reads the agents list only on entry, focus and task-state change, so it does not know an agent that started a moment ago. The opener is therefore asynchronous: `openForFresh(ids, from, wanted)` of `useMissionAgents` looks in the current list, then rescans once (`refetch({ cancelRefetch: true })`) and looks in the fresh result; only when the agent is still unknown, or the rescan fails, does the entry select the step. The synchronous `openFor` and its callers are unchanged.
3. **Races.** While an attempt is pending a second click on the same entry does nothing; when the entry is gone or the user picked another entry meanwhile, nothing opens. The window returns the focus to the clicked entry, which is passed explicitly.
4. **Stated limits.** When the host's very first read is still in flight at the click, the rescan joins it and the entry can fall back once. On a very large session the rescan takes a moment and the window opens after it, without a loading indicator.

## After the code review (pin 16b1a482a, pass with one medium and four low findings; all fixed in e154449d6)
- The opener answers `opened`, `unknown` or `left`. The entry selects the step only on `unknown` (a failed rescan included). `left` (the place was left, the host unmounted, the entry is gone, another entry or a step line was picked meanwhile) does nothing.
- The fresh path opens the window without a second read: exactly one rescan per click.
- The entry's button carries `aria-busy` while its attempt is pending.
- The browser test hands the real list only to the read that follows the click and asserts the window at that first click with exactly one request.

## Second code review (pin e52bedb42, pass; all five earlier findings resolved, two new low findings)
- Stale test names and a stale fixture comment: fixed. The browser test now also waits until no agents read has arrived for 1.5 seconds before it arms the count, so a late background read cannot be counted as the click's.
- Accepted as a stated limit: the double-click guard is keyed by entry, not by place. Clicking the entry, switching the tab while the rescan runs and clicking the same entry there again within that moment opens nothing; the next click works.

## Affected boundaries
None on disk or on the wire. Client only.

## Out of scope
The Agents window itself, the info panel's entry, shells, finished agents (they are not in the strip).

## Tests
- Unit: the slot (registers per place, active place wins, unregister, no provider gives false); `ChatRunning` (agent click with a known agent opens and does not select a step; unknown agent selects the step; shell selects the step).
- Browser: extend `client/e2e/flows/chat-progress.spec.ts` or the Agents window spec: with a running agent, a click on the strip entry opens the Agents window with that agent's detail, at desktop and phone width; closing returns the focus to the entry.

## Confidence Calibration
- **Boundaries touched:** none on disk or on the wire. Client only; one test fixture switch on the server.
- **Empirical probes run:** browser test with a deliberately stale agents list and no reload: the first click opens the Agents window on the agent with exactly one read, on chromium, mobile-chromium and tablet-touch; with the rescan disabled the test fails. Gated capture of the opened window at desktop and phone width, approved by the visual reviewer.
- **Test Completeness Ledger:** `.shipwright/runs/iterate-2026-12-24-chat-agent-entry-opens-window/ledger.json`, 9 behaviours, all `tested`; 0 untested-testable.
- **Confidence-pattern check:** depth: the first build's own browser test hid the stale-list defect behind a reload; it was found while preparing the capture and is now pinned by a test that cannot pass by luck. The code review found five further defects of the asynchronous path, each fixed with a test that failed before. Breadth: slot, controller, strip, phone host and the browser at three widths are covered. Not proven in a browser: the Mission tab's rescan path (its list knew the agent) and the detail's content when opened from the strip (unchanged AgentDetail).
