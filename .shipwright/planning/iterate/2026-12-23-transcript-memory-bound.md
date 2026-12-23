# The task page holds only the newest part of a session log in the browser

- **Run:** iterate-2026-12-23-transcript-memory-bound
- **Type:** bug, medium
- **Spec impact:** ADD two criteria (FR-01.02, FR-01.66)
- **Reported by the operator on 23 December 2026:** the task page crashes on the phone "alle paar Sekunden", on every tab.

## Root cause (measured, not assumed)
The task page mounts `useTaskTranscript` (client/src/hooks/useTaskTranscript.ts) for every tab. Its first request, and every 60th poll after it (`RESYNC_EVERY_POLLS`), asks the transcript route with `fromByte=0` and keeps the whole answer as one string; `useMissionLive` parses that string again. Measured on the live page with a phone-size headless Chromium against a session log of 235 MB: one response of 245.2 MB, a JS heap of 747 MB with 1190 DOM nodes. iOS ends the page and reloads it; the server log shows the page request repeating. The defect is old; it grows with the session log. The chat itself is not involved (it has its own server-side history window).

No limit exists anywhere on that path: not on the route (parameters `fromByte` and `expectFingerprint` only), not on the hook, not on the parse.

## What changes
1. **Server, transcript route** (`server/src/external/transcript/routes.ts`, reader in `server/src/core/session-watcher.ts` / `session-jsonl-io.ts`): a new optional query parameter `tailBytes=<n>`. With it the server ignores `fromByte`, reads only the last `n` bytes of the file, drops the partial first line (cut on a newline, rule 5) unless the window starts at byte 0, and answers with the chunk's real `fromByte` and `toByte` and an echoed `tail: true`. `n` is clamped by the server to a fixed upper bound. Without the parameter the route behaves exactly as today. The endpoint stays stateless (rule 4); the state transitions that ride on the poll are untouched.
2. **Client, hook:** every baseline request (first load, the periodic resync, after a rejected chunk, after `rotated`) asks with `tailBytes` = the limit (8 MiB, one named constant) instead of `fromByte=0`. `accumulate` treats a chunk the server marked `tail: true` as a replacing snapshot, like `fromByte === 0` today, and decides from what the server echoed. Deltas continue from the byte cursor as today. When the accumulated text grows past twice the limit, its head is dropped at a line boundary so that about the limit remains; the byte cursor is unaffected. The result says whether the head is missing (`truncated`).
3. **Mission tab:** when the head is missing, the activity feed starts with one muted line that earlier activity is not shown, and no "Session started" time is taken from the first line it happens to hold. Everything the feed derives from the server (artifacts, gates, run summary, agents list) is unchanged.
4. Docs: CLAUDE.md rule 4 line names the new parameter (one line, numbering unchanged); `architecture.md` note via the finalization bullet.

## Criteria
- Given a task whose session log is larger than the limit, when its page is open on any tab, then no answer of the transcript route carries more than the limit (first load and periodic resync alike), the text the page keeps stays bounded while the session grows, and the page stays open on a phone.
- Given a task whose session log is larger than the limit, when the Mission tab shows its activity, then the feed starts with a line saying that earlier activity is not shown and shows no session start time taken from the cut part; given a log within the limit, then the Mission tab shows what it shows today.

## Affected boundaries
- HTTP: `GET /api/external/tasks/:id/transcript` gains one optional parameter and one optional response field. Mirrored types on both sides (DO-NOT #7: no cross-package import).
- Client memory: the accumulated string and its parse.
- Not touched: Claude's JSONL (read only), the chat engine, session-info, mission-context, the inbox derivation.

## Mini-plan
1. Reproduce first: a failing server route test (a file larger than the window returns only the window, newline-cut, `tail: true`, real offsets) and failing hook tests (a tail snapshot replaces; growth past twice the limit trims at a line boundary and sets `truncated`; the resync asks with `tailBytes`).
2. Server: positional tail read reusing the existing bounded reader (`readRangeFromDisk` already takes a negative offset), one peek byte to know whether the window starts on a line boundary; clamp; echo `tail`.
3. Client: `getTranscript` argument, `accumulate`, trimming, `truncated` on the result; adapt the tests that pin whole-file baselines (`useTaskTranscript.accumulate/cursor/cursor-reset/resilience`, e2e `103-transcript-cursor-single-walk`).
4. Mission: `truncated` flows `TaskDetailPage` -> `MissionBody` -> `useMissionLive` -> feed; the muted first line; no start divider when truncated.
5. Browser test: a seeded session log well above the limit; assert that no transcript response body exceeds the limit plus slack, that the Mission tab shows the line, and that the page works at phone size.

**Alternative considered:** move the whole feed derivation to the server (the browser gets cards, never raw log). It removes the client parse entirely but needs mirrored card types, a server-side memo and a rewrite of the Mission data path: too large for a crash fix. **Also considered:** stop sending content while the Mission tab is not shown. It does not help once Mission is opened on a phone, so it cannot replace the limit; left out to keep the fix small.

## Out of scope
- Loading older activity on demand in the Mission tab.
- The server-side whole-file reads of the inbox derivation.
- The chat's own history window.

## Tests
- Server unit: tail read (larger file, smaller file, exact boundary, a single line longer than the window, clamp, invalid values, no parameter = today's answer byte for byte).
- Client unit: `accumulate` with tail snapshots, trimming, `truncated`, resync and rewind requests carry `tailBytes`, model name still found.
- Mission unit: truncated feed has the line and no start divider; untruncated feed unchanged.
- Browser: large seeded log, response size bound, Mission line, phone size.

## Confidence Calibration
- **Boundaries touched:** to fill after the build.
- **Empirical probes run:** to fill after the build (before/after heap and response size with the phone probe on an isolated stack).
- **Test Completeness Ledger:** to fill after the build.
- **Confidence-pattern check:** to fill after the build.

## Architecture Review
To fill at the external review step.
