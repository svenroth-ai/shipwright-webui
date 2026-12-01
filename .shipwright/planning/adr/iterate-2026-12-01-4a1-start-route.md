# ADR (iterate-2026-12-01-4a1-start-route): the server starts a Leadwright assistant's task as Claude Code, no shell

Campaign `assistant-sessions`, WebUI unit 4A1. Iterate spec:
`.shipwright/planning/iterate/2026-12-01-4a1-start-route.md`.

## Context
Leadwright's assistants claim tasks in the WebUI task list and must run them as
interactive Claude Code sessions inside Leadwright's guard. Until now the WebUI never
started Claude itself (CLAUDE.md rules 1, 17, 19): the browser typed a command into a
shell pty. The spike (WU S, PR #642) and its doubt review showed a server-typed shell
command would put the task text through cmd's parser, and that the shell-creating
spawn sites would race the start.

## Decision
1. `POST /api/external/tasks/:id/start-in-terminal` (`server/src/external/assistant-start/`)
   runs Leadwright's `task-launch-spec`, checks every field, and spawns `claude.exe`
   (never a `.cmd` shim) as the pty's own program with an argv array. Callers:
   Leadwright's daemon token, or the operator's page behind the org write guard and
   the operator-route guard on the CORS policy object.
2. The WebUI owns an assistant task's pty: `PtyManager` refuses a SHELL pty for it
   (create gate, fail closed when Leadwright's state is unusable), the ordinary launch
   refuses it with 409.
3. Narrow exception to CLAUDE.md rules 1, 17 and 19, written into those rules.
4. CLI client: the daemon config the child will load must agree with the WebUI's leads
   folder and task list; a success reply must be for the command asked.

## Residual risk accepted (operator decision 2026-11-30, brief 2b.4)
- Bash stays allowed in assistant card tasks.
- Web tools (WebFetch, WebSearch) are always on: prompt injection from fetched
  content and exfiltration through the web tools or Bash are accepted.
- The permission mode is `default` (the spike disproved `dontAsk`): Claude Code's own
  permission prompts can appear in an assistant session, including one the daemon
  started with nobody watching; the session then waits in the task's terminal until
  the operator answers (liveness "waiting for you" is WU 4A2).
- A same-user local process can read `daemon.token` or forge the browser headers; the
  guards stop browsers and other users, not the operator's own account.
- Plain-http Tailscale stays refused (no `Sec-Fetch-Site`): OPEN operator decision.

## Consequences
- An assistant's task has no shell terminal until its start; a browser attaching
  first sees the replay only. After Claude Code exits the task again has no pty and
  only the start route (which refuses an existing transcript) can create one; resume
  is WU 4A2 / brief 4b.
- Two CLI spawns per start (contract, launch spec).
- The WebUI reads Claude Code's `~/.claude.json` trust record (isolated in
  `folder-trust.ts`; a format change refuses, never starts untrusted).

## Rejected alternatives
- Shell pty plus a server-typed command after the prompt-quiet rule (free text through
  cmd's parser).
- The gate at each of the three spawn sites (three copies of one rule).
- Stripping `LEADWRIGHT_DAEMON_CONFIG` and passing `--config` (the secret lookup follows
  the same variable; two discoveries could disagree).
- The daemon-token path only, browser path later (architecture-internal review): the
  unit spec requires both; the browser path carries the open Tailscale decision as a
  refusal, which fails safe.

## Further residual risk (named by the plan review)
- `pluginDirs` must exist and be folders, but are not held to a root: a plugin folder can
  carry hooks and commands. Leadwright resolves them under its configured `skillRoots`;
  the WebUI trusts that answer. The settings file's CONTENT is likewise Leadwright's
  (only its location is checked), and it can change between the check and Claude
  reading it (same-user threat model, accepted).
- The session env drops every credential-shaped server variable (`*SECRET`, `*TOKEN`,
  `*PASSWORD`, `*API_KEY`, `*ACCESS_KEY`, `*PRIVATE_KEY`, `*CREDENTIAL(S)`) except Claude
  Code's own login variables; anything else the server env carries is inherited.
- Two WebUI servers sharing one `sdk-sessions.json` could each start the same task in
  the CLI round trip (the in-flight lock is per process). Out of scope; one server per
  machine is the supported setup.
- Refused daemon-token calls are logged to the server console, not to the bounded audit.

## Internal Architecture Review (architecture-internal-reviewer, opus)
Verdict approve. Findings and disposition:
| Severity | Finding | Disposition |
|---|---|---|
| medium | prompt-quiet move only serves option B | accepted: not moved (iterate spec, Design Notes) |
| medium | a `claude.cmd` shim brings cmd.exe back | accepted-and-fixed: only `claude.exe` on Windows, tested |
| medium | browser path carries the open Tailscale decision | rejected-with-reason: the unit spec requires both callers; the browser path refuses plain-http Tailscale (fails safe) |
| medium | ownership needs a cheap local fail-closed signal | accepted-and-fixed: local task fields + leadwright.json, broken state refuses a shell |
| medium | trust/skill checks tie the WebUI to Claude internals | partly: skill resolution stays Leadwright's; trust read isolated in `folder-trust.ts`, unknown refuses |
| low | dead pty after claude exits | accepted: replay-only attach; resume is 4A2 (carried over) |
| low | forgeable local headers | accepted: residual risk above |
| low | who answers permission prompts in a daemon-started session | accepted: residual risk above |

## Internal Plan Review (opus-plan-reviewer, opus)
| Severity | Finding | Disposition |
|---|---|---|
| high | create gate reads the stale in-memory row | accepted-and-fixed: `task-claim-on-disk.ts` (size+mtime cache), `wiring.test.ts` |
| high | a shell opened before the claim blocks the start | accepted-and-fixed: distinct 409 `shell_terminal_open` with the instruction to close it; never killed (it is the operator's) |
| medium | `LEADWRIGHT_CONFIG` / `LEADWRIGHT_CLI` unchecked | accepted-and-fixed: must equal the config the WebUI's call loaded and `<checkout>/bin/leadwright.mjs` |
| medium | `pluginDirs` unrestricted | rejected-with-reason: residual risk above (the roots are Leadwright's config) |
| medium | env = server env minus one secret | accepted-and-fixed: credential-shaped names stripped |
| medium | persist failure after spawn answers 500 | accepted-and-fixed: `stateSaved: false`, session kept |
| low | two servers can double-start | out of scope (above) |
| low | trust checked on the plain path only; `claimedBy` joined unchecked | accepted-and-fixed: plain and real path, id checked first |
| low | settings content not checked | accepted: residual risk above |
| low | token refusals not audited | rejected-with-reason: console log; the audit file is the browser guard's |
| low | `allowedTools` not a subset of `tools` | rejected-with-reason: Leadwright's allow list carries `Agent` beside `Task` by design |
| low | error bodies carry paths | accepted-and-fixed: `launch_spec_refused` without the problem text |

## External-Plan-Review-Findings (codex leg; glm unavailable)
| Severity | Finding | Disposition |
|---|---|---|
| high | merged contract unverified | rejected-with-reason: named in the iterate spec's Contract table (LW origin/main 1eb60d0 / d00ce24) |
| high | wildcard Origin / plain-http Tailscale | partly: wildcard mode logs at startup (B2 rule); Tailscale stays an open operator decision |
| high | duplicate / partial start | accepted-and-fixed: per-task in-flight lock, claim re-read, `stateSaved` |
| medium | legacy tasks and existing ptys | accepted-and-fixed: classification by claim + leadwright.json, `shell_terminal_open` |
| medium | inherited env secrets | accepted-and-fixed: credential-shaped names stripped |
| medium | argv test vs transcript | accepted: the expected first message is `firstPromptLine`; the live proof is 4A3's |

## Architecture Review (external)
codex leg `approve` ("Choose A"; no findings), glm leg unavailable (not a reject).

## Self-Review
1. Spec Compliance — pass: every unit AC (as rewritten by the spike) and the eight frozen ACs map to a test; prompt-quiet move recorded as moot.
2. Error Handling — pass: every refusal returns before a pty exists; a spawn failure maps to 409/500; a failed save after the start is reported, not fatal.
3. Security Basics — pass: no body read, token timing-safe and re-read, guards on the CORS policy object, argv without a shell, credentials stripped, no secret in responses; the only path in a response is the leads folder in the `folder_untrusted` hint the operator needs (doubt review).
4. Test Quality — pass: real guards and real launch-spec check in the route test, node-pty's own argsToCommandLine in the argv round trip, temp folders only.
5. Performance Basics — pass: the gate costs a stat per attach (parse only when sdk-sessions.json changed); two CLI spawns per start.
6. Naming & Structure — pass: one folder `external/assistant-start/`, every new file under 300 lines; grandfathered files not grown (pty-manager 1329, ws-upgrade-handler 733, index 958).
7. Affected Boundaries — pass: producers/consumers listed in the iterate spec; round trips probed (argv through node-pty to a CommandLineToArgvW parser; daemon config discovery; sdk-sessions.json fields through validateExternalTask).

## External-Code-Review-Findings (codex leg; glm unavailable)
| Severity | Finding | Disposition |
|---|---|---|
| high | browser path never reads or passes the operator secret | rejected-with-reason: Leadwright origin/main `daemon/leadwright-cli.ts` `runTaskLaunchSpec` accepts only `--webui-checkout` and `--config` and refuses any other flag, `--stdin` included, as `usage`; `task-launch-spec` takes no operator secret. The browser path is authorised by the guards; the unit text's "with the operator secret" has no counterpart in the contract (gap recorded in the iterate spec) |
| medium | route mounted with the Tailscale decision open | rejected-with-reason: the orchestrator's instruction is to keep the rule and document it; plain-http Tailscale is refused (fails safe) and stays an OPEN operator decision |
| medium | argv test cannot prove the transcript, kill-tree, digit checks | accepted: carried over to 4A3's live gate |
| low | no test sends a conflicting body | accepted-and-fixed: `start-route.test.ts` "ignores a request body ..." |

## Confidence Calibration
| Probe | Result |
|---|---|
| 1. Real ConPTY argv round trip: `@lydell/node-pty` spawns `node.exe` (a real MSVCRT-argv executable, standing in for `claude.exe`) with three argv sets — the task text with `% & \| ^ " < >` and a trailing backslash, an escaped quote, `%USERPROFILE%`, a spaced argument, an empty argument, `trailing\`, non-ASCII — and the child writes `process.argv` to a file | no finding: all three sets arrived byte for byte |
| 2. Gate cost on the operator's real `sdk-sessions.json` (2.6 MB, read only): `createTaskClaimOnDisk` cold and warm | no finding: 12.9 ms first parse, 0.011 ms per later call (stat only) |

Asymptote reached: two consecutive no-finding probes. Not probed (carried to 4A3's live gate, never CI): a real `claude.exe` writing the transcript's first user message; kill-tree of the claude pty; a digit answer; the trust dialog absent under a trusted `<leadsRoot>`; a real Leadwright `task-launch-spec` round trip (the reply shape is pinned by the vendored contract and LW 4C's own tests).

## Stage-2 Code Review (code-reviewer, opus) — PASS, 7 low
| Finding | Disposition |
|---|---|
| WS upgrade asks the gate twice; a refusal from `spawn` after a claim landed in between rejects the upgrade as an error | rejected-with-reason: the two reads are in one synchronous tick (only another process can change the file between them); the result fails closed (no shell, the client reconnects into replay-only); `ws-upgrade-handler.ts` has 2 lines left under its baseline |
| start route does not refuse a done task | accepted-and-fixed: 409 `launch_invalid_state`, as the ordinary launch |
| a broken state answers the ordinary launch with `assistant_task_uses_start_route` | accepted-and-fixed: `launchRefusal` returns `leadwright_state_unusable` for that case |
| config-agreement refusal not logged | accepted-and-fixed |
| `WEBUI_CHECKOUT` comment says two levels | accepted-and-fixed |
| `sdk-sessions.json` path built in two places | rejected-with-reason: both are `<registryDir>/sdk-sessions.json` (`index.ts` builds the store from the same `config.registryDir`); threading it through costs a line in the baselined `index.ts` |
| import order in `start-route.ts` | accepted-and-fixed |

## Stage-3 Doubt Review (doubt-reviewer, opus) — advisory, 1 medium + 3 low
| Doubt | Disposition |
|---|---|
| medium: `sessionName` strips leading dashes once (`- --x` -> `--x`) | accepted-and-fixed: `/^[-\s]+/`, test for `- --dangerously-skip-permissions` |
| low: a transient read error of `sdk-sessions.json` falls back to the stale row | accepted-and-fixed: one retry, then no shell while Leadwright is set up |
| low: a relative `LEADWRIGHT_DAEMON_CONFIG` inherited by the session resolves against another cwd | accepted-and-fixed: the session gets the checked config's absolute path, or none |
| low: paths in error bodies | accepted-and-fixed for `task_cwd_unusable` (server log only); `folder_untrusted` keeps the leads folder on purpose — it is the operator's instruction. Self-Review item 3 reads: no secret in responses; paths only in that operator hint |

Also found at F0: the client's A18 fence read the shell whitelist from `pty-manager.ts`, which the first refactor commit moved to `shell-kind.ts`; the fence now reads `shell-kind.ts` and pins the one `claudeArgs` exception.

## CI repair after the PR opened (orchestrator, 2026-12-01)
| Finding | Disposition |
|---|---|
| 9 start-route tests 409 on ubuntu | fixed: the tests used `C:/...` paths, which are relative on POSIX, so the launch-spec check refused them (`not an absolute path`); fixtures now build absolute temp paths. Production code already decides by `path.isAbsolute`, correct on both platforms |
| CodeQL js/clear-text-logging (cli-http x2, start-route) | fixed: config disagreement and transport failures carry a code (`leads_root_differs`, `task_list_differs`, `daemon_config_unreadable`; `not_run`, `no_json_reply`, ...); only the code is logged. Accepted cost: stderr of a failed CLI call is no longer in the server log; run the CLI by hand to see it |
| CodeQL js/file-system-race (claim reader, audit rotation) | fixed: open once, size and mtime from `fstat` on that descriptor, read or write through it |
| Semgrep spawn-shell-true (`shell: exe.file`) | fixed by an API change, no suppression: `PtySpawnOpts` is either `{shell}` or `{claude: {program, args}}`; the start route no longer names claude.exe as a shell |
| carried: gate opens on an unreadable task list when leadwright.json is broken | fixed: a shell only when Leadwright is `absent` |
| carried: two failed reads make an ordinary task replay-only during Leadwright's rename | fixed: the last list that parsed is used. Residual: a claim written in the same rename window as two failed reads is seen on the next attach |
| CodeQL js/file-system-race (rotation, second round: fstat then rename by path) | fixed: the sink counts the bytes it wrote and never asks the file system for a size. Its first write moves the previous run's file to `.1` (ENOENT ignored), then it renames at `maxBytes` by its own count. Bound unchanged (two files of at most `maxBytes` plus a line). Cost: every server start drops the `.1` before the previous run's file. A failed rename or write throws (503) and is retried on the next call |
