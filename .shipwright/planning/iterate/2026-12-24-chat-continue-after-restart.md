# Chat: a turn continues by itself after a restart, no notice for a newer Claude Code

- **Run:** iterate-2026-12-24-chat-continue-after-restart
- **Type:** change, medium
- **Spec impact:** MODIFY two criteria, ADD two (FR-01.86)
- **Split on 24 December 2026:** the interim text ("Müsste eine normale claude antwort sein") is delivered on its own as iterate-2026-12-24-chat-interim-text, because it needs no changed criterion. The two changed criteria here wait for the operator's typed confirmation; auto mode refused to record them from his earlier sentences.
- **Ordered by the operator on 23 and 24 December 2026:** "Er soll selber fortsetzen" (a turn that a deployment interrupted), "Müsste eine normale claude antwort sein" (interim text that is missing on the desktop), "und diese info kann auch weg" (the notice "Claude Code 2.1.357 is newer than the version this chat was tested with").

## Why
1. **A deployment ends the running turn.** When the Command Center stops, it ends its Claude processes. After the start, a chat with Remote Control on gets its process back, but without a message, so it rests; a chat with Remote Control off does not come back at all. A running command is cut off and nothing continues. The operator deploys several times a day and loses running work each time.
2. **The notice about a newer Claude Code carries no information the operator can act on** and appears in every chat after each update of Claude Code.

