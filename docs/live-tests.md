# Live tests (real `claude` process)

A few proofs cannot be made with a recording pty: they need a real Claude Code
process behind a real pty. Those tests are **gated**, listed in a manifest, and
never run in CI.

## The gate

| What | Where |
|---|---|
| The one environment variable | `SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1` |
| The list of gated files and what each proves | `scripts/live-test-manifest.ts` (`LIVE_TEST_FILES`, `LIVE_PROOFS`) |
| The run command (from `server/`) | `npm run test:live` (runs exactly the manifest's files, one at a time, with `server/vitest.live.config.ts`) |
| The guard test | `server/src/live-test-gate.test.ts` |

A gated test file is named `*.live.test.ts`, which `server/vitest.config.ts`
excludes: an ordinary `npm test` never collects it. It also defines
`function liveTestsRequested()` (true only when the variable is `1`) and wraps its
suite in `describe.skipIf(!liveTestsRequested())`, so running the file directly
without the variable starts nothing either.

`server/src/live-test-gate.test.ts` fails when

- a gated file is not in the manifest (or a listed file is missing or no longer gated),
- a proof names no requirement,
- any workflow under `.github/workflows/` sets the variable or runs `test:live`.

## Running them

Needs an authenticated `claude` CLI on `PATH` (on Windows `claude.exe`, or
`SHIPWRIGHT_CLAUDE_BIN`). Run them before a release and when the start route or
the pty launch changes, and keep the real output with the release notes:

```bash
cd server
npm run test:live
```

The tests keep their own files (leads folder, task list, plugin folder) in the OS
temp folder and remove them at the end; they never touch the real
`~/.claude/leads` or `~/.shipwright-webui`, never read `daemon.token` or the
operator secret, and never start the Leadwright daemon. The `claude` process runs
as the current OS user, so Claude Code keeps its own state (login, a transcript
folder for the temp working directory) in the real home, as for any other run of
`claude`.

## What the live suite covers today

- `start-route.live.test.ts`: a real assistant task started through
  `POST /api/external/tasks/:id/start-in-terminal` (temp port, temp task list,
  real `PtyManager`) reaches "pty alive"; a second start is refused; killing the
  pty makes liveness say `interrupted`.
- `answer-route.live.test.ts`: a real `claude` at the production terminal size
  opens a single-question AskUserQuestion menu; the test checks the picker on
  the headless mirror and the pending question in the real transcript, then the
  answer route (WU 11) writes one digit and the `tool_result` and the model's
  reply land. It also settles the answer contract's `knownGap`: if Claude Code
  journals the question only together with its answer, it fails with that
  finding, and every menu answer is refused `menu_open` until that changes.
- `chat-cli-contract.live.test.ts` (FR-01.86): the chat engine's contract with the
  installed CLI. A real `claude -p` child in an empty temp folder, driven through
  `chat-protocol.ts`, proves each fixed flag of the engine's argv is accepted, two
  turns in one process, a permission request answered allow and deny,
  AskUserQuestion answered through `updatedInput`, plan approval (ExitPlanMode),
  interrupt, `set_permission_mode`, `set_model`, a slash command sent as the first
  user message, and exit on stdin EOF; each step is a named test. Run it after every
  Claude Code upgrade and before a release: `cd server && npm run test:live`
  (about a dozen short turns on the haiku model). The control subset of stream-json
  is not a documented CLI contract, so this is the only guard against upgrade
  drift; a failure names the step. To re-record the unit-test fixtures set
  `SHIPWRIGHT_CHAT_RECORD_FIXTURES=<dir>` (lines are sanitized: placeholder paths,
  synthetic UUIDs, trimmed text). When the installed CLI version changes and the
  run is green, raise `CHAT_VERIFIED_CLI` in `server/src/chat/chat-cli-version.ts`.
- `chat-cli-contract-take-back.live.test.ts` (FR-01.86): what taking a waiting message
  back rests on. A real child announces a sent message's uuid with `command_lifecycle`
  and replays it, `cancel_async_message` takes a waiting message back (it never runs),
  and a started one answers `cancelled: false`.
- `chat-commands.live.test.ts` (FR-01.86, unit 3b): the contract of the chat's slash
  command list. A real child in an empty temp folder: the `initialize` control request
  is answered with the command list (the folder's own command as `project`, the proven
  built-ins marked), `/context`, `/usage`, `/effort low` and `/mcp` end in a
  successful result without a model turn, `/compact` prints the compact boundary,
  `/clear` prints a reset line and a start line with a NEW session id, and the start
  line carries the pre-bound session id on a fresh start, a resume and a fork. The
  user's Claude settings file is hashed before and compared after. Only the compact and
  the clear exchange are recorded as fixtures; the `initialize` answer carries the
  operator's account and is never recorded or printed.
- `turn-step.live.test.ts` (FR-01.86): an unattended Shipwright step given the name of a project command with
  `allowed-tools` does not run it; skipped when no `claude` is installed.

Still to prove live (`PENDING_LIVE_PROOFS` in the manifest; carried-over items of the unit): `claude --resume
<uuid>` with the full perimeter, the `waiting_for_you` screen cues on a real
permission prompt and folder-trust dialog, when the transcript file first appears
(against the `did_not_start` rule), whether a hard-killed server leaves a
`claude.exe` behind, and the byte-exact first prompt for a task text with
`% & | ^ " < >`. Add each as a gated file, list it in the manifest with its
requirement, and it is covered by the same guard.

## The start contract

`server/src/contracts/start-in-terminal.contract.json` is the versioned contract
of the start route (route, auth, request, success answers, every refusal code,
the liveness states). Leadwright vendors it. `start-in-terminal.contract.test.ts`
runs the real route and fails when it drifts from the file.

`server/src/contracts/answer.contract.json` is the same for the watcher answer
route (`POST /api/external/tasks/:id/answer`, daemon token only): the request,
the bytes written, `writtenHash`, the two brakes, every refusal reason and the
known gaps. `answer.contract.test.ts` checks it against the real route.

## Phones over plain-http Tailscale

Browsers send `Sec-Fetch-Site` only to secure contexts (https, localhost), so a
phone on `http://<machine>.ts.net:5173` sends none. Operator routes (the start
route, the archived restore, the learning fold, approve, decline, confirm and
trust) therefore judge a request by its `Origin` when `Sec-Fetch-Site` is
absent: the `Origin` must be exactly one of the WebUI's own origins (scheme,
host and the real WebUI port: `PORT`, plus `VITE_PORT` only under `npm run dev`,
whose dev script passes the `--vite-dev` argument, on loopback, the Tailscale IP
and this machine's MagicDNS name, plus the portless `https://<machine>.ts.net`
of `tailscale serve`; or exactly a `WEBUI_TRUSTED_ORIGINS` entry). A page on
another port or another tailnet host is refused, and so is a request with
neither header. A `Sec-Fetch-Site` that is present must still be `same-origin`.
Switching trust on always needs `Sec-Fetch-Site: same-origin`, so it works over
https or localhost only. Recommended: `tailscale serve` (https on :443, proxying
to 127.0.0.1:3847) makes the browser send `Sec-Fetch-Site` itself. No release
containing WU 4A3 before the operator has run the live proof with a real phone
browser (over the https front; plain http is optional).

The https front is an own origin only under `SHIPWRIGHT_NETWORK_PROFILE=tailscale`
(with `SHIPWRIGHT_TAILSCALE_HTTPS=1` so the production start scripts run
`tailscale serve`), and the MagicDNS name is read once at boot. The live proof
therefore records, next to its result: the server's env for these variables
(`SHIPWRIGHT_NETWORK_PROFILE`, `SHIPWRIGHT_TAILSCALE_HTTPS`, `PORT`,
`VITE_PORT`, `WEBUI_TRUSTED_ORIGINS`, `HONO_HOST`), whether it ran under
`npm run dev` (`--vite-dev`) or as `node dist/index.js`, and the boot
log's `Trusted-Origin policy: ...` line, which lists the own origins operator
routes accept without `Sec-Fetch-Site` (and the warning line if the MagicDNS
name could not be read).
