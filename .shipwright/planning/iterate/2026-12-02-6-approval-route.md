# Iterate Spec: 6-approval-route

Run-ID: iterate-2026-12-02-6-approval-route · Campaign: assistant-sessions, unit WU 6 ·
Status: implemented · Complexity: medium (Step 3.4 kept medium) · Branch: iterate/campaign-6-approval-route (serial, off origin/main)

Real spec: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` rev 3 (AS-15, AS-19, decision 8) and the
live unit spec `sub-iterates/6-approval-route.md` of the campaign.

## Goal

The operator approves or declines (with a reason) an assistant's output, confirms an output an assistant approved, and
switches trust in an approver on or off, all through the Leadwright CLI with the operator secret on stdin. The Inbox
lists every open item of `leadwright.json` `items`. The Approve/Decline buttons themselves are WU 14D's; this unit ships
the routes, the list and the trust switch.

## Contract (consumed from Leadwright; read-only)

Read from Leadwright `origin/main` 99da696 (#172), never from the brief; the vendored copies
`server/src/vendor/leadwright/leadwright-cli-contract.json` and `leadwright-state.schema.json` were re-vendored
byte-for-byte from it.

| What | Where | Shape used |
|---|---|---|
| `leadwright item approve\|decline <id> [--reason <text>]` | contract `commands`; `daemon/leadwright-cli-approval.ts` | operator secret in stdin `operatorSecret`; reply `{ok, command, id, kind, item, output, result, event?}`; decline needs a reason |
| `leadwright output confirm <id> [--reason <text>]` | same | operator only; reply `{id, output, result, item, event?}` |
| `leadwright state trust set\|clear <assistant> --approver <id>` | same | operator only; reply carries `changed`, `confirmedUnchanged` and a `warning` sentence when fewer than 10 approvals were confirmed unchanged |
| argument grammar | `daemon/leadwright-cli-args.ts` `parseArgs` | accepts `--reason <text>` and `--reason=<text>`; a separate value starting with `--` is refused, the `=` form is not, so the route uses the `=` form |
| exit codes | contract `exitCodes` | ok 0, failed 1, usage 2, validation 3, conflict 4, denied 5, notFound 6, invalidState 7, busy 8, mapped by `leadwrightCliHttp` |
| `items` / `outputs` | vendored state schema `Item`, `Output` | read through B1's validated reader; `card_proposal` kind and `maxItems` added to the reader and validator |

## Acceptance Criteria

Frozen pre-build (`iterate-2026-12-02-6-approval-route/ac-record.jsonl`, owner FR-01.71):

1. [x] Approving an output that waits for approval asks Leadwright once with the secret on stdin and the output reads approved; a refusal shows Leadwright's reason and changes nothing.
2. [x] The Inbox lists every open item with the assistant's name and a link, counts it as open, still shows a legacy lead question, and never lists a fold reminder twice.
3. [x] The Trust its approvals switch shows that Leadwright is working, then reads on; with fewer than 10 unchanged confirmations Leadwright's warning shows and trust still turns on.
4. [x] A request with no trusted Origin and no same-origin marker is refused with 403, Leadwright is not asked and the audit names the calling program; a phone on the Tailscale network over plain http or https succeeds.

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.71 — approvals, the items list and the trust switch (criteria V to Y)

## Design Notes

- Routes `server/src/routes/org-approvals.ts`, mounted on the 4A1 start router in `wireOperatorRoutes` behind
  `every(hostAllowlist, orgWriteGuard, operatorGuard)`, ONE shared audit sink and the start router's own guard instance.
  `orgWriteGuard`'s 415 content-type rule stays in front; a startup warning says what the open profile reduces the guard to.
- Plain-http Tailscale rule (operator decision 2026-12-01): a present Sec-Fetch-Site must be same-origin; when it is
  absent a present, trusted Origin is enough; neither present is refused. Guard, start-route and fold tests were rewritten
  to this rule, none weakened.
- Replies are projected to explicit views (`types/org-items.ts`, client mirror `lib/itemsApi.ts`, schema-sync test);
  a success the route cannot read is 502 `leadwright_reply_invalid` with `outcomeUnknown: true`.
- `GET /api/org/assistant-items` reads open items except `learning_fold` (WU 10's fold reminder shows those), oldest first;
  absent state is 404 `leadwright_absent`, a damaged items slice 502.
- Client: `AssistantTrust.tsx` (in the "Approved by" row; pending text, `aria-busy`, warning without a block),
  `pages/inbox/AssistantItems.tsx` (banner per item, link to the assistant, no action buttons).

## Out of Scope

- Approve / Decline / Discuss buttons and a richer display of message and card_proposal items (WU 14D).
- A real phone-browser check of the plain-http path (carried to 4A3's live gate).

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `runLeadwrightOperatorCli` (stdin) | Leadwright CLI | one JSON object `{operatorSecret}` |
| Leadwright CLI `item`, `output confirm`, `state trust` stdout | `routes/org-approvals.ts` pick functions | JSON reply, contract v1 |
| Leadwright `leadwright.json` `items` | `core/leadwright-state-items.ts`, `assistantItems` | JSON, vendored schema |
| `routes/org-approvals.ts` | `client/src/lib/itemsApi.ts` | JSON views (schema-sync test) |
| browser request headers | `lib/operator-route-guard.ts` | Origin, Sec-Fetch-Site, User-Agent |

## Self-Review

Seven items pass (record in `reviews.json`, payload `self-review-payload.json`).

## Confidence Calibration

- **Boundaries touched:** the five pairs above.
- **Empirical probes run** (real Leadwright CLI at origin/main 99da696, temp leads folder and secrets folder, `org-approvals.leadwright.test.ts`, gated by `SHIPWRIGHT_LEADWRIGHT_CHECKOUT`):
  1. approve through the route: state file reads approved, output approved. No finding.
  2. decline with a reason that starts with `--`: taken as a value, item declined, output rejected. No finding (this settled the internal plan reviewer's claim that the `=` form is refused: that was read from an older Leadwright worktree).
  3. a second decision on a closed item: 4xx, nothing changed. No finding.
  4. trust set then clear for a writer approved by its superior: `warning` string present, then trusted false. One fixture finding (the state needs `reports_to` equal to the approver), fixed; no product finding.
  Two consecutive probes without a product finding: asymptote reached.
- **Edge cases not probed:** a CLI killed mid-write (outcome unknown: the client re-reads); plain-http from a real phone (4A3).
- **Test Completeness Ledger:** in the F5 `iterate_latest.test_completeness` block (`iterates/iterate-2026-12-02-6-approval-route.test-results.json`).

## Verification

Browser Verify and the end-to-end gate: see `evidence/` of the run directory and the F5 `surface_verification` block.

## External-Plan-Review-Findings

Plan review (glm revise, openai revise); architecture review glm approve, openai revise (no reject).

| # | Finding | Disposition |
|---|---|---|
| 1 | Name the consumed contract and command shapes (both) | accepted-and-fixed: Contract table above |
| 2 | Validate ids and approver before they become argv (glm) | already done: strict key regexp, approver checked against the chart, tested |
| 3 | `itemsInvalid` must not read as an empty Inbox (glm) | already done: 502 and an error banner, tested |
| 4 | Restrict the missing-Sec-Fetch-Site exception to the Tailscale profile and exact origin (openai plan and arch, glm arch: use `tailscale serve`) | rejected-with-reason: the operator decided the rule on 2026-12-01; under the open profile the reduction is stated and logged at startup; tightening to the exact configured origin is carried to 4A3 |
| 5 | `orgWriteGuard` before the operator guard can give an unaudited 415 (openai) | rejected-with-reason: the carried-over decision keeps the 415 rule in front; a JSON request without browser markers is audited 403 (tested) |
| 6 | Contract pre-check before a write (openai) | already done: `runLeadwrightOperatorCli` pre-checks before every write |
| 7 | Keep the control pending during an ambiguous outcome (openai) | accepted-and-fixed: the switch re-reads the page on settle; an unreadable success reply is `outcomeUnknown` |
| 8 | Approve control missing in this unit (openai) | rejected-with-reason: the buttons are WU 14D's by the campaign plan; criterion 1 is proved at the route |
| 9 | Audit growth under foreign no-cors requests (glm, arch-internal) | rejected-with-reason: the sink rotates at 5 MB (4A1) |

## Internal Review Cascade

- Plan-internal (opus-plan-reviewer): revise. High finding that `--reason=<text>` is refused by Leadwright: rejected-with-reason, read at origin/main `daemon/leadwright-cli-args.ts` (`=` form split) and proved by the real-CLI test. Others: guard edge cases `Origin: null` accepted-and-fixed (tests added); loopback foreign port rejected-with-reason (the policy trusts any loopback port for the Vite dev server); `AssistantTrust` comment fixed; contract-check caching deferred (the check is read-only and per click).
- Architecture-internal (opus): revise; take option A. Relaxed rule under the open profile: see finding 4; the guard change has its own ADR sentence and its own tests.

## External-Code-Review-Findings

Code review (glm revise, openai revise); the diff sent excluded the tests, which produced the "no tests" finding.

| # | Finding | Disposition |
|---|---|---|
| 1 | No tests in the diff (glm) | rejected-with-reason: tests exist, the review input left them out |
| 2 | `--reason=` unverified (glm) | rejected-with-reason: proved by the real-CLI test |
| 3 | No contract pre-check (both) | rejected-with-reason: done inside `runLeadwrightOperatorCli` |
| 4 | Unreadable success reply lacks `outcomeUnknown` (openai) | accepted-and-fixed in f20e0b3 |
| 5 | NaN sort on `at` (glm) | rejected-with-reason: the items slice is validated against the schema's timestamp pattern |
| 6 | Guard accepts missing Sec-Fetch-Site (openai high) | rejected-with-reason: operator decision, see finding 4 above |
| 7 | Audit cap (glm) | rejected-with-reason: bounded, see finding 9 above |

Stage 1 spec-reviewer (opus): PASS at 0bd65c9. Stage 2 code-reviewer (opus): revise at f20e0b3, approve at 42ad6e3 after the fixes below.
Stage 3 doubt-reviewer (opus), two rounds, both advisory FAIL: round 1 (any `*.ts.net` Origin passes on the absent-header path; guard order leaves a headerless curl with no content type an unaudited 415; archived assistants count in the Inbox; trust copy; CLI failure text may name a path). Fixed or rebutted: the approval routes now run the operator guard first (audited 403, tested); trust copy now says "While it acts, ..."; archived items rebutted (an open item is Leadwright's own record); the CLI failure text is a B2 limitation, recorded. A Host-header match for the Origin was tried and REVERTED after round 2 showed it refuses the documented phone path through the Vite dev proxy (it rewrites Host); the operator-decided rule stands and the tightening is carried to 4A3. The `doubt` row is `not_run delegated-to-orchestrator` because no reviewer has seen the final head.

Stage 2 code-reviewer detail: `assistant-items` was missing from the reader-only GET list (accepted-and-fixed), a second guard instance (fixed), the confirm header comment (fixed); duplicated `hostAllowlist` helper and the `itemsInvalid` path detail are carried over.
