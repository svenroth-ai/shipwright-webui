# Mini-Plan: 4a1-start-route (iterate-2026-12-01-4a1-start-route)

## Approach

A new server module group `server/src/external/assistant-start/` owns the start of an
assistant's task:

1. `start-auth.ts` — daemon token header (verified, never falls back) or the browser
   chain (org write guard, then the operator-route guard on the CORS policy object).
2. `assistant-task.ts` — presence-gated classification: is this task an assistant's?
3. `launch-spec-check.ts` — Leadwright's `task-launch-spec` answer checked field by
   field into a `LaunchPlan` (folders by real path, settings file a regular file in
   `<leadsRoot>/.task-settings`, tool names, pinned options, env allow list, one-line
   skill call).
4. `folder-trust.ts` — Claude Code's own trust record for the working folder or a parent.
5. `claude-launch.ts` — `claude.exe` resolution (no `.cmd` on Windows), argv and env.
6. `start-route.ts` — the route: refusals, CLI call, check, claim re-read, spawn, task
   marked `awaiting_external_start`.
7. `wiring.ts` — builds the route from the server singletons and installs the pty
   create gate; `external-routes-wiring.ts` calls it, `index.ts` passes the CORS policy.

Terminal side: `PtySpawnOpts.claudeArgs` (argv for a claude program, never a shell),
`pty-create-gate.ts` (refuses a shell pty for an assistant's task), WS upgrade goes
replay-only on a refusal, `spawn-env.ts` treats an `undefined` caller value as delete.

CLI client carry-overs from WU B2: config agreement (`leadwright-cli-env.ts`), reply
command check, pre-flight child env, `vi.stubEnv`, audit rotation.

Two pure refactor commits first (shell whitelist helpers out of pty-manager, CLI
outcome-to-HTTP out of the client) so the grandfathered files stay under their
ceilings and the feature diff stays readable.

## Work breakdown

| Step | Files | Test |
|---|---|---|
| Refactor | `terminal/shell-kind.ts`, `core/leadwright-cli-http.ts` | existing suites green |
| Task fields | `core/task-lead-kind.ts`, store + validator | `assistant-task-ownership.test.ts` |
| CLI client | `core/leadwright-cli-env.ts`, client, pre-flight | `leadwright-cli-env.test.ts` |
| Token | `core/leadwright-daemon-token.ts` | `assistant-task.test.ts` |
| Check + launch | `launch-spec-check.ts`, `claude-launch.ts`, `folder-trust.ts` | own tests incl. Windows argv round trip |
| Gate | `pty-create-gate.ts`, `pty-manager.ts`, `ws-upgrade-handler.ts`, launch route | `pty-manager.create-gate.test.ts`, ownership test |
| Route + wiring | `start-route.ts`, `start-auth.ts`, `wiring.ts`, args, index | `start-route.test.ts` |
| Audit | `lib/operator-route-guard.ts` | `operator-route-guard.rotation.test.ts` |

## Alternative approach considered

- **Shell plus typed command** (the spike's `cmd /d /c "set LEADWRIGHT_ASSISTANT=...&&
  claude ..."`), with the prompt-quiet rule moved to the server: rejected by the spike's
  doubt review, free text (title, task text) would be parsed by cmd (`%`, `&`, `|`, `^`,
  quotes). Argv to `claude.exe` removes the parser.
- **Gate in each of the three spawn sites** instead of in `PtyManager.spawn`: three
  copies of one rule; the manager is the single chokepoint all three already use.
- **Strip `LEADWRIGHT_DAEMON_CONFIG` and pass `--config`**: the operator-secret
  discovery follows the same variable, so the secret and the state could then come from
  two places; checking agreement keeps one discovery.

## Risks

- A real `claude` on Windows may parse argv differently from CommandLineToArgvW: live
  proof is 4A3's.
- `~/.claude.json` is Claude Code's private file; its trust format can change (then the
  start refuses, it never starts untrusted).
- Two spawns per start (contract + launch spec) cost about a second on Windows.
