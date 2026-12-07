# Iterate Spec: assistants start work sessions (server)

- **Run ID:** iterate-2026-12-07-assistant-work-start
- **Type:** feature
- **Complexity:** medium (risk flags: touches_auth, touches_public_api, touches_io_boundary)
- **Status:** draft

## Goal

A Leadwright assistant's work request (acting assistant, or operator-approved proposal) starts a real project
session, server-side, without a browser. The route is the security boundary: the text of the first prompt was
written by a model and becomes the first turn of a session with the operator's rights.

## Acceptance Criteria

- [ ] AC1 `POST /api/external/assistant-work` with the daemon token and a body matching the stored request starts
  `claude.exe` (argv, no shell) in the project folder with the stored prompt as one argv element, pins
  `--permission-mode auto`, adds no tool list, settings file or plugin restriction, and creates a project task
  card; answer `200 {started:true, taskId}`.
- [ ] AC2 Every failed check answers a named error, spawns nothing and leaves no card.
- [ ] AC3 The same idempotency key returns the existing card (`reused:true`), also after a restart or a deleted
  card (then `idempotency_conflict`); never a second process.
- [ ] AC4 `fix`: triage item promoted (`EXT:<taskId>`) only after the process started. `campaign`: draft set
  active before the start.
- [ ] AC5 `/close` of such a card ends its terminal.
- [ ] AC6 `GET /api/org/assistant-items` gives a work proposal's whole text (the folder it can start in, header and command) in the field the
  Inbox already renders uncut.

**Pre-build AC record:** `.shipwright/planning/iterate/iterate-2026-12-07-assistant-work-start/ac-record.jsonl`.

## Spec Impact

- **Classification:** add
- **ADD:** FR-01.82 Assistants start work sessions in listed projects
- **MODIFY / REMOVE:** none

## Out of Scope

- Any client change (a UI campaign runs in this repository).
- Leadwright's daemon calling the route (next iterate over there), its off switch and its waiting/stalled report.
- Pull-request author lookup: every pull-request card stays operator-approved only (fail closed).
- Cost metering of started sessions.

## Design Notes

Server only. CLAUDE.md architecture rule 1 / guard 17 get a second narrow exception (this route), recorded in the
ADR. A started session is an ORDINARY task: no claim, no lead task kind, no assistant session record, so the pty
create gate and the ordinary launch/resume treat it like any other card. A new task field `assistantWork` records
who asked and which process runs it.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Leadwright `leadwright.json` (assistants, items, startProjects, runtime.requests) | new work-state reader | JSON, validated against the vendored schema |
| Leadwright daemon (HTTP body) | the route | JSON |
| route | `sdk-sessions.json` task row (`assistantWork`) | JSON |
| route | <dataDir>/assistant-work-ledger.json (new) | JSON, one versioned document replaced atomically |

## Confidence Calibration

- **Boundaries probed:** `leadwright.json` (written to disk, read and validated against the re-vendored schema); the
  task list file (real store, save and reload of `assistantWork`); the ledger file; campaign and triage files on
  disk; the Windows command line (node-pty's own builder, parsed back); the composed wiring with the real close route.
- **Not probed:** a real `claude` process (no test may start one), so it is unproven that an unattended
  `--permission-mode auto` session runs a Shipwright command to the end without waiting at a prompt; the real
  `triage_cli.py` promotion (faked); a real Leadwright daemon (it does not call the route yet).
- **Asymptote:** the last review round found aliasing and cross-assistant cases; more rounds are likely to find
  further narrow cases. What bounds the damage is the operator-set start list, the approval, and the limits.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** prompt, project and request checks are thorough; the shell race between card and spawn and the
  daemon-only auth had to be defined before the build.
- **Findings:** shell can take over the task id before the spawn (high, fix: create gate refuses a shell while a
  start is in flight; the route refuses an existing pty and checks the spawned program) · daemon-only auth not
  defined (high, fix: own check, no browser fallback) · env strips less than the assistant helper (medium, partly
  fix: every LEADWRIGHT_* and every credential-shaped SHIPWRIGHT_* variable removed; declined for the operator's
  own variables, because the operator decided the session behaves like one he starts) · title unchecked (medium,
  fix) · "running" undefined (medium, fix: from the task rows and live processes, `endedAt` on exit) · crash
  recovery (medium, fix: `reused` only for a spawned start) · lock stale handling (medium, fix) · leads folder
  writable by an assistant (medium, fix: refused) · junction swap (low, fix: re-check before spawn) · Inbox text
  must equal what runs (low, fix) · campaign re-check and body cap (low, fix) · acting free text runs unseen (low,
  disclosed).
- **Known limitations:** an acting assistant's iterate text starts a session nobody read first (operator's
  decision); a process that exits at once still answers `started`.
- **Status:** 11 fixed, 1 disclosed

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** take option A; add a command shape check, no shell fallback, a stated ledger/spawn order.
- **Findings:** command shape (high, fix: the fixed template per kind) · who writes the approval (medium, fix plus
  ADR) · flag injection and .cmd shim (medium, fix: the prompt starts with a fixed slash command, only claude.exe)
  · crash order (medium, fix) · ledger retention and the guard exception (low, fix in ADR and guard text) · error
  names (low, fix: only the contract's names).
- **Known limitations:** prompt injection into an acting assistant is limited, not prevented.
- **Status:** 6 fixed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-assistant-work-start/architecture_brief.md`
- **Verdicts:** glm=revise · openai=revise
- **Smallest thing that would do (per reviewers):** the same browserless start, on the existing checked launcher,
  with a restricted or project-scoped profile for unattended sessions.
- **Findings:** restricted profile instead of the operator's setup (high, rejected: the operator decided a started
  session behaves like his own, and the published contract requires it; permission mode is pinned to auto so it
  can never be a bypass) · reuse the existing launcher (accepted: same executable resolver, argv guard, folder
  trust and pty exception) · ledger duplicates the card (medium, rejected: the card can be deleted, the ledger
  keeps a key from starting twice and counts the daily limit) · silent stalled sessions (medium, disclosed: the
  report is Leadwright's next iterate).
- **Reconciliation:** the plan had rejected typing a command from a browser; both reviewers agree some server-side
  start is needed.

## External Plan Review
- **Verdicts:** glm=revise · openai=revise. Findings on lifecycle (running, crash recovery, close, launch race,
  campaign rollback, triage promotion retry, title, quoting tests) are accepted. Declined: an environment
  allowlist (parity with the operator's own terminal; server credentials are removed) and a real `claude` launch
  test (no test may start a real session; argv round trip instead).

## Verification (medium+)

- **Surface:** api
- **Runner command:** `npx vitest run` over the assistant-work suites in `server/`
- **Evidence path:** `.shipwright/runs/iterate-2026-12-07-assistant-work-start/`

## Code and Doubt Review Outcome
- **Fixed:** one session per request (not only per key); approval, project and card read again before the spawn; the
  Inbox states the folder itself and reads the state file once; title must match; unknown campaign state and campaign
  name aliases refused; lost lock and unkillable process never lead to a second start; Done cards keep their slot
  until the process is gone; a taken-up triage card is not taken again; no assistant may write the project or its
  `.claude` folder.
- **Rejected:** "the home folder check is reversed" (it is not; a test now shows it) · a new retryable error code
  (Leadwright's contract; resending is always safe) · a stricter option filter (matches Leadwright's rule).
- **Disclosed in the ADR:** Leadwright's proposal header, session approval, pull requests named in free text, slot
  held after a restart with a reused process id, no scheduled promotion retry.