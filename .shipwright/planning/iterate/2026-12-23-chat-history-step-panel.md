# Iterate: chat history and step detail (FR-01.86)

Run: `iterate-2026-12-23-chat-history-step-panel` · Type: feature · Complexity: medium (new read route, new panel content, plumbing between the chat and the info panel)

## Why

Three points of the operator's review of the chat are still open (unit "3b"):

1. "Der Chat lädt nicht die Vergangenheit. Irgendwann ist einfach fertig." The chat shows the last 400 items of the last 2 MiB of the session file and a notice "Older messages are not shown."
2. "Du kannst ja das Resultat auch noch expandable machen ... man klickt es an und es geht rechts auf." A step opens in place and shows only its result, never what was run.
3. "Dass ein agent running ist ist super, aber da es eine status leiste ist, kann ich sie nicht mehr expanden." The strip above the message field cannot be opened.

## Requirements

### H: older messages

- H-1 **Read route.** `GET /api/chat/:taskId/older?before=<byte offset>` under the existing guard of `/api/chat/*` (allowed origin, known task, chat task). It reads the session file read-only, positionally, the window that ends at `before` (at most 2 MiB, cut on line boundaries), maps it with the same mapper as the history seed and answers `{ items, before }`, where the new `before` is the byte offset of the first line it used, or `null` at the beginning of the file. It never starts a Claude process and never writes. The positional read with an end bound lives in `core/session-jsonl-io.ts` (architecture rule 6: that module owns positional reads and their retry budget).
- H-2 **No gap, no repeat.** Pages are cut where the previous window began, so every line is read exactly once. If a page is cut by an item count, `before` points at the first line that was used. Item ids of older pages are stable across calls (derived from the line's byte offset), not from a counter that shifts.
- H-3 **Where the offer comes from.** The snapshot frame carries `olderBefore` (byte offset where the seeded window begins, or `null` when the whole conversation is shown or nothing was read from disk). The session keeps that number from its seed.
- H-4 **Client.** The notice "Older messages are not shown." is replaced by a control "Show older messages" at the top of the conversation. A click fetches one page and puts it above; the row the user was looking at stays where it is. While fetching the control shows that it works; on failure it says so and offers to try again; at the beginning of the conversation it disappears. Older pages survive a reconnect snapshot of the same conversation. Tool calls in an older page are finished activity lines; a call whose result lies outside the page is shown without a result, never as running. Requests, questions and plans appear as activity lines only (as in the seed).
- H-5 **Limits.** One page per click, no automatic loading on scroll. A page is bounded by the same byte and size limits as the seed (`chat-limits.ts`).

### P: step detail

- P-1 **Selecting a step.** A step of an opened group is a control. Selecting it shows its detail: the step's label, the tool, its state (running, done, failed), what was run or read in full (for a shell command the command, for file tools the path and the other inputs, otherwise the input as formatted data), the result with a copy control, and a note when the result was cut at the size limit or the input was too large to keep.
- P-2 **On the right when there is a panel.** When the info panel stands beside the chat (wide screen; Mission tab and Files & Chat tab), the detail opens in that panel's Viewer and the step is marked in the chat. The detail follows the step: a running step shows its result when it arrives. Closing the detail or opening a file in the Viewer ends the selection.
- P-3 **In place otherwise.** On a phone, on a narrow screen without the panel beside the chat, and in the enlarged chat, the step opens in place under its line with the same content.
- P-4 **One component, one source.** One component renders the detail in both places. It reads the step from the chat's existing state; no second connection and no second copy of the conversation.

### R: running strip

- R-1 **Agents.** Each running agent in the strip above the message field is a control. Selecting it shows that agent's step as in P-2 or P-3 (in place means: the conversation scrolls to the agent's step and opens it). The agent's detail shows its task text, its kind, what it is doing now, the number of steps, its recent steps and, once finished, what it returned as formatted text.
- R-2 **Recent steps of an agent.** While an agent runs, the server keeps the labels of its last 30 steps (tool and a short label) from the lines that belong to that agent and sends them with the agent's state. They are not rebuilt after a reload; then the detail shows the task and the result only.
- R-3 **Background shells.** A background shell in the strip is a control when the chat knows the step that started it; then it opens that step. Otherwise it stays plain text.
- R-4 **Stop button shape** (leftover of the tablet unit's visual review): the stop button with its square icon is 28 by 28 px like send; the "Cancel start" text form keeps its own width.

### Structure

- S-1 Files that this change touches and that stand at the 300 line convention (`server/src/chat/chat-session.ts` 300, `chat-manager.ts` 296, `chat-protocol.ts` 265, `client/src/components/chat/ChatPane.tsx` 267) are split along a cohesive seam before they grow; no new file over 300 lines.
- S-2 Touch targets 44 px on touch, motion tokens, reduced motion, light and dark contrast as in the rest of the chat. The scroll rule for column containers (DO-NOT #24) applies to the detail's scroll body.

## Out of scope

- The four status lines the chat does not know yet and the reconnect race after "Stop chat session" (next unit).
- Order of ending chats at the process limit.
- A full transcript of an agent's own conversation.
- Virtualised rendering of very long conversations.

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.86: the criterion about the notice for older messages changes into an offer to load them; new criteria for loading older messages, the step detail and the running strip.

## Affected Boundaries

- New HTTP response `{items, before}` and new snapshot field `olderBefore` (server to client, mirrored types; DO-NOT #7 drift guard applies).
- Read boundary: session JSONL, read-only (DO-NOT #1), positional (rule 6).
- New field on an agent's state: recent steps.

## Verification

Server vitest for the route (window arithmetic, line boundaries, guard, missing file, never spawns), a round-trip test that pages plus seed equal the whole mapped file without gap or repeat; client vitest for the reducer and the detail; browser tests on desktop, phone and tablet for loading older messages with a kept scroll position, the step detail on the right and in place, and the strip; visual delivery review with every changed state.

## Risks

- Scroll position when a page is put above: the anchor must be restored in the same frame.
- Two info panel instances (Mission, Files & Chat) with different opening mechanisms: one shared selection, not two.
- Long conversations grow the page without virtualisation: one page per click keeps it in the user's hand.

## Amendments after the plan reviews (23 December 2026)

These replace the text above where they differ.

- A-1 **Route is a POST.** `POST /api/chat/:taskId/older` with a JSON body `{ before, token }`. A same-origin POST always carries `Origin`, so the unchanged guard also works on a phone over plain http; the weaker origin rule of the image route is not copied. The guard checks origin and the chat setting only, so the handler makes the task checks itself: unknown task, folder, trust (`upgradeRefusal`), a task switched to the terminal, and chat ineligibility; a task that is done may be read. The session id comes from the task, never from the request. `before` must be a positive safe integer; anything else is a 400. The whole route has the seed's time limit.
- A-2 **Progress guarantee.** Every answer has `before === null` or `before` smaller than the one asked for. A line longer than the window is found by scanning backwards in bounded chunks to its start; it is skipped without parsing and a notice item stands in its place ("One message was too large to show."). A window that maps to no item makes the server continue backwards, at most four windows or until the time limit; if there is still nothing, the client says "Nothing to show in this part." and keeps the offer.
- A-3 **Cuts on whole lines.** The item limit drops whole oldest lines until at most 400 items remain and always keeps at least one line. The same rule applies to the seed.
- A-4 **One definition of ids and offsets.** Id = `h-<absolute byte offset of the line>-<index within the line>`, from one function for the seed and for pages. The buffer is split on the newline byte and decoded per line; offsets come from byte positions. The byte before the window start decides whether the first line is complete.
- A-5 **A call split from its result.** A call whose result lies outside its page (or outside the seed) is a finished step with `resultMissing`; its detail says "The result is not part of this section." It is never shown as failed. `error` for a call without a result stays only at the end of the real file. A result whose call lies outside the page is dropped, as today.
- A-6 **File changed while paging.** The snapshot carries `olderToken` (a short hash of the first bytes of the file) beside `olderBefore`. The route answers 409 `history_changed` when the token differs, when `before` lies past the end of the file, or when the byte before `before` is not a newline. The client then drops its pages and says that the history changed. A file that no longer exists gives a failure with retry, not an endless loop.
- A-7 **Reconnect.** Pages belong to one chain of task, `olderToken` and `olderBefore`. A snapshot with the same pair keeps them, a different pair discards them. An answer that arrives for a chain that is no longer current is ignored. `olderBefore` is set in the same `seed()` call as the items; the cut notice item is no longer produced at the source. H-4 reads: pages survive a reconnect while the server keeps the session.
- A-8 **Scroll.** Older pages are rendered as their own section above the seeded and live conversation, with a hard seam: activity groups never merge across it. The section is memoised on the pages only. The anchor is an item that exists before and after; its position is measured just before the pages are committed and corrected in a layout effect by the measured difference. The prepend is not part of the auto-scroll trigger, and auto-scroll is detached for it.
- A-9 **Selection.** Only the selected item's id is lifted, into a small store of its own under the task page (not `chatSlot.tsx`). The Viewer of the info panel that stands beside the chat registers an empty host element; the chat, which owns the items, renders the detail through a portal into that host, or in place when no host is registered. The portalled detail carries its own chat appearance wrapper. Nothing outside `components/chat/` imports from it beyond what the import fence allows today. "Beside" is one function: the chat's active place, the layout and a panel that is shown.

  | State | Behaviour |
  |---|---|
  | Wide screen, panel shown | detail in that panel's Viewer |
  | Wide screen, panel collapsed | the panel opens, detail in its Viewer |
  | Tablet where Info is a tab, phone, enlarged chat | in place |
  | Mission tab to Files & Chat tab or back | the selection moves with the chat |
  | A file or document is opened in a panel | the selection ends |
  | The detail is closed | the Viewer returns to what it showed before; focus returns to the step |
  | The selected id no longer exists after a snapshot | the selection ends |

- A-10 **The group of the selected step** is never hidden; a group is open when the user opened it or when it holds the selection. Scrolling to it happens after the commit that renders it.
- A-11 **R-2 is replaced.** The server keeps no list of an agent's steps. The agent's detail reads its recent steps from the existing read route for an agent's own transcript (`GET /api/external/tasks/:id/subagents/:agentId/transcript`), through the existing client hook, while the detail is open; it asks again when the agent's step count changes, at most once per second. That also works after a reload. If the route has nothing (the agent's file does not exist yet, or the ids do not match), the detail shows task, kind, current activity, step count and result without the list.
- A-12 **Agent form.** One helper decides whether a step is an agent (its task says so, or it is the agent tool with a prompt); list, strip and detail share it, so an agent from the earlier conversation is shown as an agent.
- A-13 **Notes in the detail.** `truncated` means the result was cut. New additive field `inputDropped` (set by the history mapper and by the pass that releases memory) means the input was too large to keep. A body released from memory in a long session has its own note. Types are mirrored under the drift guard.
- A-14 **Accessibility.** The controls of the strip stand outside its live region; the selected step is marked for assistive technology; focus goes to the first loaded row when the offer disappears.
- A-15 **Structure.** The selection store, the host registration and the "beside" rule live in one new provider file, so `TaskDetailPage.tsx` (listed in the bloat baseline) gains a wrapper only. `MissionInfoSidebar.tsx` (275 lines) and `chat-reducer.ts` are split if they would pass 300.
- A-16 **Tests.** The paging test proves coverage of every source line, order and unique ids across seed and pages; separate tests for a split call, an oversized line at the start, in the middle and at the end, multi-block lines at the item limit, non-ASCII text before a boundary, CRLF, a window start on a line start, and one refusal per task check. Browser tests: a chat that fits the screen, an activity group at the seam, loading while a turn streams, an agent and a shell command in one group.
- Not in this unit: results joined across pages; content released from memory in a long session (stated in the detail, not reloaded).

## Internal Plan Review (opus-plan-reviewer)

- **Ran:** yes · **Severity:** high · **Findings:** 20
- **Summary:** direction right (stateless paging beside the live session), plan not ready as written. Accepted: POST instead of GET for the guard on plain http (A-1), handler's own task checks (A-1), progress guarantee for oversized lines (A-2), whole-line cuts (A-3), one id definition by bytes (A-4), neutral state for a split call (A-5), change detection with a token (A-6), chain rule for reconnects (A-7), separate section and measured anchor (A-8), id-only selection with a portal host (A-9), state table (A-9), group of the selection (A-10), agent form helper (A-12), `inputDropped` (A-13), accessibility (A-14), structure (A-15). The agent step list on the server is dropped (A-11), which answers the performance finding. Declined: joining orphan results across pages (bounded value, larger wire contract; noted for later).
- Side finding, not part of this unit: `GET /remote` may be refused on plain http for the same reason; to be checked in the next unit.

## Internal Architecture Review (architecture-internal-reviewer)

- **Ran:** yes · **Severity:** medium · **Findings:** 7
- **Summary:** build it; option 1 for history and option A for the detail, built on the in-place component first. Accepted: drop the new server state for an agent's steps in favour of the existing transcript route (A-11); progress guarantee (A-2); split pairs (A-5); a distinct note for content released from memory (A-13); chain rule (A-7); cursor validation (A-1).

## Architecture Review

- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-23-chat-history-step-panel/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Findings:** one low (glm): test that the list of an agent's steps is bounded. Moot after A-11 (no such list on the server).
- **Reconciliation:** both chose option 1 and option A, as planned.

## External Plan Review

- glm: split call and result (A-5), stale or out-of-range offsets and a deleted file (A-1, A-6), dedupe on reconnect (A-7), where the selection lives (A-9), agent parentage (moot, A-11), scroll mechanism (A-8).
- openai: oversized record and zero-item windows (A-2), conversation identity for the client cache (A-6, A-7), round-trip test wording (A-16), data path of the detail (A-9, A-13), strip to step link and in-place expand (A-10), cursor validation (A-1), split list (A-15).

## Spec Review, first pass (REJECT at 7e93b3a44)

Three divergences, all accepted and fixed in the third build round: a strip control that did nothing when its step was already selected but the panel was collapsed or showed Info (R-1, A-9); focus after the last older page (A-14), untested; the strip not using the shared agent helper (A-12). The builder's four reported deviations were accepted by the reviewer.

Rule added for the state table: when the user collapses the panel or switches it away from the Viewer while a step is selected, the selection ends; selecting the step again (in the conversation or in the strip) opens the panel's Viewer again.

## External Code Review (openai revise, glm approve, at 7e93b3a44)

Accepted and fixed in the third build round: the seed reads a bounded tail from the size of the same open handle (openai 1; glm 2: offsets clamped to the size the read saw); selection when the panel is collapsed or its segment changes (openai 3, glm 1; rule above); one deadline from handler entry covering task refresh, body and read, through the injected clock (openai 4, glm 4); a call whose result is an oversized skipped line is a finished step with a missing result, not a failed one (openai 5); an empty last page says "Nothing to show in this part." without a control (openai 6); the focus helper leaves no attribute behind (glm 3); the fits-the-screen test asserts the exact shift (glm 5). Agents from the earlier conversation (openai 2): the agent's id is taken from the stored result of the agent call where the session file carries it, so the recent steps also appear after a reload; where it does not, the A-11 fallback stands.

## Spec Review, second pass (PASS at 51ab5ca86)

All three divergences resolved; no new divergence in the fix round. Known limits accepted there: a background agent from the earlier conversation is shown as finished; a tablet rotation that closes the panel ends the selection.

## Doubt Review (2 doubts at b8a373cbd, advisory-must-address)

Both accepted and fixed in the fourth build round.

- Medium: a selection outlived the conversation it belonged to (switch to the terminal, refused connection), so the Viewer showed an empty host. Fixed: the feed holds the selection and it ends when the feed leaves the page; the check runs one microtask later so the unmount and remount of StrictMode does not end it.
- Low: the panel's earlier state was kept in a component and the temporary open state reached localStorage. Fixed differently than proposed: while a step is shown the panel only draws itself open on the Viewer and stores nothing, so nothing has to be restored. Consequence for the state table: the rule "a rotation that closes the panel ends the selection" no longer applies; the card's own toggle, the splitter keys and the tablet viewer button close a card drawn open and end the selection.

## Code Review (4 findings at b8a373cbd, pass)

All accepted and fixed in the fourth build round.

- Medium: the request to bring a step into view was never consumed and replayed on later plain selections. Fixed: the request carries an id and a number, only the strip sets it, and the line that acts on it consumes it in the store.
- Low: the tail read no longer clamped a negative offset to the start. Fixed, with a test that fails without the clamp and a direct test of the range read.
- Low: an answer for older messages was accepted on the conversation chain alone. Fixed: chain and cursor must both match before it is applied and before the anchor is measured.
- Low: the placeholder for released content was shown as an agent's result when it stood in the task summary. Fixed: it is treated as absent and reported as released.

The reviewer judged the four changed tests tagged FR-01.86 legitimate; the requirement is still carried by the named replacements.

## Confirmation passes (at 5d83e85bf)

Spec review PASS, code review pass with no finding. The doubt review confirmed both earlier doubts resolved and raised one new medium doubt from the fix: with nothing stored for a step, a click on a file tab (or closing one) while a step was shown ended the selection and dropped the panel back to the stored Info or Files segment instead of showing the file. Accepted and fixed: a file tab used while a step is shown first brings the Viewer in front; two tests cover the click and the close and fail without the fix.

## Known limits

- A background agent from the earlier conversation is shown as finished.
- Content released from memory in a long session is noted in the detail, not loaded again.
- Results are not joined across pages of older messages.
- With a light panel and a dark chat the detail is a dark block inside the panel.
