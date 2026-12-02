# Start contract file, WebUI live-test gate, plain-http operator guard, task-store fixes

Run: iterate-2026-12-02-4a3-start-contract-live (campaign assistant-sessions, unit 4A3). Spec: `.shipwright/planning/iterate/campaigns/assistant-sessions/sub-iterates/4A3-start-contract-live.md`.

## Context

Leadwright 4B will generate its start-route client from this repo, the operator decided that a phone on plain-http Tailscale must reach the operator routes, and the 4A1/4A2 reviews left a task-store data-loss bug and a list of small items. The live proofs that need a real `claude` process had no sanctioned home.

## Decisions

1. **Start contract**: `server/src/contracts/start-in-terminal.contract.json` (versioned, plain JSON; route, auth, request, success fields with types and enums, every refusal code with its status, liveness states). `start-in-terminal.contract.test.ts` runs the real POST and GET routes (fakes, no process), validates every field and status against the file, and source-scans the seven files that write a refusal code in both directions. GET is documented and tested as daemon-only: a same-origin browser GET carries no Origin and is refused, so no poller or per-poll audit exists.
2. **Plain-http rule** (operator decision 2026-12-01), in `createOperatorRouteGuard`, so it covers the start route, the liveness GET, the archived restore and the learning fold: a present `Sec-Fetch-Site` must be `same-origin`; an absent one is judged on a trusted `Origin` alone; neither header is refused. `orgWriteGuard` still refuses cross-site and same-site and requires JSON on POST. The client wording for the two refusal reasons changed (no longer "use HTTPS"). A wiring test now proves `createExternalRoutes` hands the guard to the restore route.
3. **Live gate**: one variable `SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1`; `scripts/live-test-manifest.ts` (files, proofs with requirement, `PENDING_LIVE_PROOFS`); gated files are named `*.live.test.ts`, excluded from `server/vitest.config.ts` and collected only by `server/vitest.live.config.ts` (`npm run test:live`); `server/src/live-test-gate.test.ts` checks the manifest both ways, the naming and config split, and that no workflow mentions the variable, `test:live`, or the runner. The one gated live test (`start-route.live.test.ts`) is written but was NOT run in this unit (hard rule: no real assistants against the real home).
4. **Task store** (`sdk-sessions-store.ts`, `sdk-sessions-merge.ts`): a leading UTF-8 BOM is stripped on load and on the merge re-read (a BOM-prefixed file used to read as corrupt and the next save rewrote it without its rows); the merge baseline becomes the rows just read from disk, so a failed write or a refusing compare-and-set leaves no stale baseline; a corrupt file with content is copied to `<file>.corrupt-<ts>` before it is rewritten and nothing is written when that copy fails.
5. **Small items closed**: fork refreshes the row from disk and names the reason in its 409; the start route re-checks for a terminal after its record is saved and releases the record if one appeared; `touchIdle` ignores a torn-down or replaced pty; the `waiting_for_you` menu marker needs a numbered option or the confirm footer (a bare line-leading `❯` is also the idle input box); the inbox notice says "from Leadwright"; a comment credits WU 14A.

## Accepted risks and residuals

- The assistant session runs as the same OS user with Bash, Read and web tools and accepts prompt injection, so it can read `daemon.token` and the operator secret file and call token-gated routes for other assistants' tasks. Accepted (4A1 doubt review); the live check whether Leadwright's generated `--settings` denies Read and Bash on those paths is a pending live proof.
- The plain-http rule is no authentication: `curl` sends any header. It stops drive-by browser pages and naive scripts only (as before for the https case).
- Pending live proofs (manifest): resume, waiting cues, transcript timing (file vs first turn), hard-kill survivor, byte-exact first prompt, kill-tree and digit answer, no trust dialog.
- Not done, carried on: a recorded `interruptedAt` is not cleared on a later liveness read; `did_not_start` for a resume; the reaper policy for `waiting_for_you` (keeps the ordinary 48 h grace); CREDENTIAL_NAME_RE / SSH_AUTH_SOCK, prewarm 400, audit rotation on Windows, `isClaudeProgram` on win32.

## External Plan Review Findings (glm: revise, openai: revise)

| Finding | Disposition |
|---|---|
| Gate carries one live proof; the carried-over probes are missing (glm high) | accepted-and-fixed in part: they cannot run here by order, so `PENDING_LIVE_PROOFS` lists each and a test keeps the list visible |
| Source scan of refusal codes is brittle (glm medium, openai medium) | rejected-with-reason: the behavioural half drives the real routes, the scan only guards the reverse direction (a code added or removed without the contract); centralising codes would touch seven files |
| GET liveness guard policy undecided (glm medium, openai medium) | accepted-and-fixed: documented and tested as daemon-only |
| Copy-aside before rewrite changes semantics, refuse instead (glm medium, openai high) | rejected-with-reason: the existing Guard 2 test requires the full-write recovery of a corrupt file; refusing every write would stop all starts. The copy keeps the bytes; a failed copy refuses |
| Re-check for a terminal after the record is saved is not the spawn-returns-existing race (glm, openai) | rejected-with-reason: the check runs synchronously before `spawn`, no await in between, so `spawn` cannot hand back an existing entry; the test names the race |
| Live files can be collected by the default glob (openai high) | accepted-and-fixed: `*.live.test.ts` naming, excluded in the default config, separate live config, tests over both |
| Numbered-option marker may miss a footer-only prompt (openai medium) | accepted-and-fixed: the footer path is kept (`Enter to confirm` / `Esc to cancel`), covered by the trust-dialog fixture |
| Assert no secret in the pty env in the live test (glm low) | rejected-with-reason: the env is built by `claudeEnv`, which has its own tests; the live test uses a test-only token and never reads the real files |

## Architecture Review (glm: approve, openai: revise)

Both keep Option A (hand-written contract file plus a test over the real route) and the Leadwright-style manifest gate. glm approves; openai (revise, not a reject) suggests one local command outside default vitest discovery and fewer maintenance obligations: taken in part (live files are now outside default discovery); the manifest and the workflow test stay because the unit's acceptance criteria require them. Both reviewers also call the source scan low-severity brittle: kept, see above.
