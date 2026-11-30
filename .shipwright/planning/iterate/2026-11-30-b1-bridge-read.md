# Iterate Spec: b1-bridge-read

- **Run-ID:** iterate-2026-11-30-b1-bridge-read
- **Campaign:** assistant-sessions, unit B1 ("Bridge, read side")
- **Brief:** `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` (rev 3; WU B1, sections 1a, 5a, 5b)
- **Complexity:** medium (classifier + spec declaration)
- **Intent:** CHANGE

## Goal

Every Organization reader in the server takes its assistants from Leadwright's own
state file, `<leadsRoot>/leadwright.json`, instead of `org-chart.json`. Leadwright
stopped reading and writing `org-chart.json` in its unit 0A2, so the Org pages were
reading a file nothing maintains any more. The file is read through one cached
reader (re-parsed only when it changes) and validated against Leadwright's
published schema, vendored here and drift-checked.

The operator's carried-over instruction (2026-11-30) is part of this unit: every
Leadwright feature in the Command Center activates only when Leadwright is present,
and the presence source moves from `org-chart.json` to `leadwright.json`.

## Contract (consumed from Leadwright; read-only)

| Contract | Where (Leadwright `origin/main` 1eb60d0) | Shape consumed |
|---|---|---|
| Assistant state | `schemas/leadwright-state.schema.json` (unit 0A2, e3a5917) | `<leadsRoot>/leadwright.json`: `{schemaVersion: 1, assistants: {<id>: Assistant}}`. An Assistant is either non-archived (`status` `active`/`inactive`) or archived (`status: "archived"` + `statusBeforeArchive`). Fields read: `name`, `skill`, `reports_to`, `stage`, `wake` (`{schedule}` or `{event}`), `output.name`, `status`. Ids match `^(?!you$)[a-z0-9][a-z0-9-]*$`. |
| Wizard preflight input | `schemas/preflight-input.schema.json` | Re-vendored. Top-level `required` is now only `daemonConfig`; `orgChart` and `charters` are "Ignored since unit 0A2"; a new `assistants` property describes a proposed leadwright.json. `daemonConfig.required` is `webuiBaseUrl`; legacy keys such as `orgChartPath` are still accepted. |
| Wizard preflight result | `schemas/preflight-result.schema.json` | Re-vendored (description-only change). |
| Org chart | `schemas/org-chart.schema.json` | **No longer vendored**: nothing in the server read it except the drift test. |

The vendored copies were taken via `git -C <leadwright> show origin/main:<path>`;
nothing in the Leadwright repository is written. The drift test itself compares
against `<SHIPWRIGHT_LEADWRIGHT_CHECKOUT>/schemas/` (a working tree), so point it at a
checkout of `origin/main` (this run used a scratch directory filled by `git show`). `charter_path` / `charters` are optional and
ignored on the Leadwright side since LW 0B (b37ef09), which is why the role line and
the authority panel no longer read a charter (below).

## Acceptance Criteria

Frozen pre-build in `iterate-2026-11-30-b1-bridge-read/ac-record.jsonl` (mode `auto`,
both changed criteria listed as "assignments made without you").

1. **(new, FR-01.71)** Given Leadwright's state file lists two assistants and no older
   organization chart file exists, when the Org page loads, then both assistants show,
   each with its stage and whether it is active.
2. **(new, FR-01.71)** Given Leadwright's state file has not changed since the server
   last read it, when the Org page asks again, then the server answers without parsing
   the file again; once the file changes, the next answer holds the new assistants.
3. **(unit)** A vendored schema that differs from Leadwright's published one makes the
   drift test fail.
4. **(unit)** No server module outside tests reads `org-chart.json` or
   `daemon-config.json` for per-assistant data (a test scans `server/src`).
