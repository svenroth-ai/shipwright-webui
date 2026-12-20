# Iterate Spec: chat-mission-tab

- **Run ID:** iterate-2026-12-20-chat-mission-tab
- **Type:** feature
- **Complexity:** medium (classifier: small, fall-through; raised by the scout: a new way of showing one live component in two places of a guarded page, the Mission layout and its width rules, visual baselines of the Mission tab)
- **Status:** done
- **Series:** unit 3c of the native-chat feature (1 server engine, PR #777; 2 chat screen, PR #778; 3 Settings switch and start in the chat, PR #779; 3b slash commands, PR #780; 3c this unit: the chat in the Mission tab; 4 hand-over between chat and terminal in the right info panel, history after a restart). Serial iterates, one PR each, no campaign.

## Goal

When a task is shown as a chat, the Mission tab shows that chat in its middle column, between the overview on the left and the info panel on the right, in place of the read-only activity feed. It is the same chat as in the "Files & Chat" tab: switching tabs keeps the text being typed, the reading position, attachments, pending cards and the one connection to the server. A task shown as a terminal is unchanged.

## Background

The operator's decision for the feature: with Chat selected, the chat window appears in both places, where the Mission tab shows the transcript today and where the terminal is. Units 2 and 3 put the chat in the terminal's place only.

Scout findings (2026-12-20, this worktree):

- The workspace row (files, centre pane, viewer) is always mounted and hidden with CSS when the Mission tab is selected (`client/src/pages/TaskDetailPage.tsx`, comment "always mounted (hidden) so the terminal WS survives a tab flip"). The chat therefore keeps running while the Mission tab is shown.
- `MissionBody` is unmounted on a desktop with a mouse whenever the other tab is selected, and kept mounted but hidden on phone and tablet.
- The chat keeps everything in component state: the socket (`useChatSocket`), the draft and attachments (`useChatDraft`), unconfirmed sends and notices (`ChatPane`), the scroll position (DOM). Unmounting loses all of it. A second mounted chat would be a second socket and a second message field; `chat-pane.spec.ts` asserts exactly one text area.
- Only `components/external/TaskCenterPane.tsx` may import from `components/chat/` (`client/src/test/chat-folder-import-fence.test.ts`, regression guard 3).
- `.chat-pane` is `position: absolute; inset: 0; container-type: size` and takes its colours from an `.ft-card` ancestor; its parent must be a positioned box with a definite size.
- The Mission middle column is `.mc-op` (flex 1, padding, `min-width: 360px` from 1200 px, several direct-child selectors `.mission-panel > .mc-op`). For a design gate it shows the `OperationCard` instead of the feed.
- No pattern exists for showing one component instance in two places; the four `createPortal` uses are overlays.
- The visual baselines of the Mission tab run with the default view (terminal).

## Assumptions

1. One chat, moved, not two chats. The chat stays created by `TaskCenterPane.tsx` and is rendered through a portal into one container element that lives as long as the page; that element is attached to whichever place is visible. React sees one position, so nothing remounts.
2. A design gate keeps its card in the Mission middle; the chat is then reachable in the other tab as today.
3. On a phone the Mission tab stays as it is (state summary and read-only activity): the phone already has a Chat tab one tap away, and a message field under the summary block with the keyboard up would leave too little room. Marked for the operator as a judgement call.
4. On the narrow non-phone layout with the tabs Overview, Activity and Info, the chat takes the Activity panel.
5. The header controls of the centre card (viewer toggle, maximise) are not repeated in the Mission tab; they act on the three-pane layout only.

## Acceptance Criteria

1. Given a task shown as a chat on a wide screen, when the user opens the Mission tab, then the middle column shows the chat with its message field, between the overview and the info panel, and the read-only activity feed is not shown.
2. Given text typed into the message field and an image attached in one tab, when the user switches to the other tab and back, then the text and the attachment are still there in both places and nothing was sent.
3. Given a conversation scrolled up to an earlier message, when the user switches tabs, then the same message is still in view; and given the conversation was at its end, then it is at its end after the switch.
4. Given a running answer, a permission card or a question card, when the user switches tabs, then the answer keeps arriving, the card is shown in the other tab and can be answered there, and no message, card or notice appears twice.
5. Given a task shown as a chat, when the page is open in either tab or switched between them any number of times, then the page holds exactly one message field and one connection to the chat.
6. Given a task at a design gate shown as a chat, when the user opens the Mission tab, then the design-gate card is shown in the middle as before.
7. Given a phone-sized screen and a task shown as a chat, when the user opens the Mission tab, then it shows the state summary and the activity as before, and the Chat tab shows the chat.
8. Given a task shown as a terminal, when the user opens either tab, then the page is unchanged: the Mission tab shows the activity feed and no message field exists.

## Spec Impact

ADD to FR-01.86 (eight criteria above). No requirement is modified or removed.

## Out of Scope

- Hand-over between chat and terminal, history after a server restart (unit 4).
- The chat in the phone's Mission tab (assumption 3).
- Any change to the chat's content, the engine or the wire protocol.
- Removing the activity feed component: the terminal view and the phone keep using it.

## Design Notes

- The Mission middle in chat view is a card with the same reading surface as the centre card of the other tab (dark text on the solid surface), no header row, the chat filling it. It keeps the middle column's width rules.
- Moving the chat between tabs must not flash an empty card or a "connecting" notice.

## Affected Boundaries

- No file, network or process boundary changes. The DOM boundary between React and a hand-moved container element is new and is the risk of this unit.

## Confidence Calibration

- **Boundaries touched:** the DOM boundary between React and one hand-moved container element (portal target); no file, network or process boundary.
- **Empirical probes run:** (1) Browser flow with `Element.prototype.moveBefore` deleted, so the plain move runs: with the record guard switched off the anchor message was 397 px away after Mission to Files (test red); with the guard 3 of 3 passed. (2) Builder's probe: with the restore switched off both scroll flows went red. (3) A chat WebSocket counter from page load over ten tab switches: one opened, one open. (4) A design-gate answer delayed by 1.5 s: the feed shows first, never the chat, then the gate card.
- **Test Completeness Ledger:** see the run's ledger (`.shipwright/runs/<run>/ledger.json`, carried into the test results); every behaviour of criteria 1 to 8 and R-1 to R-13 is `tested`, with the exceptions listed under "Not covered by a browser test" below.
- **Confidence-pattern check:** depth: the defect class "state lost on a move" was attacked by four plan reviews, a code review, an external review and a doubt review; the last one still found a real ordering defect on the fallback path, fixed and pinned by a browser variant. Breadth: desktop, tablet-wide compact layout and phone are covered in a browser; see below for what is not. Composition: the registry, the portal in the mount file, the Mission place and the feed's own scroll keeping are exercised together by the browser flows.

### Not covered by a browser test (accepted)

- Resizing the window across the phone, tablet and desktop breakpoints while the chat sits in the Mission place. The registry's rule (Mission only while registered and shown, else home) is unit-tested; the resize itself is not driven in a browser.
- A design gate that starts while the chat is in the Mission place (the flow has the gate active or delayed from page load).
- The tablet layout without compact tabs, where Mission stays mounted but hidden.
- StrictMode in a browser (the flows run the production bundle); covered by unit tests only.
- Real Safari. The fallback path it would take is exercised in Chromium with `moveBefore` removed.

## Verification (medium+)

- Unit: the slot registry (attach, detach, fallback to the home slot, idempotent under a double mount), the Mission middle decision (chat, feed, design gate, phone), page-level mount decisions.
- Browser flow on desktop size: criteria 1 to 6 and 8, counting text areas and chat sockets; on phone size: criterion 7.
- Visual review: Mission tab in chat view on desktop and phone; the terminal-view baselines must not change.

## Engineering criteria (binding for the build)

- **E-1 One mount site.** `ChatPane` is still imported and created only in `TaskCenterPane.tsx`. The import fence test and regression guard 3 keep their wording; the guard gets one added sentence about the second display place.
- **E-2 Slot registry without chat imports.** A small module outside `components/chat/` (for example `components/external/chatSlot.tsx`) owns: the one container element per task page, created once; the registration of display places ("home" in the centre card, "mission" in the Mission middle); the rule which place is active. It imports nothing from `components/chat/`.
- **E-3 One container, moved.** The container element is created once per page mount and task and is never replaced while the page lives; `TaskCenterPane` portals the chat into it. Attaching it to another place is a DOM move of that one element. Under StrictMode's double mount there is still exactly one container, one portal and one socket.
- **E-4 Home is the fallback.** When the Mission place is not mounted or not shown, the container is in the home place. The container is never left detached from the document while the page is mounted, and it is removed when the page unmounts.
- **E-5 Scroll survives the move.** Before the move the scroll offset of the conversation and whether it was at the end are read; after the move the offset is restored, or the end is re-pinned when it was at the end. No scroll library (DO-NOT 2).
- **E-6 Focus survives the move.** If the message field had the focus before the move, it has the focus after it, with the caret position and selection unchanged. If it did not, focus is not taken.
- **E-7 The chat is "active" in either place.** The `active` flag the chat receives is true when its current place is visible, in the Mission tab too, so auto-scroll and re-pinning work there.
- **E-8 Sizing.** Each place is a positioned box with a definite size and an `.ft-card` surface, so `.chat-pane` (`position: absolute; inset: 0; container-type: size`) fills it. The Mission place keeps the middle column's width behaviour (flex 1, `min-width: 360px` from 1200 px, full width below 1024 px) without changing those selectors for the terminal view.
- **E-9 One decision for the Mission middle.** One pure function decides what the Mission middle shows from the task view, the design-gate state and the layout (chat, feed or design-gate card), so unit 4 can add the terminal there without touching the layout again.
- **E-10 Terminal view byte for byte.** With the view terminal or pending, no new element, class or attribute is rendered in the Mission tab or the centre card, and `35-no-chat-panel.spec.ts`, `M5-mission-desktop-chat.spec.ts` and the Mission visual baselines stay green unchanged.
- **E-11 No double controls.** The Mission place has no viewer toggle and no maximise button. `chat-pane.spec.ts`'s count of one text area holds in both tabs.
- **E-12 Scroll rules.** No new element is both a column flex and self-scrolling without `[&>*]:shrink-0` (DO-NOT 24); the shell does not scroll (DO-NOT 27).
- **E-13 Files under 300 lines;** `TaskDetailPage.tsx` (377 lines today) must not grow: move what is added into the new module or a hook.
- **E-14 Tests carry `// @covers FR-01.86`.**

## Engineering criteria, revised after the four plan reviews (these override E-1 to E-14 where they differ)

- **R-1 Provider always mounted.** The slot provider is mounted unconditionally in the outer task page wrapper beside `EditorHost`, never only for chat view (a conditional wrapper would remount the Mission body, the three-pane layout and the terminal on every view change). The container element is created lazily when the portal first asks for it. Every hook is a no-op without a provider (existing Mission tests render without one). `TaskDetailPage.tsx` does not grow.
- **R-2 Container life.** One container per page mount and task id; a task change on the same page mount gets a new container. StrictMode cleanup never nulls or replaces it.
- **R-3 DOM contract.** Place boxes render no React children. The registry only ever moves or removes the container element itself, never its children, and never clears it. Moves run in the layout phase, on mount and on cleanup, so an empty card never paints. A unit test unmounts the Mission place without the cleanup move and asserts nothing throws and the next layout move recovers.
- **R-4 Move primitive.** One helper: `moveBefore` when the browser has it (keeps focus and scroll by itself), else `appendChild`.
- **R-5 Visible, not mounted.** The Mission place reports itself shown with the same rule as today's `feedShown`: `shown && !phone && (!compact || compactPanel === "activity")`. The active place is Mission only when it is registered and shown, else home. The chat's `active` flag is true only when the active place is visible (home: today's `terminalActive` rule).
- **R-6 Scroll is kept by the chat, from a continuous record.** At move time the outgoing place is already `display: none`, so nothing is read then. `ChatFeed` records, while active and on every scroll, whether it is at the end and otherwise the first visible message (its id and its offset from the top of the scroller), with the pixel offset as fallback. `ChatPane` receives the current place name as a prop; when the place changes or `active` turns true, `ChatFeed` restores in a layout effect: end pinned, or the anchor message brought back to the same offset. No scroll library. This replaces E-5 and the selector hand-off of mini-plan step 2; the registry knows nothing about the chat's inside.
- **R-7 Focus.** With the fallback move: if the focused element was inside the container at move time and the destination is visible, it is focused again with its selection. Best effort; a click on a tab leaves the focus on the tab and the chat never takes it. E-6 is asserted for a programmatic switch only.
- **R-8 No `.mc-op` on the chat card.** `.on-photo .mc-op` paints a dark card and switches the text tokens to light ones, which would give light text on the chat's light dock. The Mission place is `section.ft-card.ft-term` plus a new class (`mc-chat-place`) with its own width rules mirroring the middle column's (flex 1 and min-width 0; `min-width: 360px` from 1200 px; full width below 1024 px). Existing selectors stay untouched. A contrast test in the style of `mission-a11y.contrast.test.ts` covers the new scope.
- **R-9 What the portal carries.** The portal's content is a full-size column: the "setting changed" notice when present, then the positioned box with `ChatPane`. So the notice is visible in the Mission place too. The centre card keeps its header.
- **R-10 Leaving chat from the Mission tab.** When the fall-back to the terminal runs while the Mission place is active (refusal, "Open in terminal"), the page switches to the other tab (`showWorkspace()`), so the user lands on the terminal. Unit test and browser step; nothing throws when place and portal unmount in one commit.
- **R-11 Mission middle decision.** `missionMiddle` returns the feed (today's markup) while the view is pending and while the design-gate state is still loading, so the chat never shows for a moment before a design-gate card.
- **R-12 Guards.** `chat-pane.spec.ts` "a long reply streams while another tab is shown" asserts today that the chat is hidden in the Mission tab: on desktop it must hide the chat another way that really hides it (the compact Overview panel or a design-gate task) and keep its meaning; the phone run stays as it is. The criterion 8 flow (or spec 35) asserts on the Mission tab in terminal view: no `chat-*` test id, no text area. `TaskDetailPage.chat.test.tsx` is updated. The fence test keeps its single mount file.
- **R-13 Browser flow additions.** First paint directly on the Mission tab (deep link `?pane=mission`) shows the chat without a flash through the other tab; switch away from Mission while an answer streams and assert the end stays pinned; scroll kept at a middle message in both directions with the two columns at different widths, on desktop and on tablet width, and across the compact Overview, Activity, Info cycle; a question card answered after a switch resolves once; the chat socket is tracked from page load and stays the one open socket over ten switches (hard assertion).
- **R-14 The registry is for the chat only.** One sentence in regression guard 3 and the ADR: a second component using it needs its own decision. The ADR names the shared-store variant as the way out if the moved element keeps causing defects, and "no chat in Mission" as the fallback.

## Accepted for this unit (judgement calls for the operator)

- File paths in the chat's text stay plain text in the Mission tab; the activity feed it replaces turned them into chips that open the viewer. Candidate for unit 4.
- The phone's Mission tab is unchanged (assumption 3).

## Internal Plan Review (opus-plan-reviewer)

Ran: yes. Severity high, ten findings, all checked against the code. Adopted: scroll read after the hide commit (R-6), conditional provider (R-1), `.mc-op` brings the dark token set (R-8), `chat-pane.spec.ts` breaks unlisted (R-12), the Mission place's shown rule (R-5), the DOM contract (R-3), leaving chat from the Mission tab (R-10), terminal-view guard on the Mission tab and no production code keyed on test ids (R-12, R-6), notice in the Mission place (R-9), wrong frame while loading (R-11). Accepted without change: missing file chips (see above).

## Internal Architecture Review (architecture-internal-reviewer)

Ran: yes. Verdict: build option A. Adopted: `moveBefore` with fallback (R-4), visibility-based active place and the move home before removal (R-3, R-5), container per task id (R-2), registry stays chat-specific (R-14), socket count as a hard check (R-13). Open overlay menus on a move: the command list closes on blur of the field and the two dropdowns are Radix menus that close on outside interaction; the tab click is one, so no extra code. To be confirmed in the browser flow.

## Architecture Review

External, two models: both approve option A, no blocking findings. Notes adopted: keep the registry to its three duties (R-14); the Mission place is a normal flex child laid out by the column (R-8). Forecloses showing the live chat in both places at once; accepted.

## External Plan Review (glm approve, openai revise)

Adopted: two-phase scroll handling and anchor by message instead of pixel offset (R-6); compact layout visibility (R-5); question card and socket continuity in the flow (R-13); first paint on Mission and streaming during a switch (R-13); task change (R-2); focus best effort (R-7); layout effects, not ref callbacks, drive the move (R-3). The selector hand-off was dropped in favour of the chat keeping its own scroll (R-6).

## Code Review Round 1 (spec-reviewer pass, code-reviewer five low, external code review one approve-with-notes and one revise)

- **Spec review** at `31d06866a`: pass, all eight criteria match. Notes taken: the slot container is now created only for a task shown as a chat (was created detached in terminal view too).
- **External code review.** Adopted: a restored anchor message that is shorter in the wider column than the part scrolled past could leave the view entirely; the restore now keeps part of it in view, with a test. The selection direction is kept with the selection. The end threshold of the browser helper equals the feed's (64 px). Checked and not a defect: the wrapper `div` around each row (`.chat-column` is a block box and no style uses child or sibling relations on rows); the Mission card's size (`.ft-card` is a flex column). Not in the reviewed diff by design: regression guard 3 (changed, under `.shipwright/`) and the decision record (written at finalization).
- **Code review** at `d0d17060c`: no blocking finding. Adopted: the anchor search is a binary search over the rows; the design-gate "enabled" rule is one exported function used by both hooks; one test renamed to what it asserts.
- **Accepted without change.** (1) The Mission middle decision has two halves: `MissionBody` gates on view and phone so the gate-loading hook and its query run only for a chat, `missionMiddle` decides the rest; unit 4 touches both. (2) For one message taller than the viewport the anchor is a pixel distance from its top, so in a column of another width the reader lands on other text inside the same message; criterion 3 (the same message in view) holds. (3) The recovery test removes the container by hand instead of removing the Mission box without its cleanup; same end state.

## Doubt Review (doubt-reviewer, advisory-must-address: one high, one medium, one low)

- **High, adopted.** Without `Element.moveBefore` (the plain move resets the moved scroller's offset), switching from the Mission tab back to the other tab landed the reader at the top: the feed's after-render record ran in the one render between the move and the restore, with the stale place and `active` already true, and stored offset 0; at the end no "Jump to latest" was offered either. Fix: the mount file hands the feed a getter for the place the container is in right now; while it differs from the rendered place nothing is recorded. Pinned by a unit test and by a second variant of the desktop scroll flow that deletes `moveBefore`; that variant is red without the guard (397 px off) and green with it.
- **Medium, partly adopted.** The fallback path now runs in a browser (see above). The remaining uncovered sequences are listed under Confidence Calibration as accepted.
- **Low, partly adopted.** "At the end" now follows the auto-scroll's own state: a reader it treats as scrolled away is never snapped back by a switch. Not changed: the restore write is not marked as programmatic for the auto-scroll, so its re-pin can lag up to 250 ms right after a switch while an answer streams; no jump and no loop.

## Code Review Round 2 (code-reviewer at the finalized head: one high, three low; then a follow-up pass)

- **High, real defect, fixed.** The scroll listener kept the `place` and `livePlace` of the render in which the feed last became active. After Mission to Files the feed stays active, so the listener was never rebound and skipped every scroll; the reader's new position was recorded only when something re-rendered. `record` is now one stable function reading the current values from a ref. Pinned by the unit case "still records a scroll after the place changed while the feed stayed active" (red before the fix: 700 instead of 400) and by an added step in the desktop browser flow, in both move variants.
- **Low, fixed.** The eslint justification that hid the defect is gone with the fix; a unit case now covers a reader the auto-scroll treats as scrolled away inside the end band; the caret test asserts the selection direction.
