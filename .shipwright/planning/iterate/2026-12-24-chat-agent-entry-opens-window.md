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

## Affected boundaries
None on disk or on the wire. Client only.

## Out of scope
The Agents window itself, the info panel's entry, shells, finished agents (they are not in the strip).

## Tests
- Unit: the slot (registers per place, active place wins, unregister, no provider gives false); `ChatRunning` (agent click with a known agent opens and does not select a step; unknown agent selects the step; shell selects the step).
- Browser: extend `client/e2e/flows/chat-progress.spec.ts` or the Agents window spec: with a running agent, a click on the strip entry opens the Agents window with that agent's detail, at desktop and phone width; closing returns the focus to the entry.

## Confidence Calibration
- **Boundaries touched:** none.
- **Empirical probes run:** to fill after the build.
- **Test Completeness Ledger:** to fill after the build.
- **Confidence-pattern check:** to fill after the build.
