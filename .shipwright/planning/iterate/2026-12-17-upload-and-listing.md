# Iterate Spec: upload-and-listing

- **Run ID:** iterate-2026-12-17-upload-and-listing
- **Type:** bug (two safety defects, campaign unit W7 of "Bugfixing minor Fixes")
- **Complexity:** medium (campaign floor)
- **Status:** draft

## Goal
Make two promises true: an actions file written for a newer format than this app understands is refused (nothing stored), and gitignored files such as `.env` are not listed by default when the app is reached remotely, with an explicit way to show them.

## Premises verified in code (before any change)
1. Upload: `server/src/external/actions/upload.ts` called `checkContractVersion` (fail-soft, console warn only) and stored the file. VERIFIED: a newer version was stored. FR-01.27 already promised "unsupported schemaVersion -> 400, file not modified", so the code broke an existing promise.
2. Listing: `server/src/external/tree/routes.ts` returned every entry (ignored ones flagged) to every caller; the client default is "show ignored" (`useHideIgnored` default false). VERIFIED: ignored entries were listed by default, locally and remotely. The audit is right.
3. "Remote as the server classifies it today": VERIFIED that the server classified NOTHING per request. There is no socket-peer or forwarded-header check anywhere in `server/src`; only the browser Origin policy (`resolveTrustedOrigins`) and the bind host exist. So this unit adds the one classifier (`core/request-locality.ts`).
4. Direct read routes: `GET /file` and `GET /files/exist` check only path-guard + MIME allowlist, never `.gitignore`. They serve a path the caller already names.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Design sound; gaps: Vite dev proxy adds no forwarded header, only the root .gitignore is read, malformed schemaVersion still stored.
- **Findings:** security/medium Vite proxy false-local - fixed (xfwd:true; classifier now evaluates hops, loopback hop stays local); security/medium nested .gitignore not read - fixed in part (remote default withholds .env/.env.* except templates), nested .gitignore disclosed; security/low subPrefix from raw query - fixed (derived from guard.absolute, also fixes ./x 500); security/low header list - fixed (widened); architecture/low tailscale profile own browser classed remote - fixed (own interface addresses local); architecture/low FolderTree stale response race - fixed (generation ref + test); completeness/medium malformed schemaVersion stored - fixed (invalid_schema_version); completeness/low name-oracle and other readdir surfaces - fixed in docs (spec note); completeness/low old localStorage false = explicit show - disclosed in spec + ADR; performance/low ignoredOmitted only when withheld - fixed. Real `tailscale serve` probe not possible here - disclosed.
- **Known limitations:** core.excludesFile not read and a deeper negation cannot re-include (nested .gitignore and .git/info/exclude ARE read, fixed after review); loopback proxy with no header looks local; includeIgnored is not an access control; /files/exist is a name oracle.
- **Status:** 9 fixed, 3 disclosed, 0 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Option A is the smallest that keeps the promise at response level; one must-fix: loopback proxy without forwarded headers (Vite dev proxy) classed local.
- **Findings:** security/medium false-local via Vite proxy - fixed (xfwd + hop evaluation); security/low module could be reused as an access gate - fixed (header comment: not an authorisation gate); complexity/low owner of the classifier - fixed (architecture note names it); completeness/low stored-show on remote origin - fixed (first load sends the option, test); smallest-option/low hostname-based client default considered - recorded in ADR.
- **Known limitations:** none beyond the plan review's.
- **Status:** 5 fixed, 0 disclosed, 0 declined

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-17-upload-and-listing/architecture_brief.md`
- **Verdicts:** architecture call: glm=approve · openai=approve; plan call (separate): glm=revise · openai=revise (provider codex)
- **Smallest thing that would do (per reviewers):** as proposed (server-side withholding by default)
- **Reconciliation:** option A kept; both reviewers approve the architecture; the plan-call findings below were integrated or answered.
- **Findings (external plan review):** openai/high nested .gitignore - accepted and fixed (core/nested-ignore.ts + test); glm/medium includeIgnored open to any caller - declined to gate it to local callers (the unit requires an explicit way to show them; AC and spec already say default, not access control); glm/medium name oracle via /file and /files/exist - disclosed (spec note, unchanged, out of scope); glm+openai/medium loopback proxy without header and tailscale serve - disclosed, real `tailscale serve` probe not possible here; openai/medium plan vs internal review disagree on malformed schemaVersion - fixed (mini-plan aligned, invalid_schema_version); glm/low .env.local inside an ignored directory - test added; glm/low stored false vs absent - hook distinguishes, tests added; glm/low message hint - message names both versions; glm/low new client with old server - lockstep (the server serves the client), disclosed.

## Acceptance Criteria
- [ ] Given an actions file whose integer `schemaVersion` exceeds `ACTIONS_SCHEMA_VERSION`, when uploaded, then 400 `unsupported_schema_version` (declared, supportedMax, message), nothing written (existing file untouched, no data folder created), and the Settings/Wizard UI shows the message.
- [ ] Given a request that is not a direct loopback connection (non-loopback peer, unknown peer, or a proxy header), when it GETs `/tree` without `includeIgnored=1`, then gitignored entries (and the children of a gitignored folder) are not listed and `ignoredOmitted: true` is returned.
- [ ] Given the same remote request with `includeIgnored=1`, then ignored entries are listed flagged `ignored`; a local caller's listing is unchanged.
- [ ] Given a remote-served app and a user who never chose, when the folder tree loads, then "Show ignored entries" is off; switching it on reloads with the explicit option and lists them.
- [ ] Each behaviour change has a test that fails on the old behaviour.

**Pre-build AC record (Step 2a):** see `ac-record.jsonl` (computed from the diff).

## Spec Impact
- **Classification:** modify
- **MODIFY:** FR-01.27 (newer schemaVersion refused; criterion was already there, now precise), FR-01.19 folded into FR-01.02 (remote default, explicit option, discovery-only statement; real Given/When/Then)
- **ADD / REMOVE:** none

## Out of Scope
- Gating `GET /file` / `GET /files/exist` / `PUT /file` on `.gitignore` (the requirement governs discovery; reported, not changed).
- Authentication (none exists): `includeIgnored=1` is a default, not an access control; anyone who can reach the app can pass it.
- Read-side loaders of an already stored newer-version file stay fail-soft.
- InboxPage, inbox/*, AssistantPage, org-observation-evidence, leadwright-cli-client (draft PR #769).

## Design Notes
No layout change: the footer toggle keeps its markup; only its checked state and the fetch option change.

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `tree/routes.ts` (adds `ignoredOmitted`, reads `includeIgnored`) | `FolderTree.tsx` via `fetchProjectTree` | JSON + query |
| `upload.ts` (new error `unsupported_schema_version`) | `actionsUpload.ts formatUploadError` | JSON error |
| `useHideIgnored` localStorage `webui.tree.hideIgnored.<id>` | same hook | JSON boolean; `false` now means "explicit show" |

## Confidence Calibration
- **Boundaries touched:** the three above.
- **Empirical probes run:** real-server probe of `/tree` over loopback and via a forwarded header at F0.5 (see Verification); old-code run of the new server tests: 5 of 8 fail on the old route, upload tests 2 of 3 fail on the old route.
- **Test Completeness Ledger:** filled at F5.
- **Confidence-pattern check:** filled at F5.

## Verification (medium+)
- **Surface:** api (real server, curl-level probes) plus web E2E of the tree toggle
- **Runner command:** isolated stack per F0.5
- **Evidence path:** `.shipwright/runs/iterate-2026-12-17-upload-and-listing/`
