# Mini-plan: assistant work start (iterate-2026-12-07-assistant-work-start)

## Files

| File | Change |
|---|---|
| `server/src/vendor/leadwright/{leadwright-state.schema.json,leadwright-cli-contract.json}` | re-vendor (existing mechanism); revision constant |
| `server/src/contracts/assistant-work.contract.json` (+test) | new: this server's own published description of the route |
| `server/src/core/leadwright-work-state.ts` | new: one uncached snapshot of assistants, items, startProjects, one request |
| `server/src/core/task-assistant-work.ts` | new: `assistantWork` task field (read/validate) |
| `server/src/external/assistant-work/{body,prompt-check,request-check,project-check,target-check,ledger,session,route}.ts` | new |
| `server/src/external/assistant-start/wiring.ts`, `external-routes-wiring.ts` | mount the route with project manager, data dir, triage and campaign writers |
| `server/src/external/tasks/lifecycle.ts` | `/close` ends the terminal of an `assistantWork` card |
| `server/src/routes/org-assistant-items.ts` | work proposal: full verified text in `messageText` |
| docs: spec FR-01.82, ADR, architecture.md, CLAUDE.md rule 1 one-liner, CHANGELOG drop | |

## Work breakdown (tests first for each)

1. Vendor files and revision; drift test green against the Leadwright checkout.
2. Body parser: exact field set, types, bounds; body cap 64 KiB; `idempotencyKey` must be the form derived from
   assistant + requestId/itemId.
3. Prompt check (never builds or edits): at most 1500 UTF-16 units, no control, format, private-use, unassigned,
   lone-surrogate or line-separator character, no `@` file reference; per kind the fixed template (iterate: fixed
   prefix + text that neither starts with `-` nor holds ` --x`; campaign: exact string for the slug; fix: fixed
   preamble for the triage id + one quoted body without a quote inside).
4. Request check on one state snapshot: request exists with same assistant, kind, project, text, sha256,
   campaign/triageId, title; sha256 recomputed over kind, project, prompt; assistant active; without item: stage
   acts, state pending|executing, no operatorOnly, no item on the request; with item: kind task_proposal, same
   assistant, ref = request id, request.item = item id, state approved|executing, answerSha256 = sha256,
   decidedBy `you` or `operator-turn:*`; with operatorOnly: decidedBy exactly `you`.
5. Project check: listed in startProjects[assistant] byte for byte; local absolute path; `realpath` equals it; a
   directory; not the home folder or above; not holding / inside the leads root, `~/.claude`,
   `CLAUDE_CONFIG_DIR`, the secrets folder, the WebUI data folder; not equal/holding/inside any of the
   assistant's writeRoots; is a registered, non-synthesized project; trusted by Claude Code.
6. Target check: campaign directory inside the campaigns folder, not complete, no live loop attachment, no open
   work card for the same slug; fix: item status `triage`, no open task of the project linked to it, a
   pull-request card (or unknown GitHub card) only with the operator's Inbox approval.
7. Ledger (`<dataDir>/assistant-work-ledger.json`, `proper-lockfile`): one lock held across the whole start
   (all servers sharing the data folder); consumed keys; rolling 24 h count per assistant. Limits: 6 starts per
   assistant per 24 h, 2 running in total, 1 running per project.
8. Session: persist the task row (state `awaiting_external_start`, `launchedAt`, `fixNowForTriageId`,
   idempotency key + body hash, `assistantWork`) BEFORE the spawn; ledger `reserved` before the spawn; spawn
   `claude.exe` with argv `--session-id <uuid> --name <title> --permission-mode auto <prompt>`; env = the server
   env like any embedded terminal minus every `LEADWRIGHT_*` and the leads route secret. A failed spawn removes
   the row, releases the ledger key and reverts a campaign it activated. After the spawn: mark `spawnedAt`,
   promote the triage item (a failure is logged, the card's link still blocks a second pick-up).
9. `/close`, Inbox text, wiring, contract test, docs.

## Test strategy

Vitest only, temp data/leads/project folders, a fake pty manager (no real `claude` is ever started), fake triage
CLI. One composed test through the real `createExternalRoutes` wiring with a real `SdkSessionsStore`, ledger and
state file. One argv round-trip through node-pty's Windows quoting for a fix prompt with quotes and backslashes.

## Alternative approach

Build the launch command string and let a browser type it, as ordinary launches do. Rejected: needs an open
browser, and a shell would parse model-written text.
