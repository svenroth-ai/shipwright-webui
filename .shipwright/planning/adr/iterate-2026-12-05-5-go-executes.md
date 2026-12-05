# iterate-2026-12-05-5-go-executes: a proposing watcher's approved answer is sent once; Approve executes (FR-01.79)

Campaign wake-session, unit 5. Producer contract consumed: Leadwright `origin/main` e5ea56f (unit 3B, PR 190), which contains 3A 1a68c5d (PR 189) and 4A 2b99db8 (PR 188). Both vendored files (`server/src/vendor/leadwright/leadwright-cli-contract.json`, `leadwright-state.schema.json`) are byte copies read with `git show origin/main:schemas/...` from the merged Leadwright main. `types/leadwright-vendor-revision.ts` records e5ea56f as vendored and as the minimum compatible revision (CLI contract version stays 2).

## Answers recorded (decisions and gaps)
- **The brief says "approved by the operator"; Leadwright records `decidedBy`.** The route accepts `you` (Inbox Approve) and `operator-turn:<turn>` (Go in the session); any other value is an assistant id and never sends an answer.
- **Item state `executing` is not in the vendored schema yet** (Leadwright 5 adds it). The server types and the route accept it; until Leadwright re-publishes the schema and the WebUI re-vendors, the state reader reports such an item invalid and the route answers 503 `leadwright_state_unusable` with reason `items_invalid` (a named reason the daemon can tell from a refusal). Leadwright 5 and the WebUI re-vendor must ship together. Flagged for the orchestrator.
- **Where the full answer text comes from.** The item holds only a 600 character preview, `answerLength` and `answerSha256`. The daemon keeps the text at `<leadsRoot>/<assistant>/watcher-answers/<item>.json` (Leadwright `daemon/watcher-send.ts`). The list route reads that copy read-only and shows it only when its sha256 and length equal the item's; when a length is recorded and no verified text exists the Inbox holds Approve. Operator-level choice (reading another repo's private file layout): chosen conservatively, flagged.
- **`itemId` is optional for stage `acts`, required for `proposes`.** Making it mandatory for `acts` now would break running acting watchers before Leadwright 5 sends one; a later unit can tighten it. A stage that is neither answers `assistant_not_acting`. A missing id for `proposes` is the new reason `item_required` (not `assistant_not_acting`, so the daemon can tell "no item" from "wrong stage").
- **Once-only store.** `<dataDir>/assistant-answer-items.jsonl`, append-only: `writing` before the terminal write, `written` after, `released` when the audit line failed. A replay binds to task, assistant, turn AND the answer's sha256 (`item_mismatch`, `item_text_mismatch`) before it is answered `already_sent` (200, stored original result) or `send_indeterminate` (409). A `writing` line without `written` stays indeterminate until a person decides; nothing clears it by itself (fail closed). Used-id pruning exists (`prune`) but nothing calls it yet; the file grows by two short lines per approved answer. Single server process, as everywhere in this repo; the `writing` line is fsynced before the terminal write (doubt review: without it a power loss would free a typed item).
- **`--if-match` is mandatory on the WebUI routes.** `POST /api/org/items/:id/approve|decline` answer 400 `rev_required` without a revision; the Inbox sends the revision it listed. A stale one is Leadwright's 412 conflict (message kept, raw `current` record dropped as before). Discuss does not change an item (it navigates), so it needs no revision.
- **In-flight decision key (carried over).** The key was already released only when the CLI child closed, with a 2 minute cap (unit 12 code); this unit pins it with a route-level timeout-path test (`org-approvals.rev.test.ts`). The process layer kills the child tree at the 45 second deadline; the cap is the backstop for a child that never reports its end.
- **Token gate for keyed creates.** Any create with an `idempotencyKey` now needs the daemon token (403 `idempotency_requires_daemon_token`; a wrong token stays `daemon_token_refused`); keyless creates keep the old open behaviour. The key grammar accepts `_` in the kind so `task_proposal:<assistant>:<item>` is valid. The start-in-terminal contract file lists the new error; its version is not bumped (a refusal reason, no new field).
- **Rows decided in the session stay listed until Leadwright 5.** An item approved with operator-turn is shown read-only ("being carried out"); under the vendored schema `approved` is terminal, so such rows leave the list only with the done/failed transition Leadwright 5 adds. Transitional; coupled to the same re-vendor as `executing`.
- **Untested guards (accepted).** The `activeItems` replay guard, a `markWritten` failure after a successful write and the 30 s write timeout with an item id have no dedicated test; all fail toward `send_indeterminate`.
- **Unit claim.** `loop_claim.py mark-running` needs an `--attempt-id` the orchestrator issues; unit 5 was still `pending` when this runner started, so the unit was not marked running. Flagged.

