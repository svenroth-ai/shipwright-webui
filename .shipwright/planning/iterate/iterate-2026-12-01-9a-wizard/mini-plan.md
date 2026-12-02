# Mini-plan: iterate-2026-12-01-9a-wizard (campaign assistant-sessions, WU 9A)

## Problem
The legacy seven-question lead wizard writes the old org-chart files, which are frozen since WU B2 (Finish answers 409 `moved_to_leadwright_json`). Leadwright now owns assistant creation through its CLI (`state create`, `wake options --new`, `skill check`, `skill check-task create|result`, merged on leadwright origin/main 03c35ea). The operator has no working way to create an assistant from the Command Center, and with no state file at all the whole Org surface reads "not set up", so the very first assistant cannot be created.

## Consumed contract (read from leadwright origin/main, vendored byte-for-byte)
- `server/src/vendor/leadwright/leadwright-cli-contract.json` (contract version 1): `wake options --new`, `skill check <id|folder>`, `skill check-task create <assistant|skill>` (operator), `skill check-task result <taskId>`, `state create <id> --stdin` (operator, stdin `{record}`), `contract`.
- `leadwright-state.schema.json`, `beat-step.schema.json`, new `beat-output.schema.json` re-vendored (WU 9A owns the re-vendor). The state schema now uses `maxItems`, so the server's JSON-schema subset validator learns `maxItems`; the beat-step mirror learns the `output` effect variant.
- Re-vendor at finalization (2026-12-02): leadwright origin/main moved after the first vendor (output approve/reject/confirm, item approve/decline, state trust set/clear; beat-output gained the `approve_output` effect and per-kind caps). `beat-output.schema.json` and `leadwright-cli-contract.json` re-copied byte-for-byte from origin/main; the state and beat-step schemas still matched. Additive only, contract version stays 1, no WebUI code change needed.

## Approach
1. Server: one new router `routes/org-assistant-wizard.ts` under the plain `/api/org/assistants/*` family:
   - `GET create-availability` -> present | cli_ready | absent | broken (`cli_ready` = no state file but the configured CLI answers contract version 1; broken never becomes absent).
   - `GET wake-options`, `GET skill-check?target=` (read CLI calls; projected views, no host paths).
   - `POST skill-check-task`, `GET skill-check-task/:taskId`, `POST /api/org/assistants` (create) - writes through `runLeadwrightOperatorCli` (operator secret on stdin from the server), behind the existing operator-route guard (same-origin + trusted Origin, shared audit sink).
   - Create accepts only an allowlist of record keys, 32 KB cap; refusals return a code only (CLI message only on a 422 validation answer); messages are logged server-side.
   - View projections in `external/org/assistant-wizard-views.ts` (purpose cut to 80 words, max 5 CAP/SCN/NG).
   - Types in `server/src/types/org-assistant-wizard.ts` mirrored in `client/src/lib/assistantWizardApi.ts` with a schema-sync test.
2. Delete the frozen legacy path: verdict + commit routes, proposal merge, preflight transport + types, the legacy wizard router (resolves the B2 doubt finding about raw stderr in `reason`). Keep the domains read route (inlined in `routes/org.ts`).
3. Client: new `components/wizard/AssistantWizard/` (five steps in the existing `.wz` shell: purpose, skill, skill check, wake/output/stage/approver, name/place/roots/budget). Step 3 runs the synchronous check automatically; the intent task is optional and polled; Finish is blocked while the task runs. Approver greyed and not sent in watches. Pending state on every CLI call. Error copy: network failure vs neutral refusal "nothing was written" vs outcome unknown.
4. `/org/new-lead` hosts `AssistantWizardPage` with presence gating (present -> wizard; absent + cli_ready -> wizard for the first assistant; broken -> error). Org page: "New assistant" label, and in the absent state a "Create the first assistant" link when the CLI is ready.
5. Legacy client wizard deleted; `leadSetupWizardApi.ts` reduced to the domains read and renamed `domainsApi.ts`.

## Alternative approach considered
Keep the legacy wizard and only replace its Finish with `state create` - rejected because the seven questions (charter, triggers, projects, authority bands) no longer map to Leadwright's assistant record, and the mockup 9 flow was approved.

## Tests
Server route tests with a faked CLI client (availability states, guard refusal, record passthrough AC1, absent/broken, extra key 400, 422 vs code-only refusals, no stderr leak), view projection, schema sync, maxItems, contract command coverage. Client: state reducer/record/finishCheck, wizard flow in jsdom (AC1-3, error copy), page gating, Org page first-assistant link. E2E 106 rewritten (no Leadwright checkout: check says not configured).

## Known gaps (carried over, not built here)
- `skill check-task create` needs an existing assistant owning the skill, so the intent task is available only for an existing assistant's skill; for a new folder it is offered after creation.
- Leadwright stores neither step 1's "what should it do" nor the ticked NG items.
- No CLI to list or create skills: the wizard takes an existing assistant's skill or an absolute folder.
- Stop waiting for an unreadable intent task: once three reads of the task failed and polling stopped, step 3 offers "Read its state again" and "stop waiting for it" (the task stays on the board). This relaxes AC3 only when the wizard cannot know the task's state at all.
- An intent-task create whose outcome is unknown (network failure after Leadwright may have created it) leaves no task id in the wizard, so Finish does not wait for that task; the board shows it.
- The wizard's answers live in memory: a reload starts over (any intent task stays on the board).
- The skill-check cap of two counts Leadwright CLI processes; after a timeout the skill's own test processes may outlive the CLI on Windows (Leadwright bounds them at 120 s).
