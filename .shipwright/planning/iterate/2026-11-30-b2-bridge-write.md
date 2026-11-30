# Iterate Spec: b2-bridge-write

- **Run-ID:** iterate-2026-11-30-b2-bridge-write
- **Campaign:** assistant-sessions, unit B2 ("Bridge, write side")
- **Brief:** `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` (rev 3; WU B2, sections 1a, 2b, 5b, 5c, 10)
- **Complexity:** medium (spec declaration; Step 3.4 re-check `effective_complexity: medium`). The Step-2 classifier answered `large`; that is a false positive from the spec text naming many risk areas (auth, migrations, billing, shared infra, public API, RLS) that this unit only mentions, and it was overridden by the spec's own `Complexity: medium` floor. Reported to the orchestrator.
- **Intent:** CHANGE

## Goal

Since WU B1 every Organization reader takes its assistants from Leadwright's own
state file, but the legacy lead-setup wizard and the secret-protected file route
still wrote `org-chart.json`, `daemon-config.json` and charters, which nothing
reads any more. This unit freezes every such write, and lays the transport every
later write goes through: one Leadwright CLI client (contract-pinned, exit codes
mapped to HTTP, operator secret on stdin only, no console window) and the guard
for routes that act with the operator's secret. It also carries every follow-up
WU B1's reviews left for this unit.

## Contract (consumed from Leadwright; read-only)

| Contract | Where (Leadwright `origin/main` 69cd0e2) | Shape consumed |
|---|---|---|
| CLI | `schemas/leadwright-cli-contract.json` (vendored to `server/src/vendor/leadwright/leadwright-cli-contract.json`), entry `bin/leadwright.mjs` (LW 4C) | Invocation `node <checkout>/bin/leadwright.mjs <command> [--stdin]`, no shell, `windowsHide`. `--stdin` carries ONE JSON object; the operator secret is its `operatorSecret` field. Exit codes: ok 0, failed 1, usage 2, validation 3, conflict 4, denied 5, notFound 6, invalidState 7, busy 8. Reply `{contractVersion: 1, ok: true, command, ...}` or `{contractVersion: 1, ok: false, command, error: {code, message, current?, problems?, credential?, applied?}}`. Read-only command `contract` lists the commands and `secretsContractVersion`. |
| Operator secret | `schemas/secrets-contract.json` (v2) | Folder: `LEADWRIGHT_DAEMON_CONFIG`, else `<leadsRoot>/daemon-config.json` (leadsRoot = `LEADWRIGHT_LEADS_ROOT`, else `SHIPWRIGHT_LEADS_ROOT`, else `~/.claude/leads`) key `secretsDir` (absolute), else `~/.leadwright-secrets`; an unparseable config denies. File `operator.secret`: 43 base64url characters plus at most one line ending. Never cached. |
| Pre-flight | `scripts/check-setup.ts` + `schemas/preflight-input.schema.json` | Exit 0 iff `ok:true`, else 1. The input schema is re-vendored (drift from LW units 2 and 8: `pollIntervalMs`, a default 30000 -> 60000, `skillCheckRoot`). |
| State | `schemas/leadwright-state.schema.json` | Unchanged from B1. Leadwright treats a missing file as an empty store and creates it on the first `state create`; `learnings_path` is resolved relative to leadsRoot (not pinned to `<id>/learnings.md`). |

Read via `git -C <leadwright> show origin/main:<path>`; nothing in the Leadwright
repository was written. The contract test reads the live contract from
`<SHIPWRIGHT_LEADWRIGHT_CHECKOUT>/schemas/` when that variable is set.

## Acceptance Criteria

Frozen pre-build in `iterate-2026-11-30-b2-bridge-write/` (mode `auto`; the two
changed criteria are listed as "assignments made without you").

1. **(changed FR-01.71.AC08)** Given the operator presses Finish in the lead setup
   wizard, when the server receives it, then it is refused with the notice that
   creating a lead moved to Leadwright's own state file, the wizard shows that notice,
   and nothing is written: no organization chart, no daemon configuration, no charter.
   The check before Finish still takes the existing assistants from Leadwright's state
   file and reports a missing or broken file without sending anything to Leadwright.
