# Campaign units: assistant-sessions (shipwright-webui)

Tracked, reviewable copy of the generated campaign definition (rev 2). The live campaign directory (`.shipwright/planning/iterate/campaigns/assistant-sessions/`) is gitignored by the canonical artifact-ignore block and lives in the campaign worktree `.worktrees/campaign-assistant-sessions`; this file is rendered from the same unit list as the live `sub-iterates/*.md` and must be regenerated (or edited in step with the live dir) if a unit changes before it starts, e.g. after the spike. Brief: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md`. Cross-repo waits are enforced by the protocol in brief section 10 (machine-readable table in 10a).

## Intent

Assistant sessions (rev 2): an assistant (today a "lead") is one skill plus settings (stage watches/proposes/acts, one wake, a declared output with an approver, roots, budget, status). All Leadwright data lives in one Leadwright-owned file (leadwright.json: assistants, outputs, messages, items, watchedBy, runtime) written only through a Leadwright CLI; operator-only actions need an operator secret held by the WebUI server. Assistant tasks run as normal sessions in a WebUI terminal, and the operator decides with one Approve/Decline/Discuss pattern. One campaign run over two campaigns with the same slug, one in leadwright and one in shipwright-webui; cross-repo waits follow the protocol in brief section 10, which overrides campaign-mode step 3a/step 4. No data migration. Not in this campaign: unit 13 (triage --by) and unit 15 (live run with real assistants). Code only: no skill is created or adapted and no assistant is set up. Brief: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md.

## Sub-Iterates

| ID | Slug | Title | Floor | Depends On | Cross-repo wait |
|---|---|---|---|---|---|
| 1 | board-whose-session | Board: whose session, purple pill | small |  | - |
| S | spike-server-pty | Spike: server PTY, WebSocket attach, menu keys, guard (incl. Task subagent, settings.local), env, CLI cold start | small |  | - |
| B1 | bridge-read | Bridge, read side: every org reader reads leadwright.json (vendored schema, mtime cache) | medium |  | LW 0A2 |
| B2 | bridge-write | Bridge, write side: freeze legacy org writes; CLI transport with exit codes and contract pin | medium | B1 | LW 0A2, LW D3 |
| 4A1 | start-route | Start route: auth, task-launch-spec derivation, refusals, PTY spawn with env and tool list | medium | S, B2 | LW 4C, LW T |
| 4A2 | launch-once-liveness | Launch once across browser attach; liveness, interrupted, reaper grace | medium | 4A1 | - |
| 4A3 | start-contract-live | Start contract file; WebUI live-test gate and manifest; gated live start | small | 4A2 | - |
| 11 | answer-route | Route POST /api/external/tasks/:id/answer (watcher only), lastInputAt, brakes | medium | 4A2, B1 | LW D2, LW T |
| 14A | org-page | Org page incl. inactive and archived; restore confirmation | medium | B2 | - |
| 14B | assistant-page | Assistant page (read), control hint, More dialog, skill link | medium | B1 | LW 0B, LW 8 |
| 6 | approval-route | Approval route through the CLI with the operator secret; inbox items aggregator; trust switch | medium | 14B, B2 | LW 6 |
| 14D | assistant-item-actions | AssistantItemActions (Approve/Decline/Discuss) in inbox and page | medium | 6 | - |
| 9A | wizard | New wizard (mockup 9) through the CLI | medium | B2 | LW 9 |
| 9B | edit-dialogs | Edit dialogs on the assistant page, If-Match / 412; control Fix | medium | 9A, 14B | - |
| 10 | fold-learnings | Fold learnings: button and inbox reminder | small | 14B, B2 | LW 10 |
| 14C | learning-lines | Edit learning lines through the CLI; retire the generic file PUT | medium | 10, 9B | - |
| 12 | watcher-items | Watcher items in the inbox with AS-19 actions; watch control | medium | 14D, 11 | LW 12 |
| 7 | messages-ui | Messages on the assistant pages and as inbox items | small | 14D | LW 7 |


## Sub-Iterate: 1 — Board: whose session, purple pill

Complexity: small

### Scope

AS-3: a board card shows whose session it is (the operator, or the assistant that created or claims the task, from the task's existing lead tag / creator / claimedBy fields) and everything an assistant produced carries the purple pill, in the real app look. The word in the UI is "assistant". Read-only; no new data.

Files likely touched: client/src/components/board/*, client/src/styles/*, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/03-board.html

depends_on (this repo): none.

Cross-repo wait: none.

Complexity floor: small. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 1; read sections 0, 4 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a task created or claimed by an assistant, its board card shows the assistant's name with the purple pill.
- [ ] Given an operator task, no pill shows.
- [ ] The pill meets WCAG AA contrast in light and dark and has an accessible name.

## Sub-Iterate: S — Spike: server PTY, WebSocket attach, menu keys, guard (incl. Task subagent, settings.local), env, CLI cold start

Complexity: small

### Scope

Answer brief section 8 with real runs before LW 4C and WU 4A1 are built (live claude CLI runs are allowed; no daemon, no hook install): (1) start the shipped interactive command template (config/default-actions.json) in a server-side PTY via ptyManager without a browser, then attach with a WebSocket client (not a browser) and confirm one process and no second --resume; (2) AskUserQuestion menu in that PTY: which bytes select option n, what free text + Enter does; TUI behaviour under --permission-mode dontAsk; (3) a skill-first prompt line in an interactive session: is it expanded as the skill?; (4) a PreToolUse guard passed with --settings without --restricted and with the 11-tool list of brief 3b: does it fire on Write, and on Write/Edit inside a Task subagent; can the session switch it off by writing `.claude/settings.local.json` (disableAllHooks) in its working folder; (5) is LEADWRIGHT_NO_SESSION_HOOK set on the PTY spawn seen by the claude process, and can a variable be set for the claude process only, not the shell (cmd and POSIX); (6) measure the Leadwright CLI cold start on Windows (node + tsx from the checkout) and whether a server-side node spawn opens a shell window. Deliver `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` with exact commands, raw observations and a verdict per question, plus any probe script under scripts/ (not shipped). For every disproved assumption, name the later unit (LW 4C, 4B, 5, 12; WU 4A1, 4A2, 11) and the smallest change; the orchestrator writes it into the live campaign dir and the tracked UNITS copies of both repos before those units start.

Files likely touched: scripts/spike-*.ts (probe), .shipwright/planning/campaigns/assistant-sessions/spike-findings.md, an ADR entry.

depends_on (this repo): none.

Cross-repo wait: none.

Complexity floor: small. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU S; read sections 3, 3b, 8 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Each of the six questions (with its sub-questions) has a verdict confirmed / disproved / partial backed by a recorded raw observation.
- [ ] The findings name every later unit whose plan changes because of a verdict, with the change.
- [ ] No production code path changes (a diff check limits changes to scripts/spike-*, the findings document and the ADR).

## Sub-Iterate: B1 — Bridge, read side: every org reader reads leadwright.json (vendored schema, mtime cache)

Complexity: medium

### Scope

Brief 1a, 5b. WU reads Leadwright's org data directly in ~16 server modules: server/src/external/org/{_helpers,beat-register-health,charter-authority-read,commit,daemon-config-read,domains,file-read,lead-question-threads,leadwright-proposal-merge,org-chart-full-read,org-chart-lookup,org-chart,routes}.ts and server/src/routes/{org,org-inventory-composite,org-leads-composite}.ts (grep again for org-chart.json, daemon-config.json, orgChartPath, charter). Add one server reader for `<leadsRoot>/leadwright.json`, validated by a vendored copy of LW's schemas/leadwright-state.schema.json, with an mtime cache (re-read only when mtime/size change; fail closed with a named error on a schema mismatch). Move every reader to it (assistants, stage, status, roots, skill instead of charter; charter-authority-read becomes a skill read or is retired with a recorded reason). Re-vendor server/src/vendor/leadwright/ (add leadwright-state, re-vendor preflight-input, retire org-chart.schema.json once nothing reads it) and extend server/src/types/leadwright-schema-drift.test.ts to the new files. Read path only; writes are WU B2. Existing UI keeps rendering from the new data.

Files likely touched: server/src/external/org/*, server/src/routes/org*.ts, server/src/core/leadwright-state-reader.ts (new), server/src/vendor/leadwright/*, server/src/types/leadwright-schema-drift*.ts, tests.

depends_on (this repo): none.

Cross-repo wait (orchestrator protocol, brief section 10): LW 0A2 (leadwright-state and preflight-input schemas as published) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU B1; read sections 1a, 5a, 5b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a leadwright.json with two assistants and no org-chart.json, GET of the org routes returns both with stage and status.
- [ ] Given leadwright.json unchanged, a second read does not re-parse the file (mtime cache, spy-verified); given it changed, the next read returns the new data.
- [ ] Given a vendored schema that differs from LW's published one, the drift test fails.
- [ ] No server module outside tests reads org-chart.json or daemon-config.json for per-assistant data any more (a test greps server/src).
- [ ] Given no leadwright.json in leadsRoot (Leadwright absent), every Leadwright surface stays hidden: the client presence check (today client/src/hooks/useOrgChartPresence.ts, keyed on the org-chart 404) now keys on leadwright.json, so the sidebar and command-palette Org entries, the board lead/claim filters, the New Issue Leadwright fields and the Org/inventory page bodies hide exactly as they do today without org-chart.json.
- [ ] Given Leadwright absent, the routes /org, /org/new-lead and /org/inventory typed directly show only the "not set up" state: no "New lead" or "Last night" links (today pages/OrgPage.tsx:49-63 renders them unconditionally) and no wizard (LeadSetupWizardPage has no presence check today).

### Carried over (operator, 2026-11-30)
The operator requires that all Leadwright features activate only when Leadwright is present. Verified on WU main 555ab307b: presence is gated client-side on org-chart.json (useOrgChartPresence); the direct /org routes, the OrgPage header links and the wizard are not gated; `/api/org/*` is always mounted and answers 404/503 without data; a network/403 error yields `broken` (UI shown with an error), not `absent`. Moving the presence source to leadwright.json is part of this unit, since org-chart.json disappears; keep `broken` distinct from `absent`. Data-driven surfaces (assistant pill from #641, card lead badges, lead_question inbox items) stay data-gated and need no change.

## Sub-Iterate: B2 — Bridge, write side: freeze legacy org writes; CLI transport with exit codes and contract pin

Complexity: medium

### Scope

Brief 1a, 2b.2, 5b. Freeze every legacy write into Leadwright files: the old wizard's commit-writes.ts (charter -> daemon-config -> org-chart) and `PUT /api/external/org/file` for org-chart/daemon-config/charter targets refuse with 409 "moved to leadwright.json" (learnings edits stay until WU 14C). Decide each remaining direct writer explicitly and record it: countersign-core.ts, reject-core.ts, audit-append.ts, beat-register-release*.ts — move to a CLI call where LW offers one, otherwise scope out with a reason (they touch shadow decisions and beat registers, not leadwright.json). Generalise the transport (server/src/core/leadwright-preflight-transport.ts) into a CLI client that runs `leadwright <args>` from the configured checkout, passes the operator secret on stdin for operator actions (read on the server from LW T's secrets location), and respects exit codes (today lines 139-158 ignore the exit code when stdout parses): map LW's documented exit codes to HTTP (conflict -> 412 with the current record, denied -> 403, validation -> 422, not found -> 404). Pin LW's CLI contractVersion with a contract test. Ship the operator-route guard (brief 5c): every route that acts with the operator secret requires `Sec-Fetch-Site: same-origin` and a trusted `Origin` and refuses with 403 when either is absent or not trusted; "trusted" reuses the existing policy of server/src/lib/resolveTrustedOrigins.ts (explicit WEBUI_TRUSTED_ORIGINS; tailscale profile allows *.ts.net and the Tailscale IP; loopback default), never a new list; each such call audits the User-Agent. Record in the ADR that a deliberate same-user caller can forge both headers. WU 4A1 and every later operator route reuse this client and guard. The UI shows a pending state for every CLI call (CLI cold start measured by the spike). Note: between this unit (legacy creation frozen) and WU 9A (new wizard) no assistant can be created in the UI; harmless, there are no live leads (brief 2b.2).

Files likely touched: server/src/core/leadwright-cli-client.ts (new), server/src/core/leadwright-preflight-transport.ts, server/src/external/org/{commit-writes,file-write,countersign-core,reject-core,audit-append,beat-register-release*}.ts, tests.

depends_on (this repo): B1.

Cross-repo wait (orchestrator protocol, brief section 10): LW D3 and LW 0A2 (CLI contract incl. exit codes; schemas) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU B2; read sections 1a, 2b, 5b, 5c first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given the old wizard commit or a file PUT to org-chart.json/daemon-config.json, the server answers 409 "moved to leadwright.json" and writes nothing.
- [ ] Given the CLI exits with the conflict code and valid JSON, the client returns 412 with the current record; given a denied exit, 403.
- [ ] Given LW's contractVersion changes, the WU contract test fails.
- [ ] Given an operator write, the operator secret reaches the CLI on stdin only (argv and env of the child checked in the test).
- [ ] Given an operator route called without Origin or without Sec-Fetch-Site: same-origin, or with an Origin resolveTrustedOrigins does not trust, it answers 403 and the CLI is not called.
- [ ] Given the tailscale profile and a request with Sec-Fetch-Site: same-origin and Origin http(s)://<host>.ts.net:<port>, the operator route accepts it.

### Spike verdicts (WU S, shipwright-webui PR #642, binding; where this conflicts with the text above, this wins)

Source: shipwright-webui `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (Claude Code CLI 2.1.332, Windows). Read it before planning.

- **Shell window**: the production server has no console (started detached), so every CLI call through today's transport opens a visible cmd window (measured). The CLI client adds `windowsHide: true` to its spawn options (missing today at `server/src/core/leadwright-preflight-transport.ts:91`); a test asserts the option, and the iterate confirms it live with a child kept alive while sampling.
- **Cold start**: about 1.1 s for the first call, 0.25-0.33 s warm (tsx from the checkout). Every UI call through the client shows a pending state.
- Added AC: Given any CLI call through the client, the child is spawned with `windowsHide: true`.

### Carried over (from WU B1, PR #649, 2026-11-30)
- B1 moved every reader to leadwright.json; the legacy lead-setup wizard still writes org-chart.json, which nothing reads any more. B1 must not ship in a release without this unit's freeze of the legacy writes.
- Presence: B1 treats "leadwright.json does not exist" as absent. An installed Leadwright that has not written its first assistant yet also reads as "not set up". Decide and record a presence signal that exists before the first assistant (or record why the file's absence is the right signal), read from LW's merged state store.
- When Leadwright replaces leadwright.json (tmp + rename), a read at that instant can briefly show the Org page as `broken` on Windows until the next refetch; add a bounded retry on the read side (B1 accepted the flash).
- The "not set up" sentence is duplicated in pages/OrgPage and the wizard page; extract it into one component.
- Two tests in server org-chart-lookup.test.ts share a name; rename them apart.
- The CLI entry point: LEADWRIGHT_CLI points at the LW checkout's `bin/leadwright.mjs` (LW 4C, #167), not "tsx plus script" as the brief says; read the invocation from LW origin/main.
- B1 review (3f-bis rerun at dc5f1e0, code-reviewer medium): the legacy wizard commit is shape-checked only. Since LW 0A2 the commit-time pre-flight ignores orgChart/charters and gets a synthetic daemonConfig, so the lead entry, charter.md and merged daemon-config that `writeLegacyLead` writes are never validated by Leadwright; the comment at server/src/external/org/commit.ts:90 still claims otherwise. Freezing the legacy write removes the path; fix or delete the comment with it.
- B1 review (code-reviewer medium): `leadwright-proposal-merge.ts:67` puts the whole leadwright.json document into the proposal digest, so any daemon write (runtime, messages, items) between Preview and Finish makes commit 409 `verdict_stale`. If any digest-guarded flow survives B2 (or 9A reuses it), digest only schemaVersion + assistants + the operator's answers and add a runtime-only-change test.
- B1 review (low, improve-on-touch): commit-writes.ts doc comments on applyOrgChartLead/writeOrgChartLead point at commit.ts (now writeLegacyLead; writeOrgChartLead has no production caller); ORG_ROOT is imported by the write path from the view module assistants-view.ts (move next to the state reader); LeadCard "reports to" prints the raw parent id; the reader deep-freezes and caches the whole document though only the assistants slice is consumed.
- B1 doubt review (medium): the bounded-retry item above is broader than a flash. leadwright.json is now hot (Leadwright rewrites it on runtime/beat changes), an EPERM/EBUSY/EACCES at open during a Windows rename yields read_failed -> 500, and useOrgChart (retry:false, staleTime 60s) then shows every Org surface as `broken` for 60s+. Add one short retry in readLeadwrightState on EPERM/EBUSY/EACCES, or a single client retry for 5xx only (never 404).
- B1 doubt review (medium): the learnings GET (server/src/external/org/lead-doc-read.ts:40) always reads `<leadsRoot>/<leadId>/learnings.md` and ignores the assistant's `learnings_path` from leadwright.json. Resolve from the state under the existing path guard, or show from LW origin/main that LW pins learnings_path to `<id>/learnings.md` and assert it (coordinate with 14C).
- B1 doubt review (medium): LeadCard still renders a "charter.md Edit" tile and PUT /api/org/leads/:leadId/charter admits every leadwright.json assistant, though an assistant has a skill, not a charter (LW 0B) and nothing reads the file. The legacy-write freeze must remove or hide the tile and the route.
- B1 doubt review (low): read_failed detail forwards Node's error message incl. the absolute path (leadwright-state-reader.ts:213, also the vendored-schema load path); map to the error code only. Roster route reads the state twice per request (org.ts:99); read once and pass the snapshot. Audit parent_lead_id records null for an unreadable state or archived parent (org-chart-lookup.ts:74); record declared reports_to or an explicit unresolved marker. fstat cache key can serve stale data on two same-size in-place writes within one timestamp tick (reader:221); apply racy-git handling.
- B1 wizard gaps (runner-recorded): the wizard pre-flight no longer sees daemon-config.json global keys, and the pre-lock org-chart collision check is gone (the in-lock check still refuses). Both disappear with the freeze; confirm.

## Sub-Iterate: 4A1 — Start route: auth, task-launch-spec derivation, refusals, PTY spawn with env and tool list

Complexity: medium

### Scope

AS-1, brief 3b, 5c, built on the spike's verdicts. New route `POST /api/external/tasks/:id/start-in-terminal`, authorised by the daemon token (LW T's header) or, on the browser path, server-side with the operator secret behind WU B2's operator-route guard (Sec-Fetch-Site same-origin + trusted Origin). The route trusts nothing from the body: it runs `leadwright task-launch-spec <taskId>` (LW 4C) through WU B2's exit-code-aware CLI client (this unit ships no client of its own) and derives kind, assistant, settings path, tools and env from it; refuses an unclaimed task or one whose claimedBy does not match (claim-holder-gate.ts:77-79 allows an unclaimed task today); accepts a settings file only when its real path is inside the LW-generated settings dir. Spawns the PTY server-side (ptyManager.spawn) with env from the spec (LEADWRIGHT_CLI, LEADWRIGHT_LEADS_ROOT, LEADWRIGHT_CONFIG, LEADWRIGHT_TASK_ID, LEADWRIGHT_NO_SESSION_HOOK=1 unless watched), LEADWRIGHT_ASSISTANT only in the claude process env (in the form the spike found), never the operator secret or the daemon token; writes the command after the prompt-quiet rule, moved from client/src/components/terminal/useAutoLaunch.ts into a shared server module (the client keeps using the same rule). Assistant command: Bash, Read, Write, Edit, Glob, Grep, AskUserQuestion, Skill, Task, WebFetch, WebSearch, --permission-mode dontAsk, no --restricted (claim-executor-permissions.ts lists six today), --settings from the spec. ADR: web tools always on, prompt injection and exfiltration accepted as residual risk (brief 2b.4). Liveness, reaper and the browser launch-once mirror are WU 4A2; the contract file and live gate are WU 4A3.

Files likely touched: server/src/external/launch/*, server/src/external/tasks/* (new route), server/src/terminal/prompt-quiet.ts (new, shared), client/src/components/terminal/useAutoLaunch.ts, tests.

depends_on (this repo): S, B2.

Cross-repo wait (orchestrator protocol, brief section 10): LW 4C and LW T (task-launch-spec command and shape; secrets contract) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 4A1; read sections 1a, 2b, 3b, 5c, 8 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given the daemon token and a claimed assistant task, the route starts the task in a server PTY with the values of task-launch-spec.
- [ ] Given a request body that names a different settings path, kind or tool list, the launched command still uses only the task-launch-spec values; given a spec settings path outside the LW settings dir, it refuses.
- [ ] Given an unclaimed task, a claimedBy mismatch, or a missing or wrong token, the route refuses (403/409) and starts nothing.
- [ ] Given an assistant task, the launched command carries the 11 tools, dontAsk, the --settings path and no --restricted; the PTY env has LEADWRIGHT_CLI and LEADWRIGHT_NO_SESSION_HOOK and neither secret; LEADWRIGHT_ASSISTANT is not in the shell env.

### Spike verdicts (WU S, shipwright-webui PR #642, binding; where this conflicts with the text above, this wins)

Source: shipwright-webui `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (Claude Code CLI 2.1.332, Windows). Read it before planning.

- **No dontAsk.** Derive the command from LW 4C's `task-launch-spec` as changed by the spike: `--permission-mode default` plus `--allowedTools <the allow list>`, `--tools <the tool list>`, `--strict-mcp-config`, `--setting-sources user`, `--settings <path>`, `--plugin-dir` for the skill, no `--restricted`. The last AC of this unit reads accordingly: the launched command carries the tool list and allow list from the spec, `--permission-mode default` (never dontAsk), `--strict-mcp-config`, the `--settings` path and no `--restricted`. The residual-risk ADR also records that CLI permission prompts can now appear in an assistant session.
- **`LEADWRIGHT_ASSISTANT` for `claude` only**, per shell kind (measured): POSIX `LEADWRIGHT_ASSISTANT=<id> claude ...`; cmd and pwsh `cmd /d /c "set LEADWRIGHT_ASSISTANT=<id>&& claude ..."` (or pwsh 7.4+ `Start-Process ... -Environment ... -NoNewWindow -Wait`); accept only ids matching `[a-z0-9-]+`. The other variables go on `ptyManager.spawn`'s `env`.
- **The start route owns the PTY of an assistant task.** Today three ensure-or-create sites spawn a PTY without env for non-Codex tasks (`server/src/terminal/routes.ts:219`, `routes.ts:354-361`, `server/src/terminal/ws-upgrade-handler.ts:352`) and `spawn` is idempotent: refuse to create a PTY for an assistant task at all three (preferred). Every launch path of an assistant task (start, resume, reopen, retry, after an idle-reaped or restart-reset PTY) builds from the guarded spec or is refused; the action-template Resume/Reopen never types a plain `claude` into it.
- **Skill prompt**: `/<plugin>:<skill> <task text>` on one line (the template already flattens multi-line text); refuse the start when the skill does not resolve (an unknown skill gives no turn and the session idles).
- **Folder trust**: a fresh working folder opens the trust dialog with "No, exit" preselected. Refuse the start with a clear message unless the working folder or an ancestor such as `<leadsRoot>` is trusted; the message tells the operator to trust `<leadsRoot>` once.
- Added AC: Given an assistant task, a WebSocket attach or prewarm for it before the start route ran creates no PTY.
- Added AC: Given an untrusted working folder or an unresolved skill, the route refuses and starts nothing.

Doubt-review additions (3f-bis, Stage 3 on the spike):

- **No free text through a shell parser.** The spike's `cmd /d /c "set LEADWRIGHT_ASSISTANT=<id>&& claude ..."` form would run the `--name` title and the flattened task text through cmd (percent expansion, `& | ^ < >`, quotes). Do not ship it. Prefer a PTY whose program is `claude` itself with an argv array for an assistant task (then `LEADWRIGHT_ASSISTANT` sits in the claude env and no shell exists), or another form where no free text is parsed by a shell. Test with a task text containing `% & | ^ " < >` and compare the transcript's first user message byte for byte; under the chosen form repeat the one-process / kill-tree check and one digit-answer check.
- Added AC: Given a task text with `% & | ^ " < >`, the first user message in the transcript equals it byte for byte.

## Sub-Iterate: 4A2 — Launch once across browser attach; liveness, interrupted, reaper grace

Complexity: medium

### Scope

AS-1, brief 4b. Mirror the client's launchInjectedThisPtyLifetimeRef (client/src/components/terminal/useAutoLaunch.ts:86,106) server-side, so a browser that opens a task already started by WU 4A1 attaches to the same process and never launches again, and so an ordinary browser-launched operator task still launches exactly once with an unchanged command and tool list (this unit touches every operator launch). Liveness: `GET /api/external/tasks/:id/start-in-terminal` (or the route's status sub-path) reports PTY alive / task done / interrupted, authorised like 4A1; a vanished PTY (including after a WU restart, which kills PTYs) marks the session interrupted on the board and is never relaunched by WU. Idle reaper (server/src/terminal/idle-reaper.ts:42, 12 h) rechecked: assistant tasks get a longer grace and a hint item first.

Files likely touched: server/src/terminal/pty-manager.ts, server/src/terminal/idle-reaper.ts, server/src/external/tasks/*, client/src/components/terminal/useAutoLaunch.ts, board session status, tests.

depends_on (this repo): 4A1.

Cross-repo wait: none.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 4A2; read sections 1a, 4b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a task started by the route, a browser opening it later attaches to the same process and sends no second launch.
- [ ] Given a browser-launched operator task, it launches exactly once with unchanged command and tool list.
- [ ] Given the PTY of a started assistant task vanishes before done, liveness reports interrupted and the board shows the session interrupted.
- [ ] Given an assistant PTY idle past 12 h, it is not reaped before its longer grace and a hint item appears first.

### Spike verdicts (WU S, shipwright-webui PR #642, binding; where this conflicts with the text above, this wins)

Source: shipwright-webui `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (Claude Code CLI 2.1.332, Windows). Read it before planning.

- Liveness gains two states (measured that both happen): **waiting for you** when the session sits on a CLI permission prompt or the folder-trust dialog (default permission mode brings prompts back), and **did not start** when no first transcript turn arrives within a timeout. Neither is reported as running.
- Added AC: Given a started assistant task sitting on a permission prompt, liveness reports waiting for you; given no first transcript turn within the timeout, it reports did not start.

## Sub-Iterate: 4A3 — Start contract file; WebUI live-test gate and manifest; gated live start

Complexity: small

### Scope

AS-1. Publish the start route's contract as a versioned file (route path, auth header, request payload, response, liveness JSON with its states) under server/src/contracts/, with a test that fails when the route's real request/response schema drifts from it; LW 4B vendors it and generates its stub from it. Define the WebUI live-test gate: one env var (name it in docs), a manifest file listing every gated live test with the requirement it proves, a test that fails when a gated file is not in the manifest, and the exclusion from every CI job (checked by a test over the workflow files). Add one gated live test: a real assistant task started through the route in a server PTY on a temp port with a temp sdk-sessions file reaches PTY alive.

Files likely touched: server/src/contracts/start-in-terminal.contract.json (new), scripts/live-test-manifest.ts (new), server tests, .github/workflows/* (exclusion check), docs.

depends_on (this repo): 4A2.

Cross-repo wait: none.

Complexity floor: small. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 4A3; read sections 1a, 9 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given the route's request or response schema changes without the contract file, the contract test fails.
- [ ] Given a gated live test file that is not in the manifest, the manifest test fails; no CI workflow sets the live gate (test over the workflow files).
- [ ] Gated live: a real assistant task starts in a server PTY via the route and liveness reports alive.

## Sub-Iterate: 11 — Route POST /api/external/tasks/:id/answer (watcher only), lastInputAt, brakes

Complexity: medium

### Scope

Brief 4a in full, watcher answers only (messages never use it, 2b.5). Called only by the daemon with the daemon token (LW T). The task -> watcher mapping is watchedBy in leadwright.json (read via WU B1's reader; written only by `leadwright watch set|clear`). turnRef compared against the current JSONL (409 turn-moved); pty-manager records lastInputAt from the operator (409 typing within 30 s); both rechecked under a per-task lock immediately before pty.write. Menus answered by option number only when the answer equals an option, otherwise 409; origin prefix "(from <assistant>) "; text sanitised (strip ESC, \x03, interior \r), bracketed paste, length cap, exactly one trailing \r; every 409 carries a reason. The route enforces its own brakes from its own audit, independent of the daemon: one answer per turnRef, 3 per target session per hour. The 200 response returns `writtenHash` = sha256 over the bytes actually written (after prefix and sanitising, without the bracketed-paste markers and the trailing carriage return), which LW 12 stores so LW 5 can reject injected turns as evidence. Every send is audited with turnRef and that hash and shown as one line in the target task's Mission activity. Reuse the write mechanism of server/src/core/codex-task-watcher.ts:272-283. Inbox never writes into a session (inbox-no-writepath stays). Publish the route contract (path, headers, payload, 409 reasons) as a contract file for LW 12.

Files likely touched: server/src/external/tasks/* (new route), server/src/terminal/pty-manager.ts, client Mission activity, server/src/contracts/answer.contract.json (new), tests.

depends_on (this repo): 4A2, B1.

Cross-repo wait (orchestrator protocol, brief section 10): LW D2 and LW T (watchedBy shape in leadwright.json; daemon token contract) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 11; read sections 4a, 5c first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given the operator typed within the last 30 s (also when the typing happens between the first check and the write), the route answers 409 typing and writes nothing.
- [ ] Given a turnRef that no longer matches the JSONL, the route answers 409 turn-moved.
- [ ] Given text with ESC and Ctrl-C bytes, what reaches the PTY is sanitised bracketed paste with exactly one trailing carriage return.
- [ ] Given a caller without the daemon token, or a task not watched by that assistant, the route refuses and writes nothing.
- [ ] Given a second answer with the same turnRef, or a fourth to one session within an hour, the route refuses even when the daemon asks.

### Spike verdicts (WU S, shipwright-webui PR #642, binding; where this conflicts with the text above, this wins)

Source: shipwright-webui `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (Claude Code CLI 2.1.332, Windows). Read it before planning.

- **Menu answers are one raw digit** (measured): writing `2` selects and submits option 2; `2\r` in a two-question menu also answers the second question; a bracketed-paste `2` fills the "Type something" field instead of choosing; free text typed into an open menu is swallowed and the following Enter submits the highlighted option. So: write into a menu only when it is positively an AskUserQuestion menu (a pending AskUserQuestion `tool_use` in the transcript and the menu rendered on screen), and then exactly one raw digit, no bracketed paste, no trailing `\r`.
- 409 (with a reason) for: a CLI permission prompt, the folder-trust dialog, a multiSelect question (not probed), a menu with more than one question, and free text while a menu is open.
- Free text with no menu open (the session at its prompt) keeps the planned shape: sanitised bracketed paste plus exactly one trailing `\r` (confirmed to submit as a normal prompt).
- Added AC: Given an open single-question AskUserQuestion menu and an answer equal to option n, exactly the one byte `n` is written and `writtenHash` covers that byte.
- Added AC: Given a CLI permission prompt, the trust dialog, or a multi-question or multiSelect menu, the route answers 409 and writes nothing.

Doubt-review additions (3f-bis, Stage 3 on the spike):

- **Timing**: write the digit only once the menu is confirmed on screen, and afterwards confirm in the transcript that the answer landed (the `tool_result` for that AskUserQuestion `tool_use`); if it did not within a timeout, report it in the response and audit, never retry blindly. Repeat the digit probe in the gated live test on the CLI default model at the production PTY size.

## Sub-Iterate: 14A — Org page incl. inactive and archived; restore confirmation

Complexity: medium

### Scope

AS-8, AS-18 UI (mockup 6): org chart on --g100 so white nodes stand out; the operator as the top node in the same style; node: name, stage, state, one line (no output text); whole row clickable; inactive grey dashed; a link "n archived assistants" with the archived list, each with Restore. Restore calls `leadwright state restore --preview` first; when the old stage is above watches the confirmation shows the stage and the subscribers; confirming calls `state restore` with the operator secret via B2's client. Subscribers of an inactive assistant show "wakes on an inactive assistant". Data from B1's reader. Builds on client/src/pages/OrgPage.tsx and client/src/components/org/OrgChart.tsx.

Files likely touched: client/src/pages/OrgPage.tsx, client/src/components/org/*, server/src/external/org/* (restore route), tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/06-org.html

depends_on (this repo): B2.

Cross-repo wait: none.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14A; read sections 1, 2, 4 (AS-8, AS-18) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given an inactive assistant, it is grey dashed in the tree.
- [ ] Given an archived assistant, it is missing from the chart, listed under archived, and Restore brings it back grey.
- [ ] Given an archived assistant whose old stage is acts, the restore confirmation shows acts and its subscribers before anything changes.
- [ ] Given leadwright is not configured, the page shows the named not-configured state instead of an empty chart.

## Sub-Iterate: 14B — Assistant page (read), control hint, More dialog, skill link

Complexity: medium

### Scope

AS-9 (mockup 7), read-only part: header = the skill; the skill name is the link and opens the SKILL.md read-only in client/src/components/org/OrgDocViewerModal.tsx via `leadwright skill show`; no "Open SKILL.md" button and no "Edit its job" in the header; the single Edit and the per-row settings Edits are placed but wired in WU 9B; control hint "Better put the skill under control" from `leadwright skill control-status` (its Fix is wired in 9B); Settings rows; Doing now; Waiting for you (placeholder until 14D); What it learned (+ Fold placeholder for WU 10); What it finished: the last 5 + "More..." opens a dialog with all. Phone layout with a back arrow in the header. Data from B1's reader; CLI reads with a pending state.

Files likely touched: client/src/pages/ (assistant page), client/src/components/org/*, server CLI-backed read routes, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

depends_on (this repo): B1.

Cross-repo wait (orchestrator protocol, brief section 10): LW 0B and LW 8 (skill show, skill control-status) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14B; read sections 2 (decisions 3, 7), 4 (AS-9), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given 12 outputs, the page shows 5 and the More dialog shows 12.
- [ ] Given a click on the skill name, the SKILL.md opens read-only in the existing viewer.
- [ ] Given a skill not under control, the hint shows; given one under control, it does not.

## Sub-Iterate: 6 — Approval route through the CLI with the operator secret; inbox items aggregator; trust switch

Complexity: medium

### Scope

AS-15, AS-19 WebUI server side: a route that performs the operator's item approve / decline (with reason) and output confirm through `leadwright item ...` / `leadwright output ...` with the operator secret on stdin (B2 client), mapping CLI exits to HTTP; the inbox aggregator reads the `items` section of leadwright.json (B1 reader) and lists every open item; lead_question stays for legacy lead questions only (server/src/external/inbox/_lead.ts). On the assistant page, per approver pair, a "Trust its approvals" switch that calls `state trust set|clear` and shows the CLI's warning when fewer than 10 approvals were confirmed unchanged (no block).

Files likely touched: server/src/external/inbox/*, server/src/external/org/* or a new items route, client assistant page, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html

depends_on (this repo): 14B, B2.

Cross-repo wait (orchestrator protocol, brief section 10): LW 6 (item/output approve CLI, trust CLI) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 6; read sections 2 (decision 8), 2b, 4 (AS-15, AS-19), 5a, 5b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given Approve on an open output_approval item, the route calls the CLI once with the secret on stdin and the output reads approved.
- [ ] Given the CLI refuses, the route returns the CLI's reason and nothing changes.
- [ ] Given an open item in leadwright.json, the inbox lists it; given a legacy lead_question, it still shows as before.
- [ ] Given fewer than 10 unchanged confirmations, switching trust on shows the warning and still succeeds.
- [ ] Given an approve request without Origin or Sec-Fetch-Site (e.g. plain curl to localhost), the route answers 403, the CLI is not called, and the audit records the User-Agent.
- [ ] Given the tailscale profile, an approve from the phone via the MagicDNS origin (Sec-Fetch-Site: same-origin, Origin http(s)://<host>.ts.net:<port>) succeeds.

## Sub-Iterate: 14D — AssistantItemActions (Approve/Decline/Discuss) in inbox and page

Complexity: medium

### Scope

AS-19: one shared component AssistantItemActions with light and dark tone, used in the inbox row, the inbox detail sheet and under "Waiting for you" on the assistant page, always visible (like reminders: `.inbox-row.is-rem .triage-row-actions{visibility:visible}` in the compiled app.css), also on a phone. Approve and Decline (with reason) go through the WU 6 route; Discuss opens the session the item came from in the terminal. Inbox and page never write into a session; inbox-no-writepath stays. Ordinary session questions keep "Answer in the terminal" (client/src/pages/inbox/InboxResumeButton.tsx).

Files likely touched: client/src/components/ (new AssistantItemActions), client/src/pages/inbox/*, assistant page, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

depends_on (this repo): 6.

Cross-repo wait: none.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14D; read sections 2 (decision 1), 4 (AS-19) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a content plan waits, inbox and assistant page show the same three buttons; Approve sets approved and nothing is typed into any session.
- [ ] Given Discuss, exactly that item's session opens.
- [ ] Given an ordinary session question, only Answer in the terminal shows.
- [ ] At a 375 px viewport the three actions are visible without hover.

## Sub-Iterate: 9A — New wizard (mockup 9) through the CLI

Complexity: medium

### Scope

AS-13: replace the lead wizard (client/src/components/wizard/LeadSetupWizard/LeadSetupWizard.tsx, route org/new-lead in client/src/router.tsx) with the five-step wizard of mockup 9 in the existing wizard shell (.wz, StepDots, FlightPlanRail): (1) what should it do; (2) pick a skill or a new one; (3) skill check: the deterministic steps run synchronously through `leadwright skill check` (no task, so the first steps never wait for the launch path); only the LLM intent/upgrade step runs as a task (`leadwright skill check-task create`, result via `check-task result`); result in the skill-check format: purpose (max 80 words), CAP-n (1-5), SCN-n (1-5), NG-n (up to 5, the operator ticks which stay), plus what it changed; (4) wake (schedule or event from `leadwright wake options --new`), output, stage (default watches), approver (greyed in watches, default you); (5) name, place, roots, budget. Finish = `leadwright state create` with the operator secret. No default charter is written; the old commit-writes path stays frozen (B2).

Files likely touched: client/src/components/wizard/LeadSetupWizard/* (replaced), client/src/router.tsx, server/src/external/org/* (CLI-backed routes), tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/09-new-assistant.html

depends_on (this repo): B2.

Cross-repo wait (orchestrator protocol, brief section 10): LW 9 (state create, wake options, skill check, check-task CLI) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 9A; read sections 1.5, 4 (AS-13), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given proposes and wake Content plan approved - Content planner, the created assistant is in proposes with wake.event {type: output_approved, from: content-planner} and approver you.
- [ ] Given watches, the approver field is greyed and not sent.
- [ ] Given step 3, the synchronous check result shows before any task exists; given an intent task still running, the wizard cannot finish.

## Sub-Iterate: 9B — Edit dialogs on the assistant page, If-Match / 412; control Fix

Complexity: medium

### Scope

AS-14: every setting on the assistant page has an Edit that opens the same wizard step as a dialog (job/skill -> skill check, approver, wake + output, stage switchable directly, roots, budget, status). Writes go through `leadwright state update --group <g> --if-match <rev>` (stage/status with the operator secret); a conflict shows 412 with the new state. A skill change always runs through the skill check. The single header Edit opens the skill step. The control hint's Fix starts `skill check-task create --control on`.

Files likely touched: client assistant page, client/src/components/wizard/*, server CLI-backed routes, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/09-new-assistant.html

depends_on (this repo): 9A, 14B.

Cross-repo wait: none.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 9B; read sections 4 (AS-14, AS-9), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given the operator changes the wake and a second writer was faster, the dialog shows 412 and the new state.
- [ ] Given a skill change, the save happens only after the skill check result is accepted.
- [ ] Given Fix on the control hint, a skill-check task with control on is created.

## Sub-Iterate: 10 — Fold learnings: button and inbox reminder

Complexity: small

### Scope

AS-16 WebUI side: the Fold button under What it learned calls `leadwright learning fold` with the operator secret; nothing folds automatically; the inbox shows the learning_fold item (from leadwright.json items, or `learning list` remind) for an assistant whose list has 5 or more unfolded lines.

Files likely touched: client assistant page, client inbox, server CLI-backed route, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html

depends_on (this repo): 14B, B2.

Cross-repo wait (orchestrator protocol, brief section 10): LW 10 (learning list/fold CLI) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: small. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 10; read sections 2 (decision 10), 4 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given 5 unfolded lines, the inbox shows the reminder; given 4, it does not.
- [ ] Given Fold, the list reads folded after the CLI call.

## Sub-Iterate: 14C — Edit learning lines through the CLI; retire the generic file PUT

Complexity: medium

### Scope

AS-11, brief 5b: edit and remove learning lines on the assistant page through `leadwright learning edit|remove --if-match` with the operator secret, 412 on conflict. After this no client code writes Leadwright files through `PUT /api/external/org/file` (server/src/external/org/file-write.ts) or commit-writes.ts: grep every caller (direct calls, string literals, tests, mocks) and remove the routes, or keep only a part still needed with a recorded reason.

Files likely touched: client assistant page, server/src/external/org/file-write.ts, server/src/external/org/commit-writes.ts, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

depends_on (this repo): 10, 9B.

Cross-repo wait: none.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14C; read sections 4, 5b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a stale line, the edit shows 412 with the current lines.
- [ ] Given a removal, the audit names the operator.
- [ ] No remaining caller writes under leadsRoot through the generic file PUT (a test greps client and server).

## Sub-Iterate: 12 — Watcher items in the inbox with AS-19 actions; watch control

Complexity: medium

### Scope

AS-6 WebUI side: a watcher's proposed answer (watcher_answer item) appears in the inbox linked to the target question (sessionTaskId + turnRef), row text "Proposed: <answer>", with AssistantItemActions; Approve goes through WU 6 to `item approve`, which wakes the watcher, which sends through the WU 11 route (the inbox itself never sends); when the target question is gone (answered in the terminal, turn moved) the item shows "Already answered in the terminal, nothing sent" and its buttons go away. aria-describedby links the item to its question. A "Watched by" control on a task (operator only) calls `leadwright watch set|clear` with the operator secret.

Files likely touched: server/src/external/inbox/*, client/src/pages/inbox/*, client task/session view (watch control), tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/02-session.html

depends_on (this repo): 14D, 11.

Cross-repo wait (orchestrator protocol, brief section 10): LW 12 (watcher_answer item shape, item approve) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: medium. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 12; read sections 4 (AS-6, AS-19), 4a first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given an item for a question still open, the inbox shows it with Approve, Decline, Discuss.
- [ ] Given the question was answered in the terminal, the item shows already answered and no buttons.
- [ ] Given Approve, nothing is written into the session by the WebUI.
- [ ] Given the watch control, set and clear call the CLI with the secret and the task shows its watcher.

## Sub-Iterate: 7 — Messages on the assistant pages and as inbox items

Complexity: small

### Scope

AS-17 WebUI side: messages between assistants appear on both assistant pages under Doing now (from `leadwright message list --assistant`); a message from a proposes sender and a round-4 message appear in the inbox as message items with AssistantItemActions; Approve goes through WU 6 (`item approve`) and the WebUI itself never sends or types anything into a session.

Files likely touched: client assistant page, client inbox, server CLI-backed routes, tests.

Approved design (mockups, PR #639): origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html

depends_on (this repo): 14D.

Cross-repo wait (orchestrator protocol, brief section 10): LW 7 (message list, message item) must be merged on leadwright origin/main before this unit is claimed. Read the consumed contract from that repo's merged origin/main, never from the brief alone, and name it (file, command or route, shape) in the iterate spec.

Complexity floor: small. The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 7; read sections 2b, 4 (AS-17, AS-19) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; live claude tests only behind the WebUI live gate WU 4A3 defines (with its manifest), excluded from CI; English only; no Claude-Session trailer. Every WebUI -> Leadwright WRITE goes through the Leadwright CLI with the transport of server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset, exit codes respected once WU B2 lands); reads of leadwright.json go through WU B1's validated reader; never write Leadwright files directly. Operator actions pass the operator secret to the CLI on stdin from the server; never put it or the daemon token into a PTY env or a client response. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap.

### Acceptance Criteria

- [ ] Given a message between two assistants, both pages list it under Doing now.
- [ ] Given a proposed message, the inbox shows it with the three actions and Approve calls the CLI only.