5. **(changed FR-01.71.AC02)** Given Leadwright's own state file is missing, no
   Leadwright feature shows: sidebar and command-palette Org entries, board lead/claim
   filters, New Issue Leadwright fields, and a direct visit to `/org`, `/org/new-lead`
   or `/org/inventory` shows only the "not set up" state (no New lead / Last night
   link, no wizard). A present-but-broken file (empty, unreadable, invalid, newer
   schema version) or any other failure keeps the entries and names the failure:
   `broken` is never `absent`.
6. **(changed FR-01.71.AC07)** The last-night page's authority panel says an assistant
   has a skill instead of a charter, so there are no authority bands to show.

## Spec Impact

- **Classification:** modify
- **ADD:** none (two new ACs under FR-01.71)
- **MODIFY:** FR-01.71 — AC02 (presence source and the direct-route gate), AC07
  (authority panel retired); two ACs added.
- **REMOVE:** none

## Out of Scope

- Any write to Leadwright files. The legacy lead-setup wizard's READS moved to
  `leadwright.json` in this unit (Stage-1 repair, below); only its WRITE path,
  `external/org/commit-writes.ts` (charter.md, then `daemon-config.json`, then
  `org-chart.json`, under one lock), is left. WU B2 freezes that path and WU 14C
  replaces it with a Leadwright CLI call. The AC4 scan (lexical: literal filenames,
  the `orgChartPath` setting, imports of the removed legacy reader modules) allows
  exactly that one module to name either file, and nothing else.
  **User-visible consequence until B2 lands (disclosed):** with Leadwright present the
  New lead link and the wizard are reachable, and a finished wizard writes
  `org-chart.json`, which neither Leadwright nor the Org page reads any more: the new
  lead never appears. B1 should not reach a release without B2.
- Showing archived assistants (excluded from the chart and the roster).
- A new authority surface: WU 14B replaces the retired panel.
- Starting the Leadwright daemon, any assistant, or the production WebUI.

## Design Notes

- **One reader** `server/src/core/leadwright-state-reader.ts`: on POSIX it opens with
  `O_NOFOLLOW`, then `fstat`s the same descriptor (no lstat-then-open race). Windows
  has no `O_NOFOLLOW`: there an `lstat` before the open refuses a symlink, leaving a
  narrow check-then-open window (the same check the pre-B1 reader made; `leadsRoot` is
  operator-controlled config). The cache key is `mtimeMs:ctimeMs:size:ino` per target
  path (ino is advisory; Leadwright writes by tmp+rename, which also moves mtime/ctime),
  failures cached too, a vanished file drops its entry. The open adds `O_NONBLOCK` so
  a FIFO cannot stall the event loop, and the cached state is deep-frozen because
  every caller shares it. Missing file = `absent` (the
  presence signal). Zero-length = `empty` (a lost write, never "no assistants").
  `schemaVersion` above 1 is refused by name. Validation runs a small JSON-schema subset
  validator (`core/json-schema-subset.ts`) against the vendored schema, which refuses
  to load if the schema uses a keyword, or a keyword form (array `type`, tuple `items`,
  a non-local `$ref`, ...), it does not implement.
- **Only the consumed slice is validated** (`schemaVersion` + `assistants`): the rest of
  the file (outputs, messages, items, watchedBy, runtime, future top-level keys) is not
  this repo's contract, so an additive Leadwright change there cannot blank the Org
  pages. Inside an assistant record the schema stays closed: a new assistant field
  needs a re-vendor (the drift test names it) before the WebUI accepts the file.
- **"Absent" means "no Leadwright state yet".** Leadwright itself treats a missing file
  as an empty store, so an installed Leadwright with no assistant written yet also
  reads as not set up. Accepted for B1 (the only create path today is the legacy
  wizard); WU B2/14C must re-key presence on a marker that exists before the first
  assistant, or the create-first-assistant path becomes unreachable.
- **Projection** `external/org/assistants-view.ts`: `OrgChartLeadView` becomes
  `{domain, name, reports_to, manages, skill, stage, status, output}` (`domain` = id,
  `manages` derived from `reports_to`, `po` = `you`). The roster entry gains `skill`,
  `stage`, `status`; the role line is "Skill <skill>; hands on: <output>."