2. **(changed FR-01.71.AC03)** Given the browser uses the Command Center's organization
   pages, when they read or write, then the server serves them itself without the shared
   secret the Leadwright tool uses; the lead card no longer offers to edit a charter and
   the server refuses a charter save, because an assistant has a skill instead of a
   charter; every remaining write refuses a lead that is not one of Leadwright's
   assistants; and the secret-protected routes for the Leadwright tool still refuse a
   caller without the secret.
3. **(new, FR-01.70)** Given the Leadwright tool or any other caller tries to save the
   organization chart, the daemon configuration, Leadwright's state file or a lead's
   charter through the secret-protected file route, then it is refused with the notice
   that this moved to Leadwright's state file and nothing is written; saving the shared
   organization documents is unchanged.
4. **(new, FR-01.71)** Given the Command Center asks Leadwright to change something,
   when Leadwright answers that the record changed in the meantime, refuses the caller,
   finds the input invalid or does not know the record, then the Command Center reports
   exactly that (changed in the meantime with the current record, not allowed, invalid,
   not found) and never success; a Leadwright speaking a different contract version is
   refused before anything is changed; the operator's secret reaches Leadwright only
   through its input, never its command line or its environment; and no window opens.
5. **(new, FR-01.71)** Given a request reaches a route that acts with the operator's
   secret, when it lacks the browser's same-origin marker or comes from a page address
   the network setting does not trust, then it is refused before Leadwright is called;
   a request from the operator's phone over the Tailscale address, under the Tailscale
   setting, is accepted; and every such request records which browser sent it.
6. **(new, FR-01.71)** Given Leadwright's state file names a learnings file for an
   assistant, when the operator opens its learnings, then that file is shown, never a
   guessed default location.
7. **(new, FR-01.71)** Given Leadwright is replacing its state file at the moment the
   Org page reads it, when the read meets the short lock of that replacement, then the
   server tries again briefly and the Org page does not report a broken organization.

Unit-spec criteria mapped: wizard/file PUT 409 (AC1, AC3); conflict 412 with current
record, denied 403 (AC4); contractVersion change fails the contract test (AC4);
secret on stdin only, argv and env checked (AC4); guard 403 without Origin / without
`Sec-Fetch-Site: same-origin` / untrusted Origin, CLI not called (AC5); tailscale
accepted (AC5); `windowsHide: true` on every CLI spawn (AC4).

## Spec Impact

- **Classification:** modify
- **ADD:** none (new ACs under FR-01.70 and FR-01.71)
- **MODIFY:** FR-01.71 — AC08 (wizard Finish frozen), AC03 (charter edit removed); four
  ACs added. FR-01.70 — one AC added (file-route freeze).
- **REMOVE:** none

## Design Notes

- **Freeze.** `server/src/external/org/legacy-write-freeze.ts` names the frozen targets
  (`org-chart.json`, `daemon-config.json`, `leadwright.json`, `<x>/charter.md`, matched
  after slash/`./`/case normalisation). `PUT /api/external/org/file` refuses them with
  409 `{error: "moved_to_leadwright_json", message: "moved to leadwright.json"}` before
  the size check and before any lock or write. Both commit routes
  (`/api/external/org/leads/commit`, `/api/org/leads/commit`) answer the same 409
  without reading the body. The legacy write modules (`commit-writes`,
  `commit-validate`, `org-file-lock`) are deleted with their tests. `PUT
  /api/org/leads/:leadId/charter` and the LeadCard charter tile are removed (an
  assistant has a skill, not a charter, since LW 0B). Learnings edits stay until 14C.
- **Remaining direct writers, decided:** countersign-core, reject-core, audit-append and
  beat-register-release write shadow-decision files, `audit.jsonl` and beat registers,
  never `leadwright.json`, and Leadwright's CLI (contract v1) has no command for any of
  them. Scoped out with that reason; they move when Leadwright offers a command.