## What changes
1. **Continue after a restart.**
   - The live record (`server/src/chat/chat-live-record.ts`, one entry per chat with a process) gets one more field: whether a turn of the chat was running. It is set when a turn starts and cleared when the turn ends, when the user stops it, and when the process ends by itself. It is NOT cleared when the Command Center itself shuts down or is killed. It must be on disk soon after the turn starts (within the record's existing write rhythm; a turn shorter than that is simply not continued).
   - At the start (`chat-restart-reconnect.ts`), a recorded chat whose turn was running is a candidate whatever its Remote Control choice. It passes the same gates as today's reconnect (record readable and not too old, not three own ends in a row, loop guard, no live holder of the session, the wait for a quiet session file, two starts at once, the process limit, never beside a terminal, never a chat that got a process since this start). Then its process starts with the earlier conversation and the server sends ONE fixed message into it through the session's own message path: that the Command Center restarted, that this interrupted the turn and any running command, and that Claude should continue and check the state of anything that was running before repeating it.
   - A chat with Remote Control on and no running turn behaves as today (comes back, rests). A chat with Remote Control off and no running turn stays off as today.
   - In the feed that message is not a user bubble: it shows as one muted line "Continued after a restart of the Command Center." This holds live and after a reload (the rebuild from the session log recognises the fixed text).
   - When a candidate cannot be continued (a gate refused it), nothing is sent; the existing line "This turn was interrupted" tells the reader, and the next message continues as today.
   - A continue is counted like any reconnect round in the loop guard, so a start that takes the server down cannot repeat without end.
2. **No notice for a newer Claude Code.** The line for a newer version is removed. The warning for a version that could not be verified (older or unreadable) stays.

## Criteria
- (MODIFY, was iterate-2026-12-23-chat-remote-reconnect-restart) Given chats with Remote Control on that have an earlier conversation, when the Command Center is restarted, then each of them whose Claude process was running, or had ended by itself since its last start, connects again by itself; one whose turn was not running gets no message and shows as resting; a chat that was stopped, was moved to the terminal, reached the idle limit, made room for another chat, or had Remote Control off does not start, unless its turn was running when the Command Center stopped.
- (ADD) Given a chat whose turn was running when the Command Center stopped, when the Command Center runs again, then the chat continues by itself whatever its Remote Control choice: its Claude process starts with the earlier conversation, Claude is told once that the restart interrupted the turn, and the chat shows a line saying that it continued after a restart instead of a message bubble, also after a reload; a chat whose turn the user had stopped, or whose process had ended by itself, is not continued.
- (ADD) Given a chat whose turn was running when the Command Center stopped and that cannot be started (no place under the process limit, the session is held by another process, the restart guard skipped the round, or its process ended by itself three times in a row), when the Command Center runs again, then nothing is sent to it, the chat shows that its turn was interrupted, and the next message of the user continues it as before.
- (MODIFY, was iterate-2026-12-22-chat-stays-reachable) Given a Claude Code version that is the one the chat was tested with or a newer one, when a chat starts, then it shows nothing about the version.

## Affected boundaries
- The live record file `chat-live-<port>.json` gains one optional field; a record without it reads as "no turn was running" (old files stay valid).
- The Claude process: one more message written by the server (rule 1 is unchanged: no new spawn path, the start goes through the existing start with its gates).
- The session log is read only; the continue text is recognised on rebuild by exact match.
- Client feed: one new row variant for the continue line.

## Mini-plan
See `.shipwright/planning/iterate/2026-12-24-chat-continue-after-restart-miniplan.md`.

## Out of scope
- Keeping a running command alive across a restart (the process is ended with the server; a separate host process was explored earlier and is not part of this).
- Continuing a turn that the Claude process itself lost (its own crash).
- The other chat points of the notes (agent link, shell click, status block height, images): next unit.

## Tests
- Server unit: the turn field is set and cleared on each path (turn start, result, user stop, own exit, server shutdown keeps it); reconnect with a running turn sends exactly one message for Remote Control on and off; without a running turn today's behaviour is unchanged; every gate refuses without sending; loop guard counts it; an old record without the field; rebuild maps the fixed text to the line.
- Client unit: the continue line renders instead of a bubble; no notice for a newer version.
- Browser: with the fake Claude, start a turn that does not end, restart the isolated stack's server, and see the chat continue by itself with the line; a chat whose turn had ended stays resting.

## Confidence Calibration
- **Boundaries touched:** the chat's live record on disk (new fields `turn`, `continuedAt`; an older record without them reads as no turn), the stdin protocol of the Claude Code child (one fixed user message), the rebuild of a conversation from the session log (the fixed text becomes a line, a message that only mentions it stays a message), the wire shape to the client (`continued` on a user row).
- **Empirical probes run:** Step 0 with the real Claude Code 2.1.357 (parent killed as the deployment does it: the child is gone within a second; `--resume` plus the continue message runs an unanswered tool again and ends with a normal result). Browser test with a real server restart in the isolated stack: the turn continues by itself and shows the line; a finished turn does not. Full WSL suite green at the code pin 81aff1112.
- **Test Completeness Ledger:** `.shipwright/runs/iterate-2026-12-24-chat-continue-after-restart/ledger.json`, 14 behaviours, all `tested`; 0 untested-testable.
- **Confidence-pattern check:** depth: three review instances (external, code, doubt) ran until the last round at 81aff1112 returned no finding above low; the two high findings (stop forgotten after late output; a user message during the wait was refused) each have a test that failed before the fix. Breadth: mark, reconnect round, refusals, bound, history, client row and one real restart are each covered. Stated limits, not tested: a graceful shutdown inside the few seconds of a continue start; whether a shell command outlives its Claude process.

## Revision after the plan reviews (binding; wins over "What changes" where they differ)
Status: NOT yet built. The build waits for (a) the operator's typed confirmation of the two changed criteria and (b) the probe in step 0.

0. **Probe first, with the real Claude Code and the real deploy stop.** On Windows the deploy ends the server with `taskkill /F /PID` without the process tree (`scripts/deploy-procs.mjs`), so the exit handler does not run and the Claude child only sees its input close. Unknown from the code: whether the child then exits at once, finishes its turn, or keeps a long command running; and what Claude Code does with an unanswered tool call on resume. Probe three states (during text, during a long command, with a permission open) and write the result here before the design is fixed.
1. **The mark alone never starts work.** The mark makes a chat a candidate; directly before the start one tail read of the session log vetoes the continue on positive evidence that the last turn ended (a finished result or a user stop). No veto merely because the cut-off judge says "not cut".
2. **A live earlier child is a bounded wait for a marked chat**, with re-checks, not a final refusal; the holder and quiet gates stay in force (DO-NOT #5).
3. **Per-chat bound.** The record counts automatic continues in a row without a finished turn or a real user message; it is written before the message is sent; at the limit (2) the chat is not continued and shows the interrupted line. The fixed text says not to restart or deploy the Command Center again without checking whether that already happened, and that anything that waited for an answer or an approval was not answered and must be asked again.
4. **One attempt per interruption.** The mark is consumed when the message is sent and also when any gate refuses or a round is skipped; at-most-once is chosen on purpose.
5. **User stop is latched** for the current turn (set when the interrupt is written, dropped at the result or the next init); mark = running and not latched. The mark is set at the CLI's init line. It is cleared where a process is judged to have ended by itself (after the existing grace), not at the raw exit event.
6. **The user's message wins.** The decision to send is taken synchronously inside the start (only when the start was made for this purpose alone); a start that a user message began or joined sends no continue. "Connect now" on a chat with a pending continue sends the continue through the same one-shot path.
7. **The message stays a user item with an additive marker** (live and on rebuild), excluded from the count that resets the "own ends in a row" gate, included everywhere else. A failed write shows no line.
8. **Remote Control off:** the continue intent is passed into the start and skips the wish check only then; both "remote off" gates are named in the tests (off with turn starts; off without turn does not; on without turn switched off during the wait does not).
9. **Order under the process limit:** marked chats first, then running chats without a turn, then resting ones.
10. **The mark is written only when it flips** (not on every line).
11. **The text is a reserved, versioned constant:** every text ever used stays recognised on rebuild; a user who types the same text sees the line (accepted).
12. **Refusal criterion wording:** "cannot be started for any reason" with the four as examples; the interrupted line only where the task is shown as chat. The continue comes about half a minute after the start (the quiet wait is unchanged).
13. **Stated limits:** work that runs in the background after a turn ended is not continued; messages waiting behind a running turn are lost at a restart; the first deployment of this feature cannot continue anything (the old server wrote no mark); the server now starts Claude work with nobody present, in the recorded permission mode (never a wider one), and each automatic continue is logged with the task id.
14. **Notice removal:** remove the plan field and the import, keep the "newer" verdict so a newer version does not fall into the "unverified" warning; test newer, equal, older, unreadable.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** The approach is sound and breaks no project rule, but the first plan was not ready to build: probe the real Windows deploy kill, add a log veto and a per-chat continue limit, latch the user stop, make the send decision synchronous against user messages.
- **Findings:** deploy kill leaves the child alone (high, step 0 and item 2) · stale mark (high, item 1) · endless continue when the turn itself restarts the server (high, item 3) · user stop can be lost (high, item 5) · race with a user message (high, item 6) · Connect now cancels the continue (medium, item 6) · turn waiting for a permission or question (medium, item 3 text and step 0) · side effects of the message as a user item (medium, item 7) · two remote-off gates (medium, item 8) · when the mark is cleared (medium, items 4 and 5) · background work after the turn (medium, disclosed in item 13) · start of a turn undefined (medium, item 5 and 13) · refusal criterion lists four of many gates (medium, item 12) · order under the limit (low, item 9) · write on every line (low, item 10) · exact text match (low, item 11) · file limits (low, build brief) · project rules (low, decision record and regression guard note at finalization) · rollout and notice removal (low, items 13 and 14).
- **Known limitations:** items 13.
- **Status:** all taken into the revision; build pending

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build option A with a per-chat bound and a one-attempt rule.
- **Findings:** no per-chat bound (medium, item 3) · when the mark is used up (medium, item 4) · mark wrong around a stop (low, items 1 and 5, step 0) · unattended work in the recorded mode (low, item 13) · A is the smallest option (low, agreed) · lasting cost of the mark and the text (low, items 5 and 11).
- **Known limitations:** none beyond item 13.
- **Status:** all taken into the revision

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-24-chat-continue-after-restart/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed (option A)
- **Findings:** glm, low: the exact text becomes an interface (item 11). openai: none.
- **Reconciliation:** the mini-plan had rejected reading the log as the only source; the reviewers agree, and the revision uses the log as a veto only. No conflict.

## External Plan Review
- **Verdicts:** glm=approve · openai=revise
- **Findings:** stale mark, durable clears (openai high, glm medium: items 1, 5, 10) · a successful start does not prove the continue was accepted; which message wins (openai high: items 6 and 7) · exact text attribution live versus reload (openai medium: item 11) · gate precedence for a stale record after a terminal handoff (openai medium: item 12, gates unchanged) · Remote Control off is a behaviour change with an order question under the limit (glm medium: items 9 and 13) · race with the user's own message (glm low: item 6).

## Step 0 result (probe with the real Claude Code 2.1.357, model haiku, throwaway folder, 24 December 2026)
The parent process spawned Claude Code as the chat engine does (stdin, stdout and stderr as pipes, no shell, hidden window) and was then ended the way the Windows deployment ends the server (`taskkill /F /PID <parent>`, without the tree).
- **During a streaming answer:** the Claude process was gone within 1 second. The session log held the user's message and no answer.
- **While a shell command ran (`sleep 40`):** the Claude process was gone within 1 second. The session log ended with the assistant's tool call and no tool result.
- **Resume with `--resume` and the message "Continue where you stopped.":** after the unanswered tool call Claude ran the tool again, received its result and finished the turn; after the cut answer it wrote the answer again. Both turns ended with a normal result line.
- **Consequences for the design:** a Claude process still alive after a deployment is the exception, so the bounded wait stays a guard and not the main path. An unanswered tool call needs no repair before the continue message. A tool that was running is run AGAIN by the continued turn; this goes into the stated limits (a command with side effects may run twice). Not probed: whether the shell command itself outlives the Claude process.

## Reviews after the build
- **Spec review round 1 (pin cc75617c9): reject**, three divergences, all fixed: a write that fails later left the continue line; a refused "Connect now" did not use up the one attempt and could count twice; the criterion "cannot be started" lacked proofs for a marked chat (process limit, three own ends, interrupted line, resume by the user's next message). **Round 2 (pin fff377a85): pass.**
- **Code review (pin fff377a85): pass with findings**, all fixed in 2b16b9e34 and fda8424cb: "Connect now" could send the continue into a session another process holds (now asks the holder first); a record that cannot be written refused the user's own message (now only the continue is dropped and the count is taken back); a used-up attempt left no trace (now one log line with the task id and a fixed code).
- **External code review: glm=approve, openai=revise.** Fixed: a user stop was forgotten by the restart veto when Claude still printed after the stop (high; the stop now holds until the next user message); the continue line was published before Claude had the message (now only on confirmation); a user who types the reserved text saw a bubble live and the line after a reload (now the line in both, and it still counts as a real user message); the continue start has an explicit marker instead of relying on `needsConversation`; the count is rolled back when it cannot be written.
- **Not changed, with reason:** an unreadable Claude Code version is refused before the chat starts, as before this unit (`chat_cli_unsupported`); item 14's "older or unreadable" means the warning for a version that differs otherwise stays. A transient error of the holder probe keeps waiting the full cap: failing closed is right for a session that may be live elsewhere (DO-NOT #5).
- **Stated behaviour from the fixes:** a turn started by a background-task notification after a user stop is not continued (safe direction). When Claude never replays the continue message but the turn ends, the line appears at that point. A "Connect now" that a gate refuses uses up the one attempt (item 4). A user who types the reserved text while a turn runs sees the muted line without the waiting controls.

## Doubt review (pin f56593337) and what was done (commit da2232f7c)
- **High, the user's message did not always win:** a message or a stop sent during the wait after a restart was refused and the server's continue then went out. Fixed: a real user send, a stop, or a launch start text for a chat with a waiting continue takes the continue away at once, also when that send is refused (log codes `user_message`, `user_stop`).
- **Medium, the bound could be bypassed with nobody present and never aged.** Revision item 3 is replaced by this rule (judgement call of the orchestrator, to be confirmed by the operator): the record keeps the times of the automatic continues of a chat since its last real user message; a continue is allowed only when fewer than 2 lie within the last 60 minutes and fewer than 6 exist in total; only a real user message clears the list (not a finished turn, not the server's own message, not a turn Claude began by itself). A long turn cut by unrelated deployments is therefore continued up to 6 times, at most twice per hour; a turn that deploys the Command Center in a loop stops after 6. An old numeric count is read as that many continues at the entry's last alive time.
- **Low, holder asked too early:** the holder is asked again after the count was written, directly before the launch; held means refused and the count rolled back.
- **Low, a lock left by a killed server cancelled the continue for all chats:** the lock (proper-lockfile 4.1.2) goes stale after 10 s and the helper retries for 31 s in total; the round write at the start now waits 35 s. Nothing waits for it.
- **From the second code review (both low, fixed):** a failed round write no longer clears the mark of a chat that got a process meanwhile; the continue row keeps its place above messages sent after it was written, live as after a reload.
- **Stated limits after these fixes:** the list of times lives in the chat's record entry and starts again when the entry is removed (the chat then needs a user act to get a process anyway). A refusal after the count other than a failed write or a held session keeps the count. "Connect now" in the first seconds after a restart while a stale lock is still there can lose that chat's continue (its own count write waits 2 s). The step 0 limit stands: a continued turn runs an interrupted command again.

## Third code review and second doubt review (pin a652f1741) and what was done (commit d99c1fb1c)
- **Code review round 3: pass**, two low findings, fixed: the mark could be cleared while the server shuts down gracefully (the continue logic now gets no record once the lifecycle is closed); a stale comment on the record field.
- **Doubt review round 2:** all five earlier doubts resolved. Two new ones, fixed: (medium) a line that another Claude session or a background task delivered counted as a real user message on the live path and would have reset the bound; the line's origin is now carried through and only a human origin (or, without an origin, a text that does not open with a delivery tag, the same filter the rebuild uses) counts. Display is unchanged. (low) a launch with a start text took the waiting continue away although that text is never sent into an existing conversation; the continue is now taken only when the text is really sent.
- **Stated behaviour:** a launch refused before the decision to send keeps the continue. Whether Claude Code announces and replays non-human queued messages was not probed with the real CLI; the code no longer depends on the answer.

## Final review state (pin 81aff1112)
- **Code review round 4: pass, no findings.**
- **Doubt review round 3:** both doubts of round 2 resolved. One new low doubt, answered here and accepted as a limit, not fixed: during a GRACEFUL shutdown that falls into the few seconds in which a continue start is under way, (a) a stop or send of the user in those last moments removes the waiting continue in memory but no longer on disk, so the next server may still continue; (b) a shutdown between the count write and the launch loses that attempt and keeps one continue counted; (c) a shutdown during the holder question can still launch a child that the exit then ends, using up the continue. All three need a graceful stop inside that short window; the Windows deployment ends the server with a forced kill and never takes this path; none can repeat. The sentence "the mark stays for the next server" therefore holds for a shutdown outside that window.
