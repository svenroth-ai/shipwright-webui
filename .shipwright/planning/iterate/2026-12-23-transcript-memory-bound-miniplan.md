# Mini-plan: bound the session log the task page keeps

- **Run:** iterate-2026-12-23-transcript-memory-bound
- **Spec:** .shipwright/planning/iterate/2026-12-23-transcript-memory-bound.md

## 1. Approach
**Revised after review: the spec's section "What changes" is authoritative (one bound for every request, overlap keep on resync, the newline invariant, `truncated` from `headByte`, client constant 4 MiB decided by measurement). Where this file says otherwise, the spec wins.**

The transcript route gets an optional `tailBytes` parameter that returns only the newline-cut end of the file with its real byte offsets and an echoed `tail: true`. The client's baseline requests (first load, resync every 60th poll, rewind after a rejected chunk or a rotation) use it with a limit of 8 MiB; deltas keep using the byte cursor. The accumulated string is trimmed at a line boundary when it passes twice the limit. A `truncated` flag reaches the Mission feed, which then starts with a muted line and derives no session start time.

## 2. Work breakdown
1. Server reader: tail window read in `core/session-watcher.ts` (`readChunk` gains an optional `tailBytes`), using the bounded reader of `core/session-jsonl-io.ts`; one peek byte before the window decides whether the first line is partial; end trimmed to the last newline as today; fingerprint and rotation rules unchanged. Test: larger file, smaller file, exact boundary, a line longer than the window, equivalence with today's answer when the parameter is absent.
2. Route: parse and clamp `tailBytes` (positive integer, fixed server maximum), pass through, echo `tail`. State transitions untouched. Test: route tests for the parameter and for invalid values.
3. Types: mirrored `TranscriptChunk` field `tail?: boolean` on server and client (no cross-package import).
4. Client call: `getTranscript` accepts `tailBytes` (watch the size ceiling of `externalApi.ts`).
5. Hook: constant `TRANSCRIPT_TAIL_BYTES`; baseline requests send it; `accumulate` replaces on `tail === true` or `fromByte === 0`; trimming with a `truncated` flag on buffer and result; a rejected chunk rewinds to a tail baseline. Test: adapt and extend the `useTaskTranscript.*` tests.
6. Mission: `truncated` through `TaskDetailPage` -> `MissionBody` -> `useMissionLive` -> `deriveActivityFeed` context; the muted first row; no session start divider when truncated. Test: feed unit tests.
7. Browser test with a seeded log well above the limit: no transcript response above the limit plus slack over several polls, Mission shows the line, phone project included. Adapt `103-transcript-cursor-single-walk.spec.ts` to the new baseline request.
8. Docs: CLAUDE.md rule 4 line (one line), architecture bullet at finalization.

## 3. Component hierarchy
TaskDetailPage (useTaskTranscript) -> MissionBody -> useMissionLive -> MissionActivityFeed. No new component; one new feed row kind or a flag on the feed model.

## 4. Data model changes
None on disk. HTTP: one optional query parameter, one optional response field.

## 5. Test strategy
Reproduce first (failing tests before the fix): server tail read, hook baseline request, hook trimming. Then the Mission unit tests and one browser test on desktop and phone projects. Full suite at F0. A before/after measurement of response size and JS heap with a phone-size headless browser on an isolated stack goes into the confidence section.

## 6. Alternative approach
Move the whole activity-feed derivation to the server so the browser receives cards and never raw log. Rejected for this fix: it needs mirrored card types, a server-side memo and a rewrite of the Mission data path, which is far more than a crash fix should carry; the bounded tail removes the crash with one parameter and keeps every existing consumer working.
