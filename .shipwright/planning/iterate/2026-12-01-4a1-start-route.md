# Iterate Spec: 4a1-start-route

- **Run-ID:** iterate-2026-12-01-4a1-start-route
- **Campaign:** assistant-sessions, unit 4A1 ("Start route: auth, task-launch-spec derivation, refusals, PTY spawn with env and tool list")
- **Brief:** `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` (rev 3; WU 4A1, sections 1a, 2b incl. 2b.4, 3b, 5c, 8, 10); spike verdicts `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (WU S, PR #642, binding)
- **Complexity:** medium (spec floor; Step 3.4 re-check recorded in `risk_recheck.json`)
- **Intent:** FEATURE

## Goal

A task one of Leadwright's assistants claimed is started as an interactive Claude
Code session in the task's terminal, by the WebUI server, with no browser typing a
command. Everything about the launch comes from Leadwright's `task-launch-spec`
and is checked before anything starts; the WebUI owns the terminal of such a task,
so no shell is ever created for it and the ordinary launch refuses it.

## Contract (consumed from Leadwright; read-only)

| Contract | Where (Leadwright `origin/main`, LW 4C 1eb60d0 #167, LW T d00ce24 #155; read at 69cd0e2) | Shape consumed |
|---|---|---|
| Launch spec | `schemas/leadwright-cli-contract.json` (vendored copy `server/src/vendor/leadwright/leadwright-cli-contract.json`, identical), command `task-launch-spec <taskId> --webui-checkout <folder>`, entry `bin/leadwright.mjs`, implementation `lib/task-launch-spec.ts` | Invocation `node <checkout>/bin/leadwright.mjs task-launch-spec <taskId> --webui-checkout <webui checkout>` through the one CLI client (no shell, contract check first, exit codes mapped). Success reply `{contractVersion: 1, ok: true, command: "task-launch-spec", taskId, kind: "task" \| "skill-check", assistant, skill, cwd (= <leadsRoot>/<assistant>/work), settingsPath (a file Leadwright wrote into <leadsRoot>/.task-settings/), settingsDir, tools[], allowedTools[], permissionMode: "default", extraArgs: ["--strict-mcp-config", "--setting-sources", "user"], pluginDirs[], env {LEADWRIGHT_CLI, LEADWRIGHT_LEADS_ROOT, LEADWRIGHT_CONFIG?, LEADWRIGHT_TASK_ID, LEADWRIGHT_NO_SESSION_HOOK: "1" unless watched}, claudeOnlyEnv {LEADWRIGHT_ASSISTANT}, firstPromptLine ("/<plugin>:<skill> <text>", one line), controlHint? }`. Refusals: inside an assistant session (denied), unclaimed task, claimer not an active assistant, skill not resolving under skillRoots; no guard file is written on a refusal. |
| Daemon token | `schemas/secrets-contract.json` v2 (LW T) | Header `x-leadwright-daemon-token`; file `daemon.token` in the secrets folder (same discovery as `operator.secret`): 43 base64url characters plus at most one line ending. Verifier re-reads on every check, compares SHA-256 digests with `timingSafeEqual`, denies on a missing, unreadable or malformed file. |
| Daemon config discovery | `lib/daemon-config-discovery.ts`, `daemon/config.ts` | `--config`, else non-blank `LEADWRIGHT_DAEMON_CONFIG`, else `<leadsRoot>/daemon-config.json` if present; the config's own `leadsRoot` and `sdkSessionsPath` (default `<home>/.shipwright-webui/sdk-sessions.json`) win over the environment. |
| Task record fields | `lib/task-launch-spec.ts` (`TASK_KIND_FIELD`, `SKILL_CHECK_SKILL_FIELD`), LW unit 9 | `leadTaskKind`, `skillCheckSkill`, `skillCheckControl` on the ExternalTask: kept by the WebUI store, never written by it. |

`leadwright-state.schema.json` is not re-vendored (LW unit 3 not merged).

## Acceptance Criteria

Frozen pre-build in `iterate-2026-12-01-4a1-start-route/` (mode `auto`, all decided
by code, none left for the operator):

- FR-01.10 — the start (daemon token or the operator's own page; claimed by an active assistant; only Leadwright's answer used).
- FR-01.10 — refusals (no/wrong token, untrusted page, unclaimed, other claimer, not set up): nothing starts.
- FR-01.10 — launch answer outside the perimeter (settings file, working folder, env variable, option, first line) is refused.
- FR-01.10 — untrusted working folder is refused with the "trust the leads folder once" message.
- FR-01.10 — Claude Code runs without a shell, with the tool list, allow list, default mode, strict tool servers, settings file, never `--restricted`; session env carries the Leadwright variables, the assistant name only for Claude Code, no secret; a text with `% & | ^ " < >` reaches it unchanged.
- FR-01.10 — attach, prewarm, paste-image and the ordinary launch create no terminal and type nothing for an assistant's task.
- FR-01.71 — a daemon config naming another leads folder, or a reply for another command, is never success.
- FR-01.71 — the operator-route audit stays bounded.