- **CLI client** `server/src/core/leadwright-cli-client.ts` on a shared runner
  `core/leadwright-process.ts` (spawn `node bin/leadwright.mjs`, `shell: false`,
  `windowsHide: true`, 45 s timeout, 10 MiB output cap). Outcome kinds `ok`,
  `refused{exit}`, `not_configured`, `secret_unavailable`, `contract_mismatch`,
  `transport_failed`. A reply whose exit code disagrees with `ok`, or an unknown exit,
  is never success. HTTP: conflict 412 `{error: "conflict", message, current}`, denied
  403, validation 422 (with problems), notFound 404, invalidState 409, busy 409
  `retryable: true` (the project's lock convention), usage 500, failed 502 (with
  `applied`), not configured / secret unavailable 503, contract mismatch / transport
  502. `runLeadwrightOperatorCli` checks `contract` first, then reads the secret fresh
  and sends it in the stdin object; the child env is the parent's plus
  LEADWRIGHT_LEADS_ROOT (when `leadsRoot` is given) and, on operator calls, minus the
  session identity variables; the secret is never in it.
  The pre-flight transport now runs on the same runner and respects check-setup's exit
  code (0 iff ok).
- **Operator-route guard** `server/src/lib/operator-route-guard.ts`: requires
  `Sec-Fetch-Site: same-origin` and an Origin trusted by the existing
  `resolveTrustedOrigins` policy (no second list); otherwise 403
  `{error: "operator_route_refused", reason}` and the handler never runs. Every call is
  audited with its User-Agent (clipped to 300 chars) to
  `<dataDir>/operator-route-audit.jsonl`. **A same-user local caller can forge both
  headers**: the guard stops a browser on a foreign page, not a local process. It is
  mounted on no production route yet, because no B2 route acts with the operator
  secret; 4A1 and 6 mount it (carried over in their live specs).
- **Presence (decided):** "leadwright.json absent" stays the signal for B2: nothing in
  B2 creates an assistant, and Leadwright itself creates the file on the first
  `state create`. 9A is the first create path; a signal before the first assistant
  (the configured checkout answering `leadwright contract`) is carried over to 9A.
- **Reader (B1 carry-overs):** bounded open retry on EPERM/EBUSY/EACCES (20/50/80 ms);
  `read_failed` detail is the error code only (schema load: `schema_unavailable`);
  racy-git rule (no caching while mtime is within 2 s of the read); only the validated
  slice `{schemaVersion, assistants}` is kept and deep-frozen, which also narrows the
  verdict's proposal digest to that slice.
