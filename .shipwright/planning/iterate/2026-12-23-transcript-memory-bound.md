# The task page holds only the newest part of a session log in the browser

- **Run:** iterate-2026-12-23-transcript-memory-bound
- **Type:** bug, medium
- **Spec impact:** ADD two criteria (FR-01.02, FR-01.66)
- **Reported by the operator on 23 December 2026:** the task page crashes on the phone "alle paar Sekunden", on every tab.

## Root cause (measured, not assumed)
The task page mounts `useTaskTranscript` (client/src/hooks/useTaskTranscript.ts) for every tab. Its first request, and every 60th poll after it (`RESYNC_EVERY_POLLS`), asks the transcript route with `fromByte=0` and keeps the whole answer as one string; `useMissionLive` parses that string again. Measured on the live page with a phone-size headless Chromium against a session log of 235 MB: one response of 245.2 MB, a JS heap of 747 MB with 1190 DOM nodes. iOS ends the page and reloads it; the server log shows the page request repeating. The defect is old; it grows with the session log. The chat itself is not involved (it has its own server-side history window).

No limit exists anywhere on that path: not on the route (parameters `fromByte` and `expectFingerprint` only), not on the hook, not on the parse.

## What changes
(Revised after the plan and architecture reviews; the reviews are recorded below.)

1. **Server: one bound for every request.** The transcript route (`server/src/external/transcript/routes.ts`, reader `readChunk` in `server/src/core/session-watcher.ts`, bounded read from `core/session-jsonl-io.ts`) takes a new optional query parameter `tailBytes=<n>` next to `fromByte`. Rule: when the unread range `[fromByte, EOF)` is at most `n` bytes, the answer is the ordinary delta, as today. Otherwise the answer is the newline-cut end of the file of at most `n` bytes, marked `tail: true`, with its real `fromByte` and `toByte`. So a baseline is simply `fromByte=0` plus the bound, and a stale cursor far behind the end (a phone tab that slept) is bounded as well.
   - Size and start offset come from the same file handle as the bytes (`readRangeFromDisk` with a negative offset, one peek byte before the window to know whether the first line is whole). Cut on the byte `0x0a` before decoding (rule 5, UTF-8 safe). The read keeps the retry rules of rule 6.
   - **Invariant: every returned `toByte` is 0 or directly follows a newline.** When the window holds no complete line (one line longer than the window, or the file shrank during the read), the answer is `content: ""`, `fromByte: 0`, `toByte: 0`, `tail: true`.
   - `tailBytes` present but not a positive integer: `400`. Above the server maximum (8 MiB): clamped. Absent: today's answer, byte for byte. The endpoint stays stateless (rule 4); the state transitions that ride on the poll are untouched.
