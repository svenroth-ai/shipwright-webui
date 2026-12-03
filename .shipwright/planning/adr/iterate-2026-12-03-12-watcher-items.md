# Iterate ADR: A watcher's proposed answer in the Inbox and the Watched by control (WU 12, AS-6, AS-19)

Run: `iterate-2026-12-03-12-watcher-items` · campaign `assistant-sessions`, unit 12 (the last WebUI unit) · branch
`iterate/campaign-assistant-sessions--12` · effective complexity medium (Step 3.4: no upgrade).

## Context

Leadwright can now watch a session and propose an answer to the question that session asks; the proposal is an open
`watcher_answer` item. The operator could not see it, could not tell whether the question was already answered in the
terminal (Leadwright never closes the item then), could not choose which assistant watches a session, and could not tell a
proposal that will be sent from one that never can be. The answer route that types an approved answer into a session also
carried three known mediums (a trailing backslash, a chunked write that fails unnoticed, an unanchored empty-input check).

## Contract consumed (Leadwright origin/main d97a957, unit 12, PR #176; read with `git show`, never edited)

- Item `{ kind: "watcher_answer", assistant, ref: <turnRef>, sessionTaskId, state, reason }` (`lib/watcher-answer.ts`,
  `schemas/leadwright-state.schema.json`); the kept answer is not in the state file, only the preview in `reason`.
- Reasons (`daemon/watcher-send.ts`, `daemon/watcher-wakes.ts`): `...; proposed answer: <preview>` (a proposes watcher, a failed
  send, the brake form `not sent, ...: the watcher falls back to propose...`), and two notices (`not sent, <why>; answer it in the
  terminal (approving this entry only closes it)[; the answer was: ...]`, `the watched session waits on ...; a watcher never answers
  that`). No structured notice flag exists.
- Commands: `item approve|decline`; `watch set <taskId> --assistant <id>` -> `{ taskId, watch: { assistant, setBy, at }, changed }`;
  `watch clear <taskId>` -> `{ taskId, cleared }`; state `watchedBy: { <taskId>: { assistant, setBy: "operator", at } }`.

## Decision

- **Stage semantics (orchestrator decision of 2026-12-03, binding).** The answer route's `assistant_not_acting` refusal stays: no
  route or contract change. The gap is closed as UX: an item whose watcher is not in stage `acts` says up front that Approve does
  not send and the answer goes in the terminal (Discuss opens the session); a notice says Approve only closes it.
- The server projects a `watcher` view onto each open watcher item (`org-watcher-items.ts`): the watcher's stage, the proposed
  answer, the reason, and whether the question is open, gone or unknown, read from the watched session's transcript by the answer
  route's own rule. Unreadable or unknown never hides buttons; only a confirmed moved turn or a finished session reads as gone.
  The reason is parsed only in the part Leadwright writes (the split at the first `; proposed answer: `; a notice must open with
  its own start and carry its marker before `; the answer was: `), because the preview is a model's text.
- `GET|POST /api/org/tasks/:taskId/watch` (`org-watch.ts`): the read is the validated reader (no CLI); the write runs `watch set|clear`
  through the CLI with the secret on stdin, behind the host allowlist, operator guard, `orgWriteGuard`, an 8 KB body limit, and for
  `set` the browser's own Sec-Fetch-Site (like `trust set`: an acting watcher answers for the session). The `WatchedByControl` on the
  task page renders nothing without leadwright.json.
- Answer route carry-over: trailing backslashes are stripped; a chunked write that fails reports through `onDone` and the route
  answers 503 `answer_write_failed` with a `landed: false` audit (a paste-end is written only for a burst abandoned after its start; a
  30 s timeout reports failure and writes nothing more); the empty-input check is anchored to the lowest bordered input box.
- Limiter and in-flight carry-over: the read limiter key carries the deadline (a 2.5 s read never joins a 45 s one); the in-flight key
  of a decision or watch change is held until the CLI child's real end (`onClosed`) or a 2 minute cap (`org-exclusive.ts`);
  `Origin: null` is refused for CLI reads; `messageUnreadable` fails closed; the item list does not refetch on window focus.

## Design decisions (differences from the approved mockup 01-inbox.html, recorded)

- Design decision: an answered question stays listed as "Already answered in the terminal, nothing sent" with no buttons (the sub-iterate's acceptance criterion 2 and the brief), instead of the mockup's "both rows go". Leadwright never closes a watcher item when the operator answers in the terminal, so the WebUI cannot remove it; the closing fix is Leadwright's and is carried over.
- Design decision: the proposal is listed in the "Your assistants" group, not under the project session row (the orchestrator named this gap to carry over); its aria-describedby points to its own question line, which names the session. The move needs the operator's design call and is carried over.
- Design decision: the mockup's editable answer field in the sheet is not built: Leadwright's contract keeps the answer out of the state file and offers no command to read or change it, so the sheet shows the preview only. Carried over as a Leadwright contract request.
- The input box after a write that fails part-way: chunks already written stay in the box (only the paste is closed); the frozen criterion was reworded to promise only that the operator is told it did not land.

## Rejected alternatives

- Send a proposes watcher's approved answer anyway (change the answer route): overrides the binding decision and grants authority
  Leadwright withholds on purpose.
- Ask Leadwright to close the item when the session moves on (and flag notices): the right long-term fix, a cross-repo change;
  carried over to Leadwright. The WebUI check is its stand-in.
- Show proposals as plain text with no question check or stage wording: leaves a dead proposal looking sendable.

## Consequences

- An answered watcher item has no buttons and Leadwright never closes it, so it stays listed until Leadwright closes it (carried
  over). The newest items are checked first so these old ones do not use up the eight reads per list request.
- A free-text proposal's question line names the session but not the question text (the transcript reader keeps text only for a
  pending menu question); carried over.
- The WU 11 ADR's write-failure bullet ("a failed write is reported as sent") no longer holds: a failed write is 503 and audited
  `landed: false`.

## Architecture Review (external, `--mode architecture`)

glm approve, openai revise (include the watcher in the existing task read instead of a dedicated GET). Kept: the task response
belongs to another server module and the control needs the candidate list too; one small GET is cheaper than widening it.

## Internal reviews

`architecture_internal`: approve A; its mediums (a way out for answered items, an `unknown` state, acceptance criteria for the stage
wording, a locked-down POST, scoping the answer-route work) are done or carried over. `plan_internal`: its mediums were fixed
(notice spoofing and the answer split anchored to Leadwright's own words, the read cap taken newest first, `Sec-Fetch-Site` for
`set`, paste-end only for an abandoned burst, a missing task reads unknown, a cut-off preview says so); the synchronous transcript read
is carried over.

## External-Plan-Review-Findings

glm: the transcript read path to name (accepted, named in the mini-plan and the code header); the render-to-Approve race and the stale
stage note (accepted: display hint, Leadwright's `stillMayAnswer` and the route's turn check decide); four reason forms tested
(accepted-and-fixed: template conformance test). openai: distinguish open, answered, moved, unavailable (partly: open, gone, unknown);
the partial chunked write (accepted: reported not delivered, recorded unknown on timeout); the vendored CLI is behind origin/main
(carried over); the placement under the session row (rejected-with-reason: needs the operator's design call, carried over).

## External-Code-Review-Findings

openai: stale older items stay unknown past the cap (accepted-and-fixed: newest first; the rest carried over); a moved-turn notice
loses its notice wording (rejected-with-reason: acceptance criterion 2 says an answered question has no buttons); paste-end after a
drain (accepted-and-fixed); free-text question text (carried over); watch route untested (false: the diff given to the reviewer
excluded tests; `org-watch.test.ts` covers it). glm: the paste-end byte (checked: ESC present); unknown stage fabricated as watches
(accepted-and-fixed: unknown reads as no stage); kill outcomes are `transport_failed` with an unknown outcome (checked).

## Review cascade

Spec-reviewer: round 1 REJECT (three mockup differences and one criterion: recorded as design decisions above, criterion reworded), round 2 PASS.
Code-reviewer (no high): the cut-preview note wording (fixed, tested); a stage parser shared by two routes, a typed chunker result, a per-session read cap, the timeout burst not cancelled, a duplicate paste-end constant (carried over); two comment and stage fixes (done).
Doubt-reviewer: an item of an assistant that is no longer the session's watcher read as sendable (fixed: no stage unless it is the current active watcher); a failed contract probe held the in-flight key for the cap (fixed: the end is reported before any write); queued writes drain before the paste end (rebutted, close-on-abandon carried over); set needs Sec-Fetch-Site on plain http off localhost (the trust set trade, plain-words error added).

## Orchestrator cascade (round 3f-bis): fixes on the branch

The stuck note now says approving sends only if this assistant is the session's current, active watcher in stage Acts when Leadwright next runs, otherwise a notice follows, and points at Decline to close without sending (the route refusal still stays; no contract change). A reason Leadwright's wording does not positively identify as a proposal reads as a notice (fail closed). A cut-preview line says approving sends only for a sendable item. A write the route gave up on (30 s) is told to write no further chunk, then its paste is closed behind it. Torn-down teardown reports an error, and the empty-input check needs only footer hints or rules below the lowest box. Carried over: the synchronous 8 MiB transcript tail read on the polled list; the live capture of the current Claude Code input layout (operator).

## Self-Review

See `self-review-payload.json` in the run folder: 8 of 8 pass. The hygiene probe found nothing.

## Confidence Calibration

Boundaries: Leadwright's reason wording and watch replies, the two server/client view types, the transcript turn rule, the pty write
chunker. Probes: (1) every reason template Leadwright d97a957 writes, parsed by the projection: one finding (the split at the last mark
and a spoofable notice marker, found by the plan review), fixed; (2) the same templates again after the fix, plus preview text carrying
the marker: no finding; (3) a real-transcript question check for an open menu, a moved turn, a done session, an unknown task and an
unreadable file: no finding. Two consecutive probes without a finding: asymptote reached. Not probed: a real Leadwright process and a
real session (the live suites stay behind their env gate, and 4A3's live proof is the operator's).

## Follow-ups

Carried over in `result.json` (no triage cards).
