# Trust indicator: N proposals in a row approved (FR-01.80)

Campaign wake-session, unit 9 (optional). Producer contract consumed: Leadwright `origin/main` 4e1c4b3 (unit 5, PR 194), read from `lib/leadwright-state-schema.ts`, `lib/item-dispatch.ts` and `daemon/item-executor.ts`, not from the brief alone. Both vendored files (`leadwright-state.schema.json`, `leadwright-cli-contract.json`) are byte copies of that commit (git blob ids equal: c5074fb7 and 4a596c5a).

## Decision
For an assistant in stage `proposes` the assistant page shows "N proposals in a row approved" in its Stage row. `approvedInARow` (server/src/external/org/trust-run.ts) is computed in the page-view projection from the items slice the page already reads; the client shows it with `AssistantApprovedRun`. Read only: no new Leadwright command, no button, no stage change.

## Gaps between the brief and the code (the code wins)
- **The operator's own decision is `decidedBy: "you"`, not `operator`.** Leadwright's `OPERATOR_APPROVER` is `you`; a Go in the session is `operator-turn:<turn>`. A literal `operator` counts for nothing and stops nothing (tested).
- **Items have no decision time.** "Most recent" is by `at` (when the item was opened), newest first, ties by item id descending. An old item declined late sorts behind newer approvals and does not stop the count. Proposed Leadwright follow-up: record a decision time on decided items.
- **Approved means approved, executing, done or failed.** The daemon moves an approved item on to `executing`, then `done` or `failed`; all keep `decidedBy`. A failed execution is not a decline.
- **Skipped (neither counts nor stops):** open and gone items, a `watcher_answer` notice, items decided by an assistant approver, other kinds (`assistant_approval`, `card_proposal`, `brake`, `interrupted`, `learning_fold`), other assistants' items.
- **Round-brake `message` items** are not told apart from proposals (known gap); items carry no stage at decision time, so approvals from before a demotion to `proposes` count.
- **A count of 0 shows nothing**, as does another stage or an unreadable items slice (`approvedInARow: null`).

## Vendored files re-taken
The schema vendored from e5ea56f rejected item states `executing`, `done` and `failed`; a state file holding one read as `itemsInvalid` (unit 5 recorded this gap and said Leadwright 5 closes it). Without the re-vendor the count cannot be read from a live state file, so this unit re-took both files from 4e1c4b3 and records 4e1c4b3 as the vendored revision. The recorded minimum compatible revision stays e5ea56f (the WebUI reads old and new files). Consumers of item state (`answer-item-check.ts`, `org-assistant-items.ts`, `org-learnings.ts`) use positive checks, so `done` and `failed` items are ignored there; the Inbox "being carried out" rows now also leave the list once an item is `done` or `failed`.

## External-Plan-Review-Findings (GLM revise, Opus approve; route: GLM via OpenRouter, Opus text-only through the Claude CLI)
| Finding | Disposition |
|---|---|
| Per-kind ownership predicate (medium, both) | accepted-and-fixed: Leadwright sets `assistant` to the sender of a `message` item and to the creator of an `output_approval`, so one field fits every kind; written into the mini-plan |
| Items slice truncated? (medium, GLM) | rejected-with-reason: the reader returns the whole `items` record, no paging |
| Wide blast radius of re-vendoring (medium, both) | accepted-and-fixed: consumers grepped (see above), full F0 run, blobs compared |
| `failed` counted as approved (low) | accepted: pinned by a test |
| Late decline sorts behind newer items (low) | accepted-and-recorded: known gap, follow-up above |
| Singular wording (low) | accepted-and-fixed: "1 proposal in a row approved" |

## Architecture Review (brief: should this be built at all)
Both external reviewers (GLM, Opus) and the internal architecture reviewer: approve option A (derive the count in the page-view projection). Open remarks: refresh of the vendored schema is a hidden prerequisite (accepted, tested through the route test with done/failed items); treat unknown item states as "not a proposal" rather than a read failure (rejected-with-reason: the schema validates the whole file, a Leadwright-side change this unit does not own).

## Internal reviews
Plan reviewer (Opus): two medium findings, ordering and re-vendor consumers; both recorded above. Spec reviewer (Opus): pass. Code reviewer (Opus): pass, one low readability note (taken). External code review: GLM approve, Opus approve; the Opus remark that the vendored files were "not in the diff" is because the diff sent for review excluded them on purpose (blob ids compared by hand instead).

## Doubt review (Opus, three spawns allowed, one used)
| Doubt | Disposition |
|---|---|
| Vendored files equal 4e1c4b3? (medium) | accepted-and-fixed: git blob ids compared by hand (c5074fb7 and 4a596c5a on both sides); the drift test must be run against a checkout at 4e1c4b3, not the operator's older main checkout |
| New live inputs done and failed for the answer route and Inbox, untested (medium) | accepted-and-fixed: refusal test for done and failed in answer-items.test.ts, Inbox test that a finished in-session item leaves the list, `answer-item-check.ts` header now names 4e1c4b3 |
| `failed` may be an approval that never took effect (low) | rejected-with-reason: the indicator measures the operator's decision, not the outcome; written into the trust-run.ts header |

## Judgement calls for the operator
- `card_proposal` items are not counted (the unit lists four kinds).
- Ordering by opened time (above) can overstate trust right after a late decline.
