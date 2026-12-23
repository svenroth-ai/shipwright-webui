# Chat: withdrawn requests, new status lines, reconnect send, strip layout (FR-01.86)

Run: iterate-2026-12-23-chat-unknown-lines-reconnect · type: change · complexity: medium (the classifier said small; raised because the change spans the line parser, the session state, the socket and three visible places)

## Why

The operator saw "Claude Code sent a status line this version does not know" for four kinds of lines. A probe at the installed CLI (2.1.357, throwaway folder, synthetic content) reproduced all four. One of them is not cosmetic: the CLI withdraws an open permission request or question, and the chat keeps the card open although nobody can answer it any more. Besides that: a message sent in the moment the page reconnects after "Stop chat session" is refused; the running strip stacks every agent and shell in its own row; a step's description reads raw; and a chat with Remote Control is ended as readily as any other at the process limit.

## Findings of the probe (binding for the build)

| Line | Shape (synthetic values) | When | What the chat does |
|---|---|---|---|
| `control_cancel_request` | `{"type":"control_cancel_request","request_id":"<id of the can_use_tool request>"}`; no other field | the turn is interrupted while a request is open, or the request was decided elsewhere (a hook; by inference a Remote Control client) | W: the item `req:<request_id>`, if still pending, becomes `withdrawn`; nothing is sent back; an unknown id is ignored |
| `system` / `vcs_state_changed` | `kind` (commit, push, merge, rebase), `branch`, `cwd`, `uuid`, `session_id`, `written_at` | a shell command of the session changed the repository | ignored; the tool line already shows the command |
| `system` / `code_change_published` | `provider`, `url`, `repo`, `identifier`, `action` (open set: created, closed, pushed, ...), `branch` (optional), `uuid`, `session_id`, `written_at` | a pull or merge request was created or touched by the session | P: one quiet notice per `url` |
| `system` / `notification` | `key`, `text`, `priority`, `uuid`, `session_id`, `written_at` | the CLI's own notice for the user, for example a failing hook | N: one quiet notice per `key` |

Not reproduced: an answer given on the phone over Remote Control. That it arrives as the same `control_cancel_request` is an inference, stated as such.

## Requirements

- **W-1** A withdrawn request cannot be answered: the card leaves the place above the message field and the item shows one muted line ("No longer needed"), not the error colour. The tool may have run, so the line never says "denied".
- **W-2** Nothing is written to the CLI for a withdrawn request. A late answer from a second tab for a withdrawn item is refused like an answer to any decided item.
- **W-3** `hasPending()` no longer counts a withdrawn item (it feeds the eviction choice and the reconnect logic).
- **P-1** `code_change_published` becomes one info notice: provider, repository and number as text, and the address as a link only when it parses as `https:`; otherwise as plain text. Fields come from command output and are untrusted: text only, clipped, never markup. One notice per address for the life of the session, bounded like the known-kinds set.
- **N-1** `notification` becomes one info notice with its text, clipped, once per `key`; a trailing terminal hint of the form " · ctrl+<key> to ..." is removed. A notice without text is dropped.
- **V-1** `vcs_state_changed` joins the ignored system kinds.
- **S-1** A send asked for while the socket of a mounted chat is not ready (the page reconnects after "Stop chat session" or after a lost connection) waits and goes out once the socket is ready, exactly once, with the same client id; if the socket is not ready within ten seconds the draft stays and the chat says so. A message is never lost and never sent twice. The existing rules for a closed task, a pending send and an unconfirmed send stay.
- **R-1** The running strip shows its entries side by side in one row that wraps, below the working line; each entry keeps its icon, name (ellipsis when long) and progress, stays a control where its step is known, and on touch reacts within 44 px in height.
- **D-1** In a step's detail the tool call's `description` is not printed inside the input block; it stands above it as its own muted line.
- **E-1** At the process limit, among the resting chats that may be ended, one with Remote Control switched on is chosen only when no other is left; within each group the existing order holds (no open page first, then longest without activity).
- **H-1** Find out why a capture showed "Draft" and "Start" in the page header while a turn ran. Fix it here only if it is a defect of the chat and the fix is small; otherwise report.
- **G-1** Check that `GET /api/chat/:taskId/remote` answers a same-site request on plain http without an Origin header. Report; fix only if it refuses a legitimate request.

## Out of scope

Codex chat, tablet rules in the gated capture, the tablet-touch project in CI, the header overflow at 600 px, the switch knob on a phone, a notice for a turn interrupted by a restart, joining results across pages.

## Spec Impact

MODIFY FR-01.86: one criterion changed (AC79, order at the process limit), six added.

## Affected Boundaries

- CLI stdout line parser (`server/src/chat/chat-protocol.ts`): one new line type, three system subtypes. Untrusted input: every field is type-checked and clipped.
- Wire to the browser (`ChatItem.state`, notices): one new decision state `withdrawn`; mirrored in `client/src/types/chatWire.ts` (DO-NOT #7 drift guard).
- WebSocket send path (`useChatSend`, `useChatSocket`).

## Verification

Unit tests per requirement on server and client; the contract fixture `fake-claude.mjs` learns to emit the four lines; browser specs for the withdrawn card, the two notices, the waiting send and the strip row on chromium, mobile-chromium and tablet-touch; full suite in WSL; gated visual capture of the withdrawn line, the two notices, the strip row and the description line.

## Risks

- A `withdrawn` state that a client of an older build does not know: the client must treat any unknown decision state as decided, not as pending.
- The waiting send must not fire into a chat that was replaced meanwhile (another task, a closed task): it is bound to the mounted pane and its task and dropped on unmount.
- Notice flooding by a hook that fails every turn: once per key bounds it.

## Amendments after the plan reviews (BINDING, they override the text above and the mini-plan)

Sources: internal plan review (opus, 4 high), internal architecture review, external plan review (GLM, GPT: revise), external architecture review (both approve), and Sven's three points of 2026-12-23.

**W (withdrawn requests)**
- W-a. `ChatSession.interrupt()` marks every open request `withdrawn` directly (today it calls `expirePending()` first, so the later cancel line found nothing). `onResult()` and `end()` keep `expired`. The test at `chat-session.requests.test.ts:113` changes on purpose; `chat-session.test.ts:136` stays.
- W-b. A `control_cancel_request` for an item that is not `pending` is a no-op. The item state is the only bookkeeping: `pendingOf` then refuses a late answer with `already_decided`. `ChatControls` (our own outgoing requests) is NOT touched. Both orders are tested (answer then cancel: the answer was written, the item keeps its state; cancel then answer: nothing is written to the child), plus a second tab answering late (quiet, no error).
- W-c. Visible text (Sven): "Claude withdrew this request" for all three kinds (permission, question, plan), one wording, decided by Sven on 2026-12-23. Never "no longer needed", never "denied". `decisionLine()` in `chatToolSummary.ts` lists the known states explicitly; an unknown state gives a neutral line ("Closed"), never "Denied". In `ChatStep` a withdrawn item has its own muted `data-status="withdrawn"` and no check mark and no error colour. Group headline covered by a test.
- W-d. `expired` was not reused because its text and error colour would be false for a request answered elsewhere.
- W-e. The stand-in CLI (`fake-claude.mjs`) emits `control_cancel_request` for each open request on interrupt, before the interrupt's `control_response`, as the probe saw; a second prompt emits the cancel while the turn goes on ("decided elsewhere"). `chat-cli-contract.live.test.ts` gets interrupt-while-open.
- W-f. A tab still running an older build may keep the card; the server refuses its answer. Accepted.

**P / N / V (notices)**
- N-a. Order for every text field: strip control and bidirectional characters, strip the terminal hint (` · ctrl+… to …`), run `redactAddresses`, THEN clip. A text that is empty after that gives no notice.
- N-b. Bounds: one seen-set per source with prefixed keys (`pr:` + address + action, `note:` + key; a missing key falls back to the cleaned text), hard cap 20 notices per source per session; when the cap is reached NOTHING further is shown for that source (the existing set's behaviour of showing every new kind once full must not be copied). The sets live with the session and are cleared when it ends.
- N-c. The link (`href`) is decided on the SERVER: string of at most 2048 characters, parses, protocol `https:`, no username or password, host not `claude.ai`; the value is `URL.href`. Otherwise no `href` goes on the wire and the text shows the address without sign-in data, clipped. Never clip an address and then link it. The client re-checks `https:`, shows the full address as link text, and uses `rel="noopener noreferrer"` and a new tab. Reuse the chat's existing link component where it does this.
- N-d. (Sven) When the link's host is `github.com` the notice shows the GitHub mark before the text (reuse what `PrLinkCard.tsx` uses; no new dependency).
- N-e. `chat-budget.ts` `measure()` counts `href`. A notice in mid-turn closes the current activity group; accepted, and the visual capture shows a mid-turn notice.
- N-f. New parsers go to `chat-protocol-status.ts`, notice text and set logic to `chat-session-status.ts`; `chat-session.ts` (290 lines) gets one-line calls only. `chat-reducer.ts` gets the new cases.

**S (send while reconnecting)** — replaces S-1 and slice 6
- S-a. Premise corrected: today Send and Enter are disabled while the socket is not ready (`ChatComposer.tsx:70`, `ChatPane.tsx:140`), so a press does nothing. This unit changes that on purpose. Split the prop: `canSubmit` (task not closed, connection not refused, nothing pending or waiting) drives Send and Enter; `ready` keeps gating chips and cards. The text at `ChatPane.tsx:121` changes; `ChatPane.test.tsx:82-84` changes on purpose.
- S-b. A waiting send is an armed intent, NOT a frozen frame: `{taskId, clientId, deadline}`. The text and images stay in the field and stay editable. When the connection becomes ready the normal `send()` runs once with the field's content at that moment and the reserved clientId. An empty field at that moment cancels it.
- S-c. "Not ready for sending" = socket not open, OR no snapshot yet, OR the status is `ended` for a reason after which the server always closes the socket (the reasons `endTask` sets; the builder takes the list from `chat-manager.ts`, not from this text). `process_ended` and fatal reasons keep the socket open and a send there goes out at once, as today.
- S-d. When ready turns true, in this order: (1) the new snapshot already has a user item with this clientId: clear the field, send nothing; (2) an unconfirmed send exists and the new status is starting or running: do not send, fall back to the existing hold and its text; (3) otherwise send once. The armed intent sits in a ref and is cleared BEFORE the send call (StrictMode and re-run effects cannot send twice); if the socket refuses the write it is re-armed until the deadline.
- S-e. A `session_ended` refusal that carries this send's clientId re-arms the send once with the same id (it was certainly not accepted). A send lost without any answer stays `unconfirmed` and is never re-sent automatically.
- S-f. The intent is dropped on taskId change, connection refused, task closed, unmount, and by a visible "Cancel" in the note. The deadline is checked with `Date.now()` at the moment of sending too (timers sleep in hidden tabs). While waiting the note says "Sends as soon as the chat is connected."; after ten seconds "Not sent. The chat is not connected."; the field keeps its content in both cases.
- S-g. Wording of the guarantee: at most one frame leaves an armed intent; no automatic duplicate. A send lost together with an ended server session cannot be proven undelivered.
- S-h. Tests through the rendered pane (button AND Enter), per branch of S-d, the window between the `ended` frame and the close event, `process_ended` with an open socket, late ready after the deadline with fake timers, taskId change, StrictMode.

**E (process limit)**
- E-a. `RoomEntry.session` stays as it is. `makeRoom` / `pickToMakeRoom` take a synchronous predicate `remoteOn(taskId)`; the manager supplies it from the `ChatRemote` store's view (`on`), read in the same synchronous step as the pick. `chat-room.ts` stays pure. `chat-manager.ts` is at 296 lines: edit in place.
- E-b. Tests: remote without a page against non-remote WITH an open page (the non-remote one goes); all remote; a remote chat that is working is never picked.

**D (description line)**
- D-a. Only a non-empty string `description` on a tool whose main field is another one (in practice Bash). Agent/Task (description is the main field), unknown and MCP tools print as today. The change sits in `inputText()` of `StepDetail.tsx`. Tests: Bash, Agent, an MCP tool, a non-string value.

**H-1 / G-1** stay investigations: report; a fix only when it is a few lines in the chat and has its own test.

**Not in this unit (Sven's third point):** editing a message that waits behind a running turn. Today such a message is written to Claude Code at once (`chat-session.ts:209-213`), so it cannot be changed afterwards. It needs its own unit with a probe first (can Claude Code take a waiting message back, or must the server hold it).

## Internal Plan Review
opus-plan-reviewer, severity high, 15 findings (4 high, 9 medium, 2 low). All accepted; dispositions: W-a (finding 1), S-a (2), S-c/S-e (3), S-d/S-g (4), S-b/S-f (5), E-a (6), N-a (7), N-c (8), N-b/N-e (9), W-c (10), W-b (11), D-a (12), W-e (13), N-f (14), N-e (15).

## Internal Architecture Review
architecture-internal-reviewer, severity medium, 8 findings. Verdict: build option 1 with `withdrawn` and option A. Dispositions: S-a (1), S-c/S-e (2), N-b (3), W-d/W-c (4), S-b/S-d/S-f/S-g (5), E-a, trade-off stated in the changed criterion Sven confirmed (6), N-c (7), scope kept (8).

## Architecture Review
External, two models, both `approve`. GLM: H-1 and G-1 widen the diff; kept as report-only with the rule above. GPT: no findings.

## External Plan Review
External, two models. GPT `revise`: send lifecycle (S-b to S-g), answer in flight against withdrawal (W-b, both orders tested), notice identity (N-b), stale client (W-f). GLM: refusal path reused (W-b), unconfirmed against waiting (S-d), server-side link check (N-c), dedupe key with action (N-b), answer press in flight (W-b), strip before clip (N-a), remote flag source (E-a).

## Amendments after the code reviews (BINDING)

Sources: code review (opus, 4 medium, 3 low), doubt review (2 medium, 2 low), external code review (GPT revise, GLM) at d654a0feb.

- C-1. An unconfirmed send keeps priority: while one exists and the chat is not ready for sending, a press does NOT arm a waiting send; the existing text for a message that may be lost is shown and the field keeps its content. The user sends again once the restored conversation is on screen. This replaces S-d step 2 and removes the automatic re-send of an unconfirmed text (doubt 2, code findings at useChatSend.ts:192 and :70).
- C-2. A direct press whose write the socket refuses although the page looked ready arms the waiting send with that client id instead of showing an error (code finding at :175, external a).
- C-3. S-e narrowed: a `session_ended` refusal re-arms only when the socket is going away (not open, or status ended with a reason in the closing list). With an open socket and any other end reason the refusal is shown as before and the field keeps its content (doubt 1, code finding at :103).
- C-4. When the ten seconds end while the page is connected (for example a slow image upload), the text is "Not sent. Send it again."; "The chat is not connected." only when it is not (doubt 4).
- C-5. Addresses: an address that does not parse and contains `@` is shown as `[address]`; the claude.ai check runs on the whole percent-decoded address BEFORE a link is returned, so no link and no text carries a claude.ai address even inside a query (code finding at chat-session-status.ts:44, doubt 3, external c).
- C-6. The notice identity uses the raw key, bounded to 2048 characters; the cleaned text only when the key is empty (external d).
- C-7. A command step with an empty command still shows the description as its own line and not inside the input block (external i).
- Rebutted, no change: external b (both ids are compared before the write), e (a parseable github address is linked before the text check), f (a refused connection renders the refusal screen, no composer), g, h.

## Corrections after the confirmation reviews at e3e3d2024 (BINDING)

- K-1. `addressOf()` strips control and bidirectional characters before parsing and before every check (spec review REJECT: a hidden character inside "claude.ai" passed the check and was then shown).
- K-2. claude.ai is matched as a host name, not as a bare substring, on the decoded address: a repository named `claude.ai-docs` keeps its link, a claude.ai address inside a query is still refused. This replaces the rebuttal of external finding (e) above, which no longer held after C-5.
- K-3. While an unconfirmed send exists the disconnected notice does not promise that a message sent now goes out later (C-1 made that sentence false).
- K-4. The `needsFresh` flag is removed: after C-3 it protected nothing and could leave a re-armed send stuck when the ended status and the refusal arrive in different renders.
- Builder decisions confirmed by the reviewers: a write refused beside an unconfirmed send shows the lost-message text and does not arm (C-1 before C-2).
- K-5 (Sven, 2026-12-23): the status block (working line and running strip) stands in the conversation column (668 px, centred, 12 px inset on a phone) instead of at the left edge of a wide pane. It replaces the earlier rule that the status sign sits within 20 px of the block edge; the browser check now compares it with the message field.