2. **Client hook** (`client/src/hooks/useTaskTranscript.ts`): every request carries `tailBytes` = one named constant (4 MiB; see the measurement duty below). `accumulate` decides from what the server echoed:
   - `tail: true` or `fromByte === 0` with content: a snapshot. If the held text overlaps it (the snapshot's first line is found in the held text and the held text from there is a prefix of the snapshot), the held head is kept and only the new end is appended; otherwise the snapshot replaces the text. This keeps the periodic resync from cutting the head once a minute while it still replaces a file that was swapped under the same name.
   - An empty tail while the file has a size: keep the text, set the cursor to 0 (the next poll is a baseline again).
   - A delta at the cursor: appended, as today.
   - **Bound while growing:** when the held text passes twice the limit (counted in string length, never used for the cursor), the next poll is a replacing baseline (no overlap keep), which brings it back to about the limit. No separate trimming code.
   - `truncated` has one source: the buffer starts at a byte above 0 (`headByte > 0`), kept in the buffer next to the text, reset on `missing` and on a task switch, kept with the kept text on `rotated` and on a rejected chunk. The model name of a cut snapshot falls back to the one known before when the window holds none.
   - The periodic resync is skipped while the fingerprint of the last accepted answer equals the one of the last baseline (an idle page downloads nothing).
3. **Mission tab:** `truncated` travels with the text (`TaskDetailPage` -> `MissionBody` -> `useMissionLive`, latched together with the frozen text while the tab is hidden). When it is set: the feed carries a flag and shows one muted line that earlier activity is not shown (a flag on the feed model, not a card); no "Session started" time and no opening topic are derived from the cut text. Everything the server supplies (artifacts, gates, run summary, the list of agents) is unchanged.
4. Docs: CLAUDE.md rule 4 line names the parameter (one line, numbering unchanged); `architecture.md` note via the finalization bullet.

## Accepted limits (stated, not hidden)
- With a cut log the lifecycle stage is derived from the window only; when the kickoff marker has left the window the stage can read coarser than before.
- Reports of agents whose cards lie in the cut part are no longer available from the feed; the agent detail falls back to the agent's own transcript.
- When the head is cut (about once per limit of growth) the feed's rows are rebuilt, so an expanded row collapses.
- During a deployment an already loaded old page still asks without the bound until it reloads.
- A phone-size desktop browser cannot prove that iOS keeps the page; the operator confirms on the phone after deployment.
- A single log line longer than the limit can never be delivered and is not shown. After such a line the next snapshot starts behind it, so the text held until then is replaced by the newer part and the feed says that earlier activity is not shown; when the log ends in such a line, the feed shows only that notice until a further line is written. Measured on the 150 largest local session logs (2.08 million lines): 14 lines above 2 MiB in 7 files, longest 3.6 MB, no log ending in one.
- The limit counts bytes of the session log. The JSON body of an answer escapes quotes and backslashes again and can be up to about twice as large.
- The held text peaks at about three times the limit (the replacing baseline fires above twice the limit, one more bounded answer can land before it).
- New page against an older server process that ignores the bound: the whole log is downloaded once; after the server is restarted the text returns to the bound with the next change of the log, or with a reload.

## Measurement duty (decides the constant)
Before and after, on an isolated stack with a seeded log well above the limit and a phone-size headless browser with CPU throttling: largest transcript response, JS heap after load and at the worst case (text just under twice the limit, session growing), and main-thread time per poll with the Mission tab open. If the per-poll time is not comfortable at 4 MiB, lower the constant or switch `useMissionLive` to the existing incremental parser (`useParsedTranscript`); say which and why.

## Criteria
- Given a task whose session log is larger than the limit, when its page is open on any tab, then no answer of the transcript route carries more than the limit (first load and periodic resync alike), the text the page keeps stays bounded while the session grows, and the page stays open on a phone.
- Given a task whose session log is larger than the limit, when the Mission tab shows its activity, then the feed starts with a line saying that earlier activity is not shown and shows no session start time taken from the cut part; given a log within the limit, then the Mission tab shows what it shows today.

## Affected boundaries
- HTTP: `GET /api/external/tasks/:id/transcript` gains one optional parameter and one optional response field. Mirrored types on both sides (DO-NOT #7: no cross-package import).
- Client memory: the accumulated string and its parse.
- Not touched: Claude's JSONL (read only), the chat engine, session-info, mission-context, the inbox derivation.

## Mini-plan
See `.shipwright/planning/iterate/2026-12-23-transcript-memory-bound-miniplan.md` (work breakdown, test strategy, the alternative considered).

## Out of scope
- Loading older activity on demand in the Mission tab.
- The server-side whole-file reads of the inbox derivation.
- The chat's own history window.

## Tests
- Server unit: delta within the bound equals today's answer; unread range above the bound returns the cut tail with real offsets; stale cursor far behind; file smaller than the bound (`fromByte` 0); window starting exactly on a line; unfinished line longer than the window (empty answer, offsets 0); finished line longer than the window; shrink during the read; invalid values 400; clamp; no parameter = today's answer byte for byte.
- Client unit: every request carries the bound (first load, delta, resync, after a rejected chunk, after `rotated`); snapshot with overlap keeps the head and appends; snapshot without overlap replaces; empty tail keeps the text and rewinds; passing twice the limit makes the next poll a replacing baseline; `truncated` from `headByte`, including small file = false; resync skipped on an unchanged fingerprint; model name carried over.
- Mission unit: truncated feed has the flag and the line, no start time, no opening topic; a window that starts on an orphaned tool result derives without error; untruncated feed unchanged; hidden tab keeps text and flag together.
- Browser: seeded log well above the limit on desktop and phone projects; assert `toByte - fromByte` of every transcript answer is within the limit, including a forced resync and a catch-up after the log grew by more than the limit between two polls; the Mission tab shows the line.

## Confidence Calibration
- **Boundaries touched:** transcript route query (`tailBytes`), the positional reader in `core/session-jsonl-io.ts`, the client fold in `hooks/transcriptBuffer.ts`, the Mission feed model (`truncated` flag).
- **Empirical probes run:** isolated stack, synthetic 60 MB log, Pixel 5 size, 4x CPU throttle, Mission open. Before: largest response 61 MB, heap after load 189 MB (worst 213), 3.8 to 5.4 s main thread per poll, longest task 6.9 s, 66,630 DOM nodes. At 4 MiB: 4.06 MB, 22/35 MB, 0.58 s (worst 1.42 s), 1.8 s. At 2 MiB: 2.03 MB, 15/23 MB, 0.37/0.40 s, 0.64 s, 4,335 nodes. At 1 MiB: 1.01 MB, 12/16 MB, 0.28/0.52 s. **Decision: the constant is 2 MiB**, because at 4 MiB the worst poll took longer than the 1 s poll interval; 1 MiB gains little and shows half the history. `useParsedTranscript` was not adopted: parsing is about a tenth of the per-poll cost (16 ms against 126 ms in a Node benchmark at 4 MB). Per-poll figures are single runs.
- **Departures from "What changes":** the limit is 2 MiB, not 4 MiB; `readRangeFromDisk` takes a start function instead of a negative offset (size and start still from one handle); the overlap keep also requires the snapshot to start at or before the held cursor, because Claude logs repeat identical bookkeeping lines.
- **Test Completeness Ledger:** recorded in the run's test results at finalization (reader, route, fold, Mission flag, browser bound; integration row: route plus hook in the browser spec 128).
- **Confidence-pattern check:** depth: reproduce-first tests failed before the fix (16 server, 10 hook); breadth: both consumers of the text (Mission feed, header model name) covered; remaining cost stated: about 0.4 s per poll at 4x throttle while a large session grows.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** Right direction and proportionate, but not as first written: bound the deltas too, make the resync verify rather than cut the head every minute, define the cursor when the window holds no complete line.
- **Findings:** deltas unbounded (high, fixed: one bound for every request) · resync slides the window every minute (high, fixed: overlap keep) · window without a complete line corrupts the cursor (high, fixed: invariant and empty answer) · offsets from the discovery stat (medium, fixed: same handle) · topic, stage and agent reports derive from the head (medium, fixed for topic, stage and reports disclosed) · `truncated` can disagree with frozen text (medium, fixed: latched together, single source `headByte`) · per-poll parse cost on a phone unproven (medium, fixed as a measurement duty that decides the constant) · 8 MiB and the unit of the threshold (medium, fixed: client 4 MiB, server maximum 8 MiB, threshold in string length) · idle page re-downloads every minute (low, fixed: skip on unchanged fingerprint) · invalid `tailBytes` (low, fixed: 400) · fingerprint and rewind sequences (low, fixed: tests) · body-size assertion and the line as a card (low, fixed: assert on offsets, flag on the feed).
- **Known limitations:** stage from a cut window; agent reports in the cut part; rows rebuilt when the head is cut.
- **Status:** 10 fixed, 2 fixed in part with 3 disclosed limits

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build it; take option A as a cap on every request and without a separate client trimming rule.
- **Findings:** deltas unbounded (medium, fixed) · separate trimming rule is a second mechanism (medium, fixed: passing the threshold makes the next poll a replacing baseline) · topic and stage from a cut log (low, topic fixed, stage disclosed) · 8 MiB unjustified (low, fixed: 4 MiB, decided by measurement) · alternatives B to E (low, agreed).
- **Known limitations:** the reviewer notes that the sanitized spec copy still held the mini-plan's rejection reasons, so the pass was not fully blind. The mini-plan section has since moved out of the spec.
- **Status:** 4 fixed, 1 disclosed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-23-transcript-memory-bound/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed (option A)
- **Findings:** glm, low: measure the phone heap after the change and keep one named constant (accepted, measurement duty above). openai: none; notes that the full activity history from the live buffer is no longer available (accepted, out of scope: loading older activity on demand).
- **Reconciliation:** the mini-plan had rejected the server-side feed (option C) as too large for a crash fix; neither reviewer recommended it. No conflict.

## External Plan Review
- **Verdicts:** glm=approve · openai=revise
- **Findings:** openai, high: deltas after a long pause are unbounded (fixed: one bound for every request, test with growth above the limit between two polls) · openai, medium: window with zero complete lines (fixed: invariant, tests for an unfinished and a finished oversized line) · openai, medium: the browser test must reach the resync, and a desktop browser cannot prove iOS (fixed: forced resync in the test; iOS confirmation by the operator disclosed) · glm, medium: `tail: true` on a small file must not mean cut (fixed: `truncated` from `headByte > 0`) · glm, medium: oversized single line (fixed, as above) · glm, low: check a client-side response size guard early (taken into the build brief) · glm, low: `truncated` must survive snapshot replacement (fixed: derived from the buffer) · glm, low: version skew during deployment (accepted and disclosed).

## Code Review (code-reviewer, three rounds)
- **Round 1 (pin b666b62c6):** medium: an empty tail on an empty buffer did not mark the head as cut (fixed) · low: overlap matched by text only (fixed: exact in bytes) · low: a server ignoring the bound was asked for the whole log on every poll (fixed) · low: stale comments (fixed).
- **Round 2 (pin c19730552):** medium: the flag for a server ignoring the bound was never cleared (fixed: any cut answer clears it) · low: no multi-byte overlap test (added).
- **Round 3 (pin 0e75e6408):** no findings.

## Doubt Review (doubt-reviewer, pin 0e75e6408)
- **Medium, a line above the limit makes the page drop held history:** disclosed under "Accepted limits" with the measured count; a test now covers the sequence (held text, empty tail, small snapshot behind the long line). Not changed in code: keeping the old text with a hole in the middle would show a history with a silent gap, and every log that holds such a line is above the limit and cut anyway.
- **Low, the body can exceed 2 MiB through JSON escaping:** disclosed; the limit counts log bytes.
- **Low, an idle session keeps a whole log taken from an old server:** disclosed; it ends with a reload or the next log change.

## External Code Review
- **Verdicts:** glm=approve · openai=revise
- **openai, high, quadratic overlap search on many identical lines:** fixed. The place is computed from the byte offset and compared once; test with 200,000 identical lines.
- **openai, medium, an empty delta may echo an offset that does not follow a newline:** not changed. The client's cursor always follows a newline (every accepted `toByte` does), so the ordinary path answers `fromByte = toByte = cursor`; the clamp after a shrink is the existing path, whose answer the client rejects and rewinds.
- **openai, medium, `rotated` followed by an empty tail clears the shown text:** not changed. After a rotation the shown text belongs to another file; showing the notice instead of it is correct.
- **openai, low, architecture note missing:** written at finalization.
- **glm, low, `size` from the discovery stat:** not changed; it belongs to the fingerprint (existing, documented in `session-watcher.ts`).
- **glm, low, overlap cost:** fixed with the item above.
- **glm, low, the browser test cannot tell the periodic resync from a replacing baseline:** accepted as is; the hook tests separate the two.
- **glm, low, desktop project:** checked, spec 128 runs in the desktop and the phone project (5 passed).