## Architecture Review
- External (GLM approve, second reviewer approve). Findings: one record per item id with result (already so: the written line carries the stored result, the id and the answer hash).
- Internal: see Internal-Review sections below.

## External-Plan-Review-Findings
| Finding | Disposition |
|---|---|
| Answer route auth not restated (GLM, medium) | rejected-with-reason: the route already verifies the daemon token on every call (`answer-route.ts` token check, 403 `daemon_token_required|refused`) |
| `already_sent` before any gate lets a mismatching replay get the first result (GLM medium, second reviewer high) | accepted-and-fixed: a replay must match task, assistant, turn and the answer hash (`item_mismatch`, `item_text_mismatch`), test added |
| `writing` rows stay indeterminate forever (GLM, medium) | accepted-as-designed: fail closed; a person resolves it in the terminal; recorded above |
| JSONL append atomicity and fsync (GLM, low) | accepted-and-fixed for fsync (every line is fsynced); single server process stays the premise |
| `released` may fail too (GLM, low) | accepted-as-designed: then the line stays `writing`, which is fail-safe indeterminate (already commented in code) |
| `executing` schema gap reachable (both) | accepted-and-recorded: named `items_invalid` 503, re-vendor reminder in the ADR and result, a gap not closable before Leadwright 5 publishes the schema |
| Hold cap can free the key while the child lives (second reviewer, high) | rejected-with-reason: the tree is killed at the deadline well before the cap; the cap is only a backstop, test pins both paths |
| Discuss needs the revision (second reviewer, medium) | rejected-with-reason: Discuss only navigates; it writes nothing |
| Server-side check of the kept text on approve (second reviewer, medium) | rejected-with-reason: the Inbox holds Approve; a direct request is operator-guarded; the answer route itself refuses any text whose hash differs from the approved item's |

## Doubt-Review (opus)
| Finding | Disposition |
|---|---|
| ADR claimed a lost writing line is indeterminate (low) | accepted-and-fixed: lines are fsynced, ADR corrected |
| Short multi-line answers shown flattened from the preview (low) | accepted-and-fixed: the verified full text is shown whenever it differs from the preview |
| Bidi and zero-width characters pass sanitising (low, pre-existing for acts) | deferred: pre-existing in answer-text.ts, not part of this unit; flagged |
| Spent-but-unwritten paths end as send_indeterminate (info) | accepted as recorded |
| decidedBy operator-turn is trusted, not verified (info) | recorded: the WebUI trusts Leadwright's decidedBy; Leadwright alone guarantees operator consent |

## Spec, Code and External-Code-Review-Findings
Spec-reviewer (opus): pass, 8 of 8 criteria, one recorded upstream gap (`executing`). Code-reviewer (opus): pass; the 412-versus-409 header comment was fixed, the `!= null` robustness fix taken, untested guards recorded above. External code review (GLM revise, second reviewer revise):
| Finding | Disposition |
|---|---|
| Vendored schema rejects `executing` (high, second reviewer) | rejected-with-reason: the vendored file is a byte copy of Leadwright e5ea56f and its drift is tested; Leadwright 5 publishes `executing` and the WebUI re-vendors; recorded and flagged |
| Approve stays enabled when `answerLength` is absent; direct request skips the check (high) | partly accepted-and-fixed: Approve is now held when length OR hash is recorded and no verified text exists; a direct operator request stays out of scope (the route re-checks the hash at send time) |
| Menu replay during the landing check answers `already_sent` with `landed:null` (medium) | accepted-and-fixed: `answer_in_progress` is answered first while the item is active |
| Short `writeSync` can tear the line (medium) | accepted-and-fixed: a short write throws before any terminal write |
| No tests in the diff (medium/high) | rejected-with-reason: the reviewers saw only the source diff; tests are in `answer-route.items.test.ts`, `answer-items.test.ts`, `org-approvals.rev.test.ts`, `org-watcher-answer-file.test.ts`, `wake-create.test.ts`, `assistantItemModel.wu5.test.tsx` |
| `LeadwrightItem.rev` missing (GLM high) | rejected-with-reason: the field already exists (`leadwright-state-items.ts`, required number) |
| Pty write throw should release the item (GLM medium) | rejected-with-reason: a synchronous throw may follow a partial write; fail closed is the recorded rule |
| `written` lines need their own sha (GLM low) | accepted-and-fixed |
| Mandatory `rev` breaks older clients (GLM low) | accepted-as-documented: client and server ship together |