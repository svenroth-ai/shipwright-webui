# Mini-plan: a proposing watcher's approved answer is sent once; Approve executes (FR-01.79)

## Goal
The answer route types a proposing watcher's answer only for an item the operator approved, exactly once; the Inbox says what Approve executes and decides against the revision the operator saw; a decision whose Leadwright call timed out cannot start a second child.

## Contract consumed
Leadwright `origin/main` e5ea56f (3B, PR 190; includes 3A 1a68c5d and 4A 2b99db8): both vendored files (`leadwright-cli-contract.json`, `leadwright-state.schema.json`) are byte copies. Item fields `answerLength`, `answerSha256`, `notice`, `decidedBy` (`you` | `operator-turn:<turn>` | assistant id), `consentText`; kind `task_proposal`. The vendored schema does NOT yet list item state `executing` (Leadwright 5 adds it); the types accept it, the state reader reports such an item invalid until the schema is re-vendored (recorded gap).

## Steps (as built, TDD)
1. **Vendor**: both schemas re-vendored; `leadwright-vendor-revision.ts` records e5ea56f as vendored and minimum.
2. **Answer route** (`external/assistant-answer/`): request field `itemId`; stage `proposes` needs one (`item_required`); `acts` keeps working without one, and checks it when given. `answer-item-check.ts` (pure) refuses `item_not_approved` (missing, wrong kind or assistant, notice, state not approved or executing, decider not `you` or `operator-turn:*`), `item_mismatch` (task or turn), `item_text_mismatch` (sha256 or length). Contract version 2; new success field `result` (`sent` | `already_sent`); new error `send_indeterminate` 409.
3. **Once-only store** (`answer-items.ts`): `<dataDir>/assistant-answer-items.jsonl`, append-only; `writing` before the terminal write, `written` after (a menu answer appends `landed`), `released` when the audit line failed. A replay of `written` answers 200 `already_sent` with the stored result before any gate; `writing` answers 409 `send_indeterminate`; the store is read under the route's per-task in-flight set.
4. **Decisions**: `readRev` (safe integer >= 1 else 400 `rev_required`) and `item approve|decline <id> --if-match <rev>`; a conflict keeps its 412 and message, never Leadwright's raw `current`. The in-flight key was already held until the child closed with a 2 minute cap (unit 12); a route-level timeout-path test now pins it.
5. **Token gate**: any create with an `idempotencyKey` needs the daemon token (`idempotency_requires_daemon_token`); keyless creates stay as they were. The key grammar accepts `_` in the kind (`task_proposal:`).
6. **List route and Inbox**: items carry `rev`, `decidedBy`, `consentText` (only when decided in the session; such rows stay listed without buttons); watcher entries carry `notice` (structured flag first, wording fallback), `answerLength`, `answerSha256` and `fullAnswer`, read read-only from Leadwright's kept file `<leadsRoot>/<assistant>/watcher-answers/<item>.json` and shown only when its sha256 and length equal the item's; when a length is recorded and no verified text exists, Approve is held. Buttons read "Create task", "Send answer", "Deliver message", "Approve output"; `task_proposal` gets Approve, Decline and Discuss.

## Rejected alternatives
- Pass the full answer text from the daemon through the item: Leadwright records only length and hash; the kept file is the existing copy.
- Make `acts` also require an item now: would break running watchers before Leadwright 5 sends one (a later unit).

## Risks
Leadwright 5 must add `executing` to its schema and the WebUI must re-vendor; until then an executing item reads as invalid and the route answers 503 `items_invalid`. Leadwright must send `--if-match` and the item id.
