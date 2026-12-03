# Campaign units: wake-session, WebUI

Repo: shipwright-webui (WU). Campaign `wake-session`. Brief: `.shipwright/planning/campaigns/2026-12-03-wake-session-BRIEF.md` (rev 1). Generated from one source; the live unit specs under `.shipwright/planning/iterate/campaigns/wake-session/sub-iterates/` start as copies of these sections. Where a live spec adds "Carried over" items later, the live spec wins for its unit.

## Unit 4: Wake tasks: create (daemon only, idempotent), start, hide, close

Slug `wake-task`. Requirement FR-01.78. Complexity floor medium. depends_on: none. Cross-repo wait: LW 2B.

### Scope

WU brief sections 3 and 4. Leadwright's daemon creates a wake task through `POST /api/external/tasks` (`server/src/external/tasks/create.ts`) with its daemon token, `leadTaskKind: "wake"` and an idempotency key, claims it, and starts it through `POST /api/external/tasks/:id/start-in-terminal` (`server/src/external/assistant-start/start-route.ts`). First answer: does create or start require a project or a backlog entry for such a task, and does any middleware already check a token on create? Record both and make a wake task work without a project (or with one fixed internal value, recorded). Accept `leadTaskKind: "wake"` on create only with a valid daemon token, never from the browser or any other token; today WU strips unknown kinds (`task-lead-kind.ts:31`, `task-claim-on-disk.ts:63`) and classifies assistant tasks in `assistant-task.ts`: extend all three. Idempotency (any kind, not only wake): the key has the form `<kind>:<assistant>:<id>` and is stored on the task record with a hash of the request body, kept across a WebUI restart; a repeat with the same key and body returns the existing task, a repeat with a different body answers 409. Close and activity (Leadwright closes idle wake sessions): add a close route for a wake task that only the daemon token may call and that marks the task done and ends its terminal process, and report a `lastActivityAt` timestamp (last terminal input or output) in liveness. The start route accepts a claimed wake task with the perimeter Leadwright's `task-launch-spec` returns for kind `wake` (read the contract from Leadwright origin/main after its unit 2B merged; re-vendor `server/src/vendor/leadwright` to that revision and record the minimum compatible Leadwright revision with a compatibility check, carried over). Liveness reports a wake task as for a card task; `task done` closes the task and its terminal (verify or make it so). The board and backlog lists hide wake tasks; the assistant page shows a running wake task under "Doing now" with its terminal reachable and a stuck one (not done, not live) as stuck. Done wake tasks are hidden; decide pruning and record it (up to 20 per assistant per day). Carried over: `startCallerOf` checks header presence only; set a verified caller in context and confirm on Leadwright origin/main that the daemon's liveness poll sends the token.