- **Other carry-overs:** learnings GET resolves the assistant's `learnings_path` (relative
  `.md`, path guard); the roster reads the state once; audit `parent_lead_id` is the
  declared `reports_to`, or `null` plus `parent_lead_unresolved: true`; LeadCard shows the
  parent's name; one `LeadwrightNotSetUp` sentence for Org, Inventory and wizard pages;
  duplicate test name renamed; the stale `commit.ts:90` comment went with the rewrite;
  the wizard's two pre-flight gaps vanish with the frozen commit; `ORG_ROOT` stays in
  `assistants-view.ts` (the only write path that imported it is deleted; the remaining
  importer builds the pre-flight's synthetic org chart from the view).
- **UI pending state:** no B2 UI control calls the CLI (Finish is frozen and shows a
  notice; the verdict step already shows "Checking…"). Carried over to 9A / 4A1 / 6.

- **Review hardening (commit 2):** `error.code` must name the exit's own refusal
  (contract spellings `not-found`, `invalid-state`), else failed; operator calls check
  `secretsContractVersion === 2` (secrets contract vendored and drift-checked), drop
  LEADWRIGHT_TASK_ID / LEADWRIGHT_ASSISTANT / LEADWRIGHT_CONFIG from the child env, and
  scrub the secret from replies; `leadsRoot` becomes the child's LEADWRIGHT_LEADS_ROOT;
  stderr, process reasons and the secret-file message stay in the server log; a child
  that ran without a usable reply gives 502 `outcomeUnknown: true`; output bytes are
  decoded once; the guard answers 503 `operator_route_audit_unavailable` instead of
  acting when its audit line cannot be written. Under `HONO_HOST` /
  `SHIPWRIGHT_NETWORK_PROFILE=open` the trusted-origin policy accepts any Origin, so
  the guard then rests on `Sec-Fetch-Site` alone.

## Out of Scope

- Any new write through the CLI (9A create, 6 approvals, 14C learnings).
- Mounting the guard on a route (4A1, 6).
- Starting the Leadwright daemon, any assistant, or the production WebUI.

## Affected Boundaries

| Producer | Consumer | Format |
|---|---|---|
| Leadwright CLI (`bin/leadwright.mjs`) stdout + exit code | `runLeadwrightCli` -> `leadwrightCliHttp` | JSON reply, `leadwright-cli-contract.json` v1 |
| `runLeadwrightOperatorCli` stdin | Leadwright CLI | one JSON object incl. `operatorSecret` |
| operator's `operator.secret` (+ `daemon-config.json` `secretsDir`) | `readOperatorSecret` | secrets-contract v2 |
| `PUT /api/external/org/file`, `POST .../leads/commit` | Leadwright tool, wizard client (`postLeadCommit`) | 409 `moved_to_leadwright_json` |
| operator-route guard | `<dataDir>/operator-route-audit.jsonl` | JSON lines |

## Confidence Calibration

| Probe | Result |
|---|---|
| 1. Real CLI round trip: `runLeadwrightCli` / `checkLeadwrightCliContract` against a Leadwright checkout at `origin/main` 69cd0e2, `LEADWRIGHT_LEADS_ROOT` a temp folder: `contract`, `state list`, `state get ghost`, an unknown command, an update with an unknown stdin field | no finding: contract ok v1; list ok `{}`; notFound -> 404 `not_found`; usage -> 500 `leadwright_usage`; the temp leads folder stayed empty (no file created by reads). |
| 2. Live `windowsHide`: a console-less (detached) parent spawns a child with `leadwrightSpawnOptions`, PowerShell samples the child's processes, twice per mode | no finding: with `windowsHide: true` the child gets a headless `conhost.exe 0x4` and no window; with `false` the console is handed to the default terminal application. Visible-window count unchanged in the `true` runs. |
| 3. Contract drift: contract + schema drift tests against a scratch copy of Leadwright main schemas | no finding after re-vendoring `preflight-input.schema.json` (24/24). |

Asymptote reached: two consecutive no-finding probes. Not probed: a real `conflict`
or `denied` exit (no write command is issued in B2; both are unit-tested through the
fake child with the contract's reply shape).

## Verification (medium+)

- **Surface:** web (Org page, wizard verdict step) + server routes.
- **Runner:** vitest (server + client full suites); e2e `org-page.spec.ts` charter test
  updated.
- **Evidence path:** `.shipwright/planning/iterate/iterate-2026-11-30-b2-bridge-write/`

## Internal Plan Review (opus-plan-reviewer)

- **Ran:** yes (model opus). **Severity:** high.
- high — the guard needs `Sec-Fetch-Site`, which browsers send only to secure origins, so a phone on plain-http Tailscale is refused (the test injects the header): **disclosed + carried** (the brief requires the header; the HTTPS-or-relax decision is the operator's, carried to 6/4A1 with a real-browser test).
- medium — policy wiring (open/HONO_HOST trust any Origin; `resolveTrustedOrigins(process.env)` lacks the Tailscale lookup): **carried** (mount with the server's own CORS policy instance; log the open mode).
- medium — CLI reply and stderr reached the browser unfiltered: **fixed** (stderr/reasons logged only, secret scrubbed, secret-file message logged only); per-command reply projection **carried** to 4A1+.
- medium — WebUI and CLI could use different leads folders: **fixed** (`leadsRoot` -> child LEADWRIGHT_LEADS_ROOT and the secret lookup).
- medium — child env not cleaned of session identity variables: **fixed** (operator calls drop LEADWRIGHT_TASK_ID / LEADWRIGHT_ASSISTANT / LEADWRIGHT_CONFIG; tested).
- medium — secretsContractVersion unchecked, secrets contract not vendored: **fixed** (check = 2, `command === "contract"`, vendored + drift-checked + pinned).
- medium — no "outcome unknown" on a killed write: **fixed** (`outcomeUnknown` on transport failures after the child ran).
- medium — version pre-check only for operator calls: **carried** to 4A1+ (no other write caller exists).
- medium — `Atomics.wait` retry blocks the event loop up to ~150 ms: **accepted** (bounded, only on a transient EPERM/EBUSY/EACCES at open; an async reader would change every caller).
- low-medium — learnings route could fall back to the guessed path: **fixed** (no fallback; non-default path tested).
- low — UTF-8 split across chunks: **fixed** (bytes decoded once; tested). low — `error` as text and exit/code disagreement: **fixed** (tested). low — nothing forces the guard on operator routes: **carried** (route-table test with the first mount). low — two path matchers for the charter freeze: **accepted** (freeze matched first and stricter; the allowlist only narrows). low — unbounded synchronous audit file: **accepted for now** (one line per operator call; rotation with the first mount if volume warrants). low — stale comments: **fixed**.

## Internal Architecture Review (architecture-internal-reviewer)

- **Ran:** yes (model opus). **Verdict:** revise (option A).
- high — plain-http Tailscale Sec-Fetch-Site: **carried** (as above).
- medium — overlap with `org-write-guard.ts`: **carried** (operator guard in front, keep the 415 content-type rule).
- medium — open/HONO_HOST mode makes the Origin check void: **recorded** (ADR) and carried (startup log).
- medium — runtime behaviour on version mismatch / unknown exit / non-JSON / missing secret: **already met** (502 code-only, 503 on secret, the CLI never runs an operator command without the secret).
- low — audit JSONL with JSON-encoded fields, both outcomes: **met** (clipped, JSON lines, passed and refused).
- low — exceptions to "only Leadwright writes": **recorded** (learnings PUT until 14C; the four direct writers scoped out).

## Architecture Review (external)

- **Verdicts:** glm `approve`, openai `revise`.
- glm low — one shared spawn helper: **already done** (`leadwright-process.ts`). glm low — pin only what is consumed: **accepted** (version, exit codes, reply arm versions, invocation).
- openai medium — add the secret reader and guard with their first caller: **rejected-with-reason**: the brief makes B2 the transport unit and 4A1/6/9A all need the same pieces; three units building them in parallel is the drift this unit prevents.
- openai medium — use an existing WebUI audit mechanism: **rejected-with-reason**: the server has no general request-audit store; the operator-route file is one JSON line per operator call, beside the other data-dir files.

## External Plan Review

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | glm | high | deleting the lock module could break the learnings PUT | rejected-with-reason: on origin/main only the commit path imports `org-file-lock` / `commit-validate`; the learnings write is untouched and its tests pass |
| 2 | glm | medium | carry-overs inflate the diff | rejected-with-reason: the unit spec puts every B1 carry-over in scope |
| 3 | glm | medium | presence decision missing from the plan | accepted-and-fixed: Design Notes "Presence (decided)" + 9A carry-over |
| 4 | glm, openai | medium/high | contract pin vacuous without the checkout | partly accepted: the live check runs when SHIPWRIGHT_LEADWRIGHT_CHECKOUT is set, and at runtime a different version is refused before any write (`contract_mismatch`); CI has no Leadwright checkout |
| 5 | openai | high | guard unmounted | accepted: no B2 operator route; mount + route-level tests carried to 4A1/6; header forgery in the ADR |
| 6 | openai | medium | `.mjs` entry under `shell:false` | already met: `node` + script path as separate argv; live round trip against LW main |
| 7 | openai | medium | failure kinds, extra spawn latency | accepted-and-fixed (outcomeUnknown); contract-check caching carried |
| 8 | glm | low | enumerate the four writers | accepted-and-fixed (Design Notes) |

## Stage-1 Spec Review

- opus, commit d57c5c569: **PASS**. One partial (header-forgery sentence belongs in the ADR: done in the F3 drop) and two advisories (non-default learnings_path test: added; secret-file message in the 503 body: now server log only).

## External-Code-Review-Findings

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | glm, openai | medium | writer decisions / header forgery not in an ADR | accepted-and-fixed: F3 decision drop + ADR spec |
| 2 | openai | medium | contract check skipped without checkout | rejected-with-reason (see plan review #4) |
| 3 | openai | medium | audit sink swallowed write errors | accepted-and-fixed: a passing call gets 503 when its audit line cannot be written |
| 4 | openai | medium | UTF-8 split across chunks | accepted-and-fixed |
| 5 | glm, openai | medium/low | learnings route reads twice, falls back to the default | accepted-and-fixed |
| 6 | openai | medium | unknown error.code under a known exit | accepted-and-fixed |
| 7 | glm | low | pending-state contract, double spawn | carried (9A/4A1/6) |
| 8 | glm | low | case-folding over-freezes `Writer/Charter.md` | accepted as fail-closed (the allowlist would refuse it anyway) |

## Stage-2 Code Review

opus, commit b2eba44a2: **PASS**, one medium and five low findings, all fixed in commit 3.

| Severity | Finding | Disposition |
|---|---|---|
| medium | `readAllLeadOrgInfo` left without a production caller; two comments name it | accepted-and-fixed: deleted, its tests moved to `leadOrgInfoLookup`, comments updated |
| low | logged transport reason not scrubbed of the secret | accepted-and-fixed + test (child echoes stdin to stderr) |
| low | spec said the child env is never extended | accepted-and-fixed (Design Notes) |
| low | non-.md learnings_path reported as path_traversal | accepted-and-fixed: `learnings_path_not_markdown` |
| low | backslash / dot-segment charter freeze forms not pinned | accepted-and-fixed: `legacy-write-freeze.test.ts` |
| low | wizard error said "Try again"; rejected mutation showed nothing | accepted-and-fixed + test |

## Stage-3 Doubt Review

opus, commit 2b2d5b342: **PASS**. The freeze, the child-process handling, the reader
and the guard held under attack (dot/backslash/case/double-slash, 8.3 names, streams,
repeated query params, both commit routes, a sweep of every write route). Fixed in
commit 4 unless stated.

| Severity | Doubt | Disposition |
|---|---|---|
| medium | a generic `failed` was reported as `applied: false` ("not written") | accepted-and-fixed: `applied` only as the CLI said it, else `null` + `outcomeUnknown: true`; tested |
| low | the logged stderr was cut before the secret was scrubbed | accepted-and-fixed: scrubbed before the cut; tested at offset 480 |
| low | non-operator calls kept the session identity variables | accepted-and-fixed: dropped on every spawn |
| low | refused requests make the audit file unbounded; path unclipped | path clipped (fixed); growth carried to 4A1/6 (mount after orgWriteGuard, rotate/cap); the earlier "one line per operator call" disposition was wrong: refusals are audited too |
| low | pre-check and write are two spawns (checkout change in between) | carried to 4A1/6 (cache the check keyed on the bin) |

## 3f-bis Stage-2 Repair

The orchestrator's Stage-2 code review on cd964c4 returned REJECT. Fixed in the repair commit:

| Severity | Finding | Disposition |
|---|---|---|
| medium | a trailing separator (`acme-lead/charter.md/`, `.../charter.md/.`, `acme-lead\charter.md\`) slipped past the freeze, but the resolver still mapped it to the charter, so the write went through | fixed: the matcher drops trailing separators, and the file route also freezes on the RESOLVED target (`kind === "charter"`); tested with the raw matcher switched off |
| high | `Sec-Fetch-Site` is sent only to HTTPS/localhost, so a phone over plain http is refused | rule kept (brief 5c, the guard is not mounted in B2); doc comment states the consequence; test of the real plain-http request (403); the http cases are labelled header-present unit cases; recorded as an open operator decision in the decision drop |
| low | a refusal without `error.code` was trusted as whatever the exit said | fixed: a missing code reads as failed, except for the secrets commands (contract: "error as text"); tested |
| low | audit growth; `sleepSync` in the state reader | already accepted/carried, unchanged |