Unit-spec ACs mapped: AC1 (daemon token start) -> `start-route.test.ts` "the start"; AC2
(request body ignored, settings outside the folder refused) -> the route reads no body,
`launch-spec-check.test.ts`; AC3 (unclaimed / mismatch / token) -> `start-route.test.ts`
refusals; AC4 as rewritten by the spike (tool list + allow list, default mode, strict
tool servers, settings, no `--restricted`, env) -> `claude-launch.test.ts`; spike ACs
(attach/prewarm create no PTY; untrusted folder / unresolved skill refuse) ->
`pty-manager.create-gate.test.ts`, `start-route.test.ts` (Leadwright refuses an
unresolved skill; the route passes the refusal on). The byte-for-byte transcript AC is
proved here up to the process boundary (node-pty's own `argsToCommandLine` plus a
CommandLineToArgvW parser); the live transcript comparison is WU 4A3's (below).

## Spec Impact

- **Classification:** add
- **ADD:** six ACs under FR-01.10, two under FR-01.71 (above).
- **MODIFY / REMOVE:** none.

## Design Notes

- **Claude Code without a shell** (doubt review on the spike). The task's pty runs
  `claude.exe` itself (`PtySpawnOpts.claudeArgs`), argv array, no `cmd /c`; on Windows
  only a real `.exe` is accepted (a `.cmd` shim would hand the argv to cmd.exe).
  `LEADWRIGHT_ASSISTANT` sits in that process's env, which is the claude env; no shell
  env exists. node-pty joins argv into one Windows command line and does NOT re-quote
  an argument that starts and ends with `"` and contains a space; the session title is
  therefore cleaned (`"` -> `'`, controls flattened, leading dashes stripped, 120 chars)
  and `assertArgvSurvivesWindows` refuses any argv node-pty would split.
- **The prompt-quiet rule is not moved.** The unit spec asked to move the client's
  prompt-quiet rule into a shared server module so the server can type the command
  when the shell is quiet. With no shell there is nothing to wait for or type: the
  prompt is an argv element. The client keeps its rule for ordinary tasks unchanged.
- **The start route owns an assistant task's pty** (spike verdict). `PtyManager` asks a
  create gate (`terminal/pty-create-gate.ts`) before creating a SHELL pty; the gate
  (wired in `assistant-start/wiring.ts`) refuses for a task that is an assistant's, or
  when Leadwright's state cannot be read and the task carries a claim or a Leadwright
  task kind (broken is not absent). Effects: WS attach goes replay-only, prewarm
  answers 400 `pty_spawn_rejected`, paste-image's spawn is already non-fatal. A
  started Claude pty counts as launched (`hadDataWritten`), so the browser's one-shot
  auto-launch sees `ptyReused` and types nothing. The ordinary launch refuses an
  assistant's task with 409 `assistant_task_uses_start_route`.
- **Auth.** Daemon token header present -> verify, never fall back. Absent -> the org
  write guard (415 JSON content type, refuses cross-site) and then WU B2's
  operator-route guard, built on the SAME `TrustedOriginPolicy` object the CORS
  middleware uses (`index.ts` passes `corsOriginPolicy`), its audit in the WebUI data
  folder, now rotated at 5 MiB to `.1`. `task-launch-spec` needs no operator secret, so
  the browser path does not read it; the guard is what admits the operator's page.
- **Refusals before Leadwright is asked**: not found, not set up (404, presence
  gating), state unusable (503), not claimed / claimed by a non-assistant (409), start
  in progress, terminal already running, a transcript already exists (resume of an
  assistant session is not built, brief 4b), folder untrusted. After Leadwright's
  answer: the full check, then the claim is re-read (it may move while the CLI runs),
  then the spawn. The response is `{started, taskId, assistant, kind, caller}` only.