Gated live test (this repo's live-test gate and manifest): create and start one wake task with a real `claude` in a temp WebUI data folder and a temp leads root (never ~/.shipwright-webui or ~/.claude/leads), check liveness and close, and record the start time and the first-turn cost in the iterate record (WU brief section 4: the orchestrator reports them).

Files likely touched: server/src/external/tasks/create.ts, server/src/external/assistant-start/, server/src/core/sdk-sessions-store.ts, task-lead-kind.ts, task-claim-on-disk.ts, assistant-task.ts, server/src/vendor/leadwright/, client board and backlog lists, assistant page "Doing now", tests.

Requirement: FR-01.78. depends_on (this repo): none.
Cross-repo wait (orchestrator protocol, brief section 10 / WU brief section 7): LW 2B must be merged on the other repo's origin/main before this unit is claimed.

Complexity floor: medium (deliberate: forces the external plan and code reviews on every unit). The brief is the real spec: .shipwright/planning/campaigns/2026-12-03-wake-session-BRIEF.md (shipwright-webui (WU) unit 4; read sections 3, 4 first).

Hard rules: never start the Leadwright daemon, any assistant or the production WebUI server; never install the session_waiting hook; tests use temp folders and never write into the real ~/.shipwright-webui or ~/.claude/leads; a live test only behind this repo's live-test gate and manifest, excluded from CI; heavy test runs through the F0 tool; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Name the Leadwright contract you consume, read from Leadwright's merged origin/main (git fetch; read-only), never from this brief alone.

### Acceptance criteria

- [ ] Given a create request with `leadTaskKind: "wake"` and a valid daemon token, When it is handled, Then the task is stored with the kind kept, needs no project (or carries the recorded internal value), and is missing from the board and backlog lists; a repeat with the same idempotency key and body returns the same task, also after a WebUI restart, and a repeat with the same key and a different body answers 409.
- [ ] Given a running wake task, When the daemon calls the close route with its token, Then the task is done and its terminal process ends; Given the browser or another token, Then the close is refused.
- [ ] Given a wake session whose terminal had input or output at time t, When liveness is read, Then it reports `lastActivityAt` t.
- [ ] Given a wake task that is not done and not live, When the assistant page is shown, Then it is shown as stuck; Given more than the recorded pruning limit of done wake tasks, Then the oldest are pruned as recorded.
- [ ] Given a start or liveness request, When the caller is checked, Then a verified caller (daemon or operator) is set in the request context, not header presence alone.
- [ ] Given the same create request from the browser, without a token, or with any token that is not the daemon token, When it is handled, Then it is refused and nothing is stored.
- [ ] Given a claimed wake task, When the daemon calls the start route, Then the session starts with the perimeter `task-launch-spec` returns for kind `wake` and the assistant page shows it under "Doing now" with its terminal reachable; Given an unclaimed one, Then it is refused as today.
- [ ] Given a start or liveness request without a valid daemon token or operator credentials, When it arrives, Then it is refused.
- [ ] Given a running wake session that runs `task done`, When the close arrives, Then the wake task is done and its terminal process ends.
- [ ] Given 20 done wake tasks, When any task list is shown, Then none of them appears.
- [ ] Given the vendored Leadwright CLI contract, When the drift test runs, Then it equals Leadwright origin/main at the recorded revision.
- [ ] Given the gated live test is enabled, When it runs, Then a real wake session starts in temp folders, reports live, closes, and the start time and first-turn cost are recorded.

## Unit 5: A proposing watcher's approved answer is sent once; Approve executes

Slug `go-executes`. Requirement FR-01.79. Complexity floor medium. depends_on: 4. Cross-repo wait: LW 3A, LW 3B.

### Scope

WU brief section 5. The answer route (`server/src/external/assistant-answer/answer-route.ts`, `answer-reasons.ts`, `server/src/contracts/answer.contract.json`) accepts the answer of a `proposes` watcher only when the daemon's request carries an `itemId` whose `watcher_answer` item in leadwright.json was approved by the operator (Inbox or in-session consent, Leadwright `decidedBy`) for this task and turn reference, has not been sent before (the WebUI stores used item ids and refuses a reuse), and whose recorded sha256 equals the sha256 of the text sent; the item may be in state `approved` or `executing` (Leadwright marks it `executing` before posting). The used item id is stored durably (it survives a WebUI restart) as `writing` BEFORE the text is written to the terminal and marked `written` after, so an answer is written at most once; a replay of a `written` id answers `already_sent` with the original result (a success, not an error), a replay of an id still `writing` answers `send_indeterminate` and writes nothing; used ids may be pruned once the item is done. Otherwise `assistant_not_acting` (or a new, documented reason for a reuse or a hash mismatch). All other route checks and brakes are unchanged. Bump the answer contract version and pin it with the contract test (Leadwright unit 5 consumes it). Task create dedupes on an idempotency key (WU 4) so Leadwright can retry an approved `task_proposal` safely. Inbox: a proposal item says what Approve executes ("Create task", "Send answer", "Deliver message", "Approve output"); a `task_proposal` item gets Approve, Decline and Discuss; Approve sends `item approve --if-match <rev>` (Leadwright 3B accepts it, Leadwright 5 makes it mandatory) and a conflict shows the current state; a watcher answer shows its full text, length and hash before Approve; an item decided in the session shows the operator's consent turn text; use Leadwright's structured `notice` flag and keep the old wording match only as a fallback for an older Leadwright. Carried over (now a double-execution risk): the in-flight decision key in `server/src/routes/org-approvals.ts` is released when the CLI promise settles at the deadline, before the child is killed; release it only when the child closed, with a hold cap, and add a timeout-path test.

Files likely touched: server/src/external/assistant-answer/, server/src/contracts/answer.contract.json, server/src/routes/org-approvals.ts, server/src/routes/org-assistant-items.ts, client assistant-items components, tests.

Requirement: FR-01.79. depends_on (this repo): 4.
Cross-repo wait (orchestrator protocol, brief section 10 / WU brief section 7): LW 3A, LW 3B must be merged on the other repo's origin/main before this unit is claimed.

Complexity floor: medium (deliberate: forces the external plan and code reviews on every unit). The brief is the real spec: .shipwright/planning/campaigns/2026-12-03-wake-session-BRIEF.md (shipwright-webui (WU) unit 5; read sections 3, 5 first).

Hard rules: never start the Leadwright daemon, any assistant or the production WebUI server; never install the session_waiting hook; tests use temp folders and never write into the real ~/.shipwright-webui or ~/.claude/leads; a live test only behind this repo's live-test gate and manifest, excluded from CI; heavy test runs through the F0 tool; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Name the Leadwright contract you consume, read from Leadwright's merged origin/main (git fetch; read-only), never from this brief alone.

### Acceptance criteria

- [ ] Given a `proposes` watcher's `watcher_answer` item approved by the operator for task W and turn R, When the daemon posts that answer with the item id, Then the route sends it once; Given no item id, an item not approved by the operator, an approved item for another task or turn reference, a text whose sha256 differs from the item's, or an item id already used, Then it refuses with a documented reason and writes nothing.
- [ ] Given a `task_proposal` item, When the Inbox shows it, Then it has Approve, Decline and Discuss, Approve reads "Create task" and sends `item approve --if-match <rev>`, and a conflict shows the current state instead of executing.
- [ ] Given an Approve whose Leadwright call times out, When the operator clicks Approve again, Then no second `item approve` starts while the first child is still running, and the key is released after the hold cap at the latest.
- [ ] Given a watcher answer longer than the preview, When the Inbox shows it, Then the full text, its length and its hash are shown before Approve.
- [ ] Given a notice item with Leadwright's `notice` flag, When the Inbox shows it, Then it is shown as a notice without matching reason wording; Given an older Leadwright without the flag, Then the old wording match still works.
- [ ] Given the answer contract, When the contract test runs, Then the new version is pinned.
- [ ] Given an approved item already marked `executing` by Leadwright, When the daemon posts its answer, Then it is accepted; Given the same item id posted again, also after a WebUI restart, Then the reply is `already_sent` with the original result and nothing is written to the terminal.
- [ ] Given a crash after the used id is stored and before the terminal write, When the item is posted again, Then the reply is `send_indeterminate` and nothing is written.

## Unit 9: Trust indicator (optional)

Slug `trust-indicator`. Requirement FR-01.80. Complexity floor medium. depends_on: 5. Cross-repo wait: LW 5.

### Scope

OPTIONAL (WU brief section 6). On the assistant page, next to the stage, show "N proposals in a row approved" for an assistant in `proposes`: N counts the assistant's most recent decided items of the proposal kinds (`task_proposal`, `watcher_answer`, `message` from a proposes sender, `output_approval` of its outputs) in leadwright.json; both `decidedBy` forms of Leadwright unit 5 (`operator`, `operator-turn:<turn>`) count as approved; the first declined one stops the count. A hint for the operator's manual switch to `acts`; nothing switches automatically and no button changes. Read only; no new Leadwright command.

Files likely touched: client assistant page, server reader of items, tests.

Requirement: FR-01.80. depends_on (this repo): 5.
Cross-repo wait (orchestrator protocol, brief section 10 / WU brief section 7): LW 5 must be merged on the other repo's origin/main before this unit is claimed.

Complexity floor: medium (deliberate: forces the external plan and code reviews on every unit). The brief is the real spec: .shipwright/planning/campaigns/2026-12-03-wake-session-BRIEF.md (shipwright-webui (WU) unit 9; read section 6 first).

Hard rules: never start the Leadwright daemon, any assistant or the production WebUI server; never install the session_waiting hook; tests use temp folders and never write into the real ~/.shipwright-webui or ~/.claude/leads; a live test only behind this repo's live-test gate and manifest, excluded from CI; heavy test runs through the F0 tool; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Name the Leadwright contract you consume, read from Leadwright's merged origin/main (git fetch; read-only), never from this brief alone.

### Acceptance criteria

- [ ] Given a `proposes` assistant whose last five decided proposal items were approved (Inbox or in-session) and the sixth declined, When the assistant page is shown, Then it reads 5 in a row approved.
- [ ] Given any count, When the page is shown, Then no stage changes and no new action appears.
