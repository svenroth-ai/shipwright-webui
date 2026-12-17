# Mini-Plan: lost-controls

Run ID: iterate-2026-12-17-lost-controls (change, medium). Spec: `2026-12-17-lost-controls.md`.

## Files
1. Launch cancel (new behaviour, smallest first)
   - edit `client/src/contexts/LaunchCoordinatorContext.tsx`: new optional prop `scopeKey`; `CancelReason` gains `"task-change"`; when `scopeKey` differs from the stored one during render, clear `pendingLaunch` and set `lastCancelReason = "task-change"` (derive-state-in-render, so a launch dispatched by a child effect in the same commit as the switch is NOT cleared; StrictMode-safe because no effect cleanup is involved).
   - edit `client/src/pages/TaskDetailPage.tsx`: pass `scopeKey={taskId}`.
   - tests: `LaunchCoordinatorContext.test.tsx` (new or extend): dispatch for A, rerender with scopeKey B -> pending null, reason `task-change`; same key rerender keeps it; a dispatch after the switch survives; timeout path unchanged. Fails without the fix.
2. Inbox dismiss (ask_tool only)
   - new `client/src/pages/inbox/useAskDismiss.ts`: builds its own `useMutation` around `dismissInboxItem` (deviation: about 12 existing tests mock `hooks/useExternalInbox` without a `useDismissInboxItem` export, so the hook module cannot be used there; the query key moved to `hooks/inboxQueryKey.ts`); returns `{ dismiss, dismissing }` for an `ask_tool` item, `null` otherwise.
   - edit `InboxCard.tsx` (call the hook, pass `onDismiss` to row and dialog), `InboxRow.tsx` (optional `onDismiss`: last action `{id:"dismiss", label:"Dismiss", icon:X, danger:true}`), `InboxDetailDialog.tsx` (optional `onDismiss`: `ax-btn2` "Dismiss" in the foot, closes the details).
   - edit `InboxPage.test.tsx` stale assertion text (the removed "dismiss-tu-A" check) to the new decision; new `InboxCard.dismiss.test.tsx`: ask_tool row exposes Dismiss and POSTs the toolUseId; text_question/terminal_prompt/phase_gate rows do not; details button works; pending disables. Fails without the fix.
   - no change to `InboxPage.tsx`, `AssistantItems*`, `components/org/*` (draft #769 is merged, but these stay untouched).
3. PR pill
   - new `client/src/components/external/mission/MissionPrStatus.tsx`: `usePrStatus(prUrl)` -> `.mc-pill` with `data-status` (merged ok, open warn, closed err, draft none); renders nothing for `unknown`/error/no URL; only `https://` URLs.
   - edit `MissionArtifactBody.tsx` (pill after the `#N` link in the Pull request row) and `RunResultCard.tsx` (pill after the `#N` link, only when the link is a real https link).
   - tests: `MissionPrStatus.test.tsx` (4 states, unknown, error, non-https) + presence in both hosts. Fails without the fix.
   - CSS: one rule in `styles/mission-result.css` for spacing only.
4. Spec + changelog + docs: edit `spec.md` FR-01.04 AC08 and FR-01.10 AC04 (frozen texts), CHANGELOG drops under `CHANGELOG-unreleased.d/`, ADR decision drop (F3), architecture.md update line if a convention note is warranted.
5. E2E: `client/e2e/flows/127-lost-controls.spec.ts` via `isolated-stack.mjs`: dismiss ask_tool row end to end (desktop menu, phone sheet), PR pill via a fulfilled status route in the browser; screenshots phone and desktop.

## Work order
launch cancel -> inbox dismiss -> PR pill -> spec/changelog -> e2e + visual QA -> reviews -> finalization.

## Test strategy
Vitest for all three (each red before the fix: confirmed by running against the unchanged code first); Playwright for dismiss and pill. Visual baselines: inbox and mission baselines are not expected to shift because the new controls appear only on hover/menu or when a PR with status exists; verified by running the visual gate locally where available and by the Linux CI gate.

## Alternative considered
Launch cancel via `key={taskId}` on the provider (remount the whole page body on task switch). Rejected: it also resets EditorHost scope, terminal and other task-local state on every switch and changes mount timing of the sessionStorage hand-over effect; the render-time scope check touches only the coordinator.
Dismiss as a hover-zone button: rejected (changes the decided row anatomy and primary action of mobile-app unit 5).