- **CLI client carry-overs.** Before every call with the WebUI's leads folder the client
  locates the daemon config exactly as the child will and refuses (409
  `leadwright_config_mismatch`) when its `leadsRoot` or `sdkSessionsPath` disagrees;
  `LEADWRIGHT_DAEMON_CONFIG` is kept because the secret lookup follows it too. A
  success reply must carry the command asked. The pre-flight spawn gets the child env.
  The hardening test uses `vi.stubEnv`.
- **Residual-risk ADR** (operator decision 2026-11-30): Bash stays allowed, web tools
  always on, prompt injection and exfiltration accepted, CLI permission prompts can
  appear. `.shipwright/planning/adr/iterate-2026-12-01-4a1-start-route.md`.
- **CLAUDE.md rules 1, 17 and 19** carry the narrow exception.

## Gaps recorded (code wins over the brief)

- The unit text says `--permission-mode dontAsk` and "the 11 tools"; the spike and LW 4C
  replaced that with `default` plus `--tools` / `--allowedTools` from the spec. The
  route uses exactly what Leadwright answers and pins `permissionMode: "default"`.
- `claim-holder-gate.ts` still allows an unclaimed task on the ordinary launch; the
  start route refuses one itself.
- The unit text says the browser path runs "with the operator secret"; Leadwright's `task-launch-spec` takes no secret and refuses `--stdin` (`daemon/leadwright-cli.ts` `runTaskLaunchSpec`), so the browser path is authorised by the org write guard and the operator-route guard alone.
- The unit text names `server/src/external/tasks/*` and `prompt-quiet.ts`; the route
  lives in `server/src/external/assistant-start/` and the prompt-quiet move is moot.

## Out of Scope (carried to later units)

- Pending state on a UI control (brief 5b): this unit adds no control; the start
  button is WU 14D's / 4A2's -> carried over in `4A2-launch-once-liveness.md`.
- Liveness ("waiting for you", "did not start"), the reaper, resume/reopen of an
  assistant session -> 4A2.
- Live proof with a real `claude`: transcript first message byte for byte for a text
  with `% & | ^ " < >`, one process / kill-tree, one digit-answer check, folder trust
  dialog absent -> 4A3 (live gate, never CI).
- Plain-http Tailscale: OPEN operator decision. The guard keeps `same-origin` as the
  brief says; a phone on `http://<host>.ts.net` sends no `Sec-Fetch-Site` and is
  refused (pinned by a test). Either require HTTPS (`tailscale serve`) or accept an
  absent header for a trusted non-loopback Origin; not decided here.
- Terminals spawned before this change keep `SHIPWRIGHT_LEADS_ROUTE_SECRET` in their
  env until they exit; the assistant session's env removes it.
- `.task-settings/` files Leadwright writes are never cleaned up by the WebUI.
- The `contract` pre-check and the call are two spawns (checkout change in between
  not caught), as in B2.

## Affected Boundaries

| Producer | Consumer | Format |
|---|---|---|
| Leadwright CLI `task-launch-spec` stdout + exit code | `runLeadwrightCli` -> `checkLaunchSpec` | JSON reply, cli-contract v1 |
| Leadwright daemon (`x-leadwright-daemon-token`) | `start-auth.ts` / `verifyDaemonToken` | header + `daemon.token`, secrets-contract v2 |
| `daemon-config.json` (`leadsRoot`, `sdkSessionsPath`) | `checkLeadwrightConfigAgreement` | JSON (BOM tolerated) |
| `~/.claude.json` `projects[*].hasTrustDialogAccepted` | `checkFolderTrust` | JSON (Claude Code's own) |
| `checkLaunchSpec` plan | node-pty `argsToCommandLine` -> `claude.exe` | argv -> Windows command line |
| `sdk-sessions.json` task record | `validateExternalTask` | `leadTaskKind`, `skillCheckSkill`, `skillCheckControl` kept |
| operator-route guard | `<dataDir>/operator-route-audit.jsonl` (+ `.1`) | JSON lines |

## Confidence Calibration

See the ADR's "Confidence Calibration" section (probes, findings, not probed).

## Verification (medium+)

- **Surface:** server API route + terminal ownership (no UI in this unit).
- **Runner:** vitest (server full suite), tsc, oxlint.
- **Evidence path:** `.shipwright/planning/iterate/iterate-2026-12-01-4a1-start-route/`