- **Cadence** comes from `wake.schedule`; an event-woken assistant reads
  `not_scheduled` (shown as "woken by an event, not a schedule").
- **Errors:** 404 `leadwright_absent`, 403 `symlink_forbidden`, 502
  `leadwright_state_invalid` (incl. empty), 502
  `leadwright_state_unsupported_version`, 500 `leadwright_state_read_failed`.
- **Client:** `useOrgChartPresence` keys on 404 `leadwright_absent`
  (`LeadwrightAbsentError`); the pre-B1 `org_chart_missing` is now `broken`. OrgPage
  renders the Last night / New lead links only when `present`; the wizard route host
  shows the wizard only when `present`, the "not set up" state when `absent`, its error
  when `broken`.
- **Code vs brief:** the brief expected the authority panel to keep reading charters;
  Leadwright ignores charters since 0B, so the panel is retired with a stated reason
  (code wins; recorded here).

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Leadwright `lib` state writer (atomic tmp+rename) | `server/src/core/leadwright-state-reader.ts:readLeadwrightState` | JSON, `leadwright-state.schema.json` v1 |
| `server/src/routes/org.ts` (`GET /api/org/org-chart`, `/leads`, `/inventory`) | `client/src/lib/orgApi.fetchers.ts`, `useOrgChartPresence` | JSON (`OrgChartView`, `LeadsRosterResponse`), mirrored types drift-checked by `org-schema-sync.test.ts` |
| Leadwright `schemas/*.json` | `server/src/vendor/leadwright/*.json` | vendored JSON, drift-checked |

## Confidence Calibration

Boundary: Leadwright's state writer (tmp + rename) -> `leadwright.json` ->
`readLeadwrightState` -> `toOrgChartView` -> client mirror. Probes ran a real
producer (tmp + rename into a temp `leadsRoot`) and the real reader, outside vitest.

| Probe | Result |
|---|---|
| 1. Round trip (2 assistants), CRLF, non-ASCII + emoji name, empty, whitespace-only, schemaVersion 2, no `assistants`, unknown top-level + `runtime`, archived parent, reserved id `you`, truncated JSON with body text, missing file, UTF-8 BOM | no bug. A BOM reads as `invalid`: briefly "fixed" by stripping it, then reverted, because the project already decided this for the same file (`beat-register-confidence-probes` Round 4: machine-written by Leadwright's `JSON.stringify`, a BOM means something else wrote it). Now pinned in the reader's own test too. Truncated JSON reports only the position. |
| 2. Cache under 200 rapid same-size tmp+rename replacements; invalid replaced by valid at the same size | no finding (0 stale reads; the failure is not sticky) |

Asymptote reached: two consecutive no-finding probes.

Not probed (accepted): a FIFO or device at the path on POSIX (Windows host; the open
uses `O_NONBLOCK`, and the `isFile` refusal is unit-tested with a directory at the
path); a symlink on POSIX with real `O_NOFOLLOW` (unit-tested through the
ELOOP path; creating symlinks needs elevation on this host).

## Verification (medium+)

- **Surface:** web
- **Runner command:** isolated Playwright stack, the Org/presence specs
  (`node e2e/isolated-stack.mjs --project=chromium <specs>`)
- **Evidence path:** `.shipwright/planning/iterate/iterate-2026-11-30-b1-bridge-read/`

## Internal Plan Review (opus-plan-reviewer)

- **Ran:** yes (model opus)
- **Severity:** high
- **Summary:** reader careful, client gating matches AC5; two high risks (wizard
  reachable but writing a dead file; whole-file strict validation).
- **Findings:**
  - high / completeness — wizard reachable while writing org-chart.json: **disclosed**
    (Out of Scope; B2 freezes it; B1 must not release without B2). Declining the
    in-B1 hide keeps AC6 as the operator worded it ("no wizard when absent").
  - high / architecture — whole-file strict validation: **fixed** (consumed slice only).
  - medium — keyword forms not checked: **fixed** (`key(form)` refusal + tests).
  - medium — AC4 scan only literal: **fixed** (`orgChartPath` assertion; scan stated as lexical).
  - medium — archived parent orphans its child: **fixed** (child reports to the operator in the view).
  - low — audit parent `null` for unresolved state: **disclosed** (pre-B1 behaviour was the same for a missing chart).
  - low — `/api/org/leads` reads the state twice: **disclosed** (the second read is a cache hit; a rename between them shows one `lead_not_found` once).
  - low — raw JSON-parse message in `detail`: **fixed** (position only).
  - low — drift test vs `git show` wording; api-contract baseline stale: **fixed** (both).
- **Status:** 6 fixed, 3 disclosed, 0 declined (the wizard hide is disclosed, not declined).

## Internal Architecture Review (architecture-internal-reviewer)

- **Ran:** yes (model opus)
- **Verdict:** approve (option A)
- **Findings:** medium — "absent" vs Leadwright's "missing file = empty store": **disclosed**
  (Design Notes; follow-up for B2/14C). medium — whole-document validation: **fixed**
  (slice). low — keep the subset validator with conformance tests: **accepted** (oneOf
  exactly-one, exclusiveMinimum, lookahead pattern tests exist). low — POSIX-only
  wording: **fixed**. low — ino advisory: **fixed** (documented).

## Architecture Review (external)

- **Verdicts:** glm `approve`, openai `revise`.
- **Revise (both reviewers' finding):** use a maintained JSON-schema library instead of
  the in-repo subset. **rejected-with-reason:** the server carries no JSON-schema
  dependency and its convention is hand-rolled mirrors; the subset refuses any keyword
  or keyword form it does not implement, so a schema change can only fail closed (named
  in the error), never weaken validation silently; each implemented keyword has unit
  tests. Reconsider if the consumed slice ever needs a keyword the subset lacks.
- GLM low — "broken must never read as absent" as a standing rule: **already enforced**
  by the single `stateFailureResponse` mapping and its tests.

## External Plan Review

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | glm | high | broken vs absent underspecified | accepted-and-fixed: discriminated reader result, 404 only for a missing file, 403/500/502 otherwise, tests at reader, route and hook level |
| 2 | openai | high | broken vs absent collapsed | accepted-and-fixed (same as 1) |
| 3 | openai | high | wizard still on org-chart.json | partly superseded: the wizard's reads moved to `leadwright.json` in the Stage-1 repair; its writes stay scoped to B2/14C by the brief and are disclosed as a user-visible consequence |
| 4 | glm | medium | migration file list incomplete | rejected-with-reason: the AC4 scan enumerates every module lexically; remaining mentions are comments |
| 5 | glm, openai | medium | subset validator vs ajv | rejected-with-reason (see Architecture Review) |
| 6 | openai | medium | change during read / failed replacement | accepted-and-fixed: fd snapshot, failures cached by key so a failed replacement is never masked by the old valid result (test "a changed file is re-read") |
| 7 | openai | medium | lstat fallback race | accepted-and-fixed: documented trust boundary (operator-controlled `leadsRoot`) |
| 8 | glm | medium | contract must be merged origin/main | accepted: 1eb60d0 is `origin/main` |
| 9 | glm | low | mtime granularity | accepted: key includes ctime, size and inode |

## Stage-1 Spec Review

- Round 1 (opus, commit 34835bf): **REJECT** on AC1 — the server returned stage and
  status, but the Org page rendered neither. Fixed: each lead card's header shows
  "Stage: <stage> · active|inactive" (`lead-stage-status`), covered by a LeadCard unit
  test and an e2e test with two assistants in `leadwright.json`.

## Stage-2 Code Review

Round 1 (opus, commit 1349dbf): PASS, two medium and six low findings.

| Severity | Finding | Disposition |
|---|---|---|
| medium | the spec claimed the `isFile` branch was tested; it was not | accepted-and-fixed: test with a directory at the path |
| medium | the shared-docs tile still said `org-chart.json` | accepted-and-fixed: tile is `leadwright.json` / "Assistants" |
| low | lookups returned an archived parent the chart never draws | accepted-and-fixed: one `chartParent` rule for chart, roster, audit and staleness |
| low | literal invisible BOM in a regex | accepted-and-fixed: the strip was reverted (see Confidence Calibration); the test uses the `﻿` escape |
| low | numeric/string keyword forms not checked | accepted-and-fixed: `minLength`/`maxLength`/`minimum`/`maximum`/`exclusiveMinimum` must be numbers, `pattern` a string, `required` strings |
| low | card header hard-codes "reports to you" | accepted-and-fixed: shows the real parent |
| low | stale `org-chart.json` comments | accepted-and-fixed (one historical measurement note in `useOrgChart.ts` kept) |
| low | "not set up" copy duplicated in two pages | deferred: one sentence in two places; WU B2 reworks the wizard page and can extract it then |

The charter edit tile in the card's Docs block stays until WU 14B replaces the authority surface.

## Stage-3 Doubt Review

Opus, commit aa034da: seven advisory doubts (one medium), none blocking.

| Severity | Doubt | Disposition |
|---|---|---|
| medium | the state type described fields outside the validated slice | accepted-and-fixed: those fields are `unknown`; widening the slice means widening the type |
| low | rounded NTFS ids / coarse times could collide in the cache key | accepted-and-fixed: `fstat` with `bigint` (ns times, full ino) |
| low | a transient `read_failed` was cached by file identity | accepted-and-fixed: `read_failed` is never cached |
| low | `closeSync` could throw past "never throws" | accepted-and-fixed |
| low | multi-segment `$ref` / nested `$defs` fail per request, not at load | rejected-with-reason: still fail-closed (a named 500), the drift test pins the vendored schema, and Leadwright's generator emits neither shape |
| low | Windows rename lock can surface as one 500 | accepted as a known limit: the page shows "broken", never "absent", and the next focus refetch recovers; a retry belongs with WU B2's write path |
| low | the AC4 scan is lexical and can be bypassed | rejected-with-reason: it is a tripwire against honest regressions, stated as lexical in Out of Scope |

## External-Code-Review-Findings

Verdicts: openai `revise`, glm `approve`. The review saw a code-only diff (vendored
schemas and e2e fixtures excluded for size).

| # | Reviewer | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | openai | high | vendored state schema not in the diff | rejected-with-reason: excluded from the reviewed diff only; `server/src/vendor/leadwright/leadwright-state.schema.json` is committed and the drift test lists it |
| 2 | openai | high | wizard keeps legacy reads | superseded by the Stage-1 repair: the reads moved to `leadwright.json` (the first disposition, "scoped to B2/14C", was wrong: brief line 81 puts the read side in B1) |
| 3 | openai | medium | only the consumed slice is validated | rejected-with-reason: deliberate (internal architecture + plan review); the rest of the file is not this repo's contract and is never returned to a caller by type |
| 4 | openai | medium | a FIFO at the path blocks `open()` | accepted-and-fixed: `O_NONBLOCK` on the open, `fstat` still refuses a non-regular file |
| 5 | glm | medium | lookup collapses reader failures into `leadwright_invalid` | rejected-with-reason: the lookup reasons feed staleness labels only ("state unreadable"); the named reason reaches the operator on the Org page's own error, which uses the full mapping |
| 6 | glm | medium | no CI content pin for the state schema | accepted-and-fixed: a reader test pins schemaVersion, the id pattern, both assistant arms and the read fields |
| 7 | glm | low | cached state is mutable and shared | accepted-and-fixed: the validated state is deep-frozen, with a test |
| 8 | glm | low | walker recurses into `const`/`enum` data | rejected-with-reason: not so — the walker only descends into schema-map keywords, `oneOf`, `items` and `additionalProperties` |
| 9 | glm | low | guard dropped `lstatSync` | rejected-with-reason: `requireChartLead` only calls `orgChartCore(deps)`, which goes through the reader's own defaults |

## Stage-1 Repair (3f-bis REJECT on AC4)

The orchestrator's Stage-1 spec review rejected the first head on AC4: the
verdict and commit routes still built the pre-flight proposal from
`org-chart.json` (`readOrgChartFull`), `daemon-config.json` and every other
lead's charter, and the AC4 scan allowlisted those modules instead of failing.
The scope cut ("wizard reads go to B2/14C") was not operator-approved: brief
line 81 puts the read side (`commit`, `daemon-config-read`, `org-chart-full-read`,
`leadwright-proposal-merge`) in B1 and only the writes (`commit-writes.ts`) in
B2/14C.

What changed:

- `leadwright-proposal-merge.ts` builds the proposal from the
  `readLeadwrightState` document: `assistants` is the leadwright.json state (the
  re-vendored pre-flight input reads it from there; omitted, it would read the
  same file itself). `orgChart` and `charters` carry only the new lead's answers
  (ignored by the pre-flight since LW 0A2, kept so the digest covers them);
  `daemonConfig` is the server's own `leadsRoot` + `webuiBaseUrl` plus this
  lead's additions, with no `orgChartPath`.
- `verdict.ts` / `commit.ts` read leadwright.json through the one reader and map a
  failure through `stateFailureResponse` (404 `leadwright_absent`, 502
  `leadwright_state_invalid`, ...). A change to leadwright.json between preview
  and commit is a 409 `verdict_stale`.
- The locked write sequence moved from `commit.ts` into `commit-writes.ts`
  (`writeLegacyLead`), so the write path is the only module naming either file.
  The pre-lock collision fast path on `org-chart.json` was a legacy read and is
  gone; the fresh in-lock check still refuses a differing lead before any write
  (test kept).
- Removed: `org-chart-full-read.ts`, `daemon-config-read.ts` (and its
  `GET /api/external/org/daemon-config` route, which had no client or Leadwright
  caller) and `existing-charters-read.ts`, with their tests.
- The AC4 scan allows exactly `commit-writes.ts` to name either file, no module
  to name `orgChartPath`, and no module to import a legacy reader.

Gaps recorded (the code wins over the brief):

- The pre-flight no longer sees the on-disk `daemon-config.json` (its global keys
  such as `pluginDirs` or `secretsDir`); it checks the assistants and this
  lead's additions only. Leadwright's own daemon still validates that file at
  start.
- The new lead goes to `org-chart.json`, which Leadwright no longer reads, so the
  pre-flight cannot judge the new lead itself (unchanged from the first head;
  disclosed above, fixed by B2/14C).

## Semgrep finding detect-non-literal-regexp (2026-11-30)

Semgrep OSS flagged `server/src/core/json-schema-subset.ts:135` (`new RegExp(pattern, "u")`) as
`javascript.lang.security.audit.detect-non-literal-regexp` (code-scanning alert 462, review thread on PR #649).
Checked by hand: it is a false positive. The only caller of the subset validator is
`server/src/core/leadwright-state-reader.ts`, which builds it from the vendored
`server/src/vendor/leadwright/leadwright-state.schema.json`; that file is pinned against Leadwright's schema by
`server/src/types/leadwright-schema-drift.test.ts`. Every `pattern` therefore comes from a static, reviewed file in
this repository, never from request input or from the state file being validated. The patterns are anchored and
free of nested unbounded quantifiers, so they are not ReDoS-prone. Resolution: the alert is dismissed in GitHub code
scanning as `false positive` with this reasoning, and the review thread is answered and resolved, the same way
earlier non-literal-regexp alerts were handled (alerts 65, 66, 72). Operator-authorized 2026-11-30.
