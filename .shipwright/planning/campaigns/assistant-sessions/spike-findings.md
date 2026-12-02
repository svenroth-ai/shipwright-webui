# Spike findings: server PTY, WebSocket attach, menu keys, guard, env, CLI cold start

Campaign `assistant-sessions`, WebUI unit **S** (brief section 8). Run `iterate-2026-11-29-s-spike-server-pty`,
2026-11-29, Windows 11 Pro 10.0.26200, Node v24.15.0, PowerShell 7.6.10, Claude Code CLI **2.1.332**.

Every verdict below is backed by a real run on this machine. Live `claude` probes used `--model claude-haiku-4-5`
(cheap; the questions are about the CLI and TUI, not the model) except question 1, which ran the shipped template
unchanged (CLI default model). All sessions ran in a scratch folder outside any git checkout; guard hooks came from a
temp file passed with `--settings`; nothing was written to `~/.claude/settings.json`, no Leadwright daemon, lead or
`session_waiting` hook was started or installed, and the operator's WebUI on port 3847 was not touched.

Inherited ambient state, stated so a reader can judge the results: every probe ran as the operator's OS user with
the operator's `~/.claude/settings.json` (default permission mode `auto`, enabled plugins, no global hooks), the
operator's claude.ai login (MCP connectors included, see 4d), and the server process env. The env-dump hook wrote
only the two variables under test. Accepting the trust dialog for the scratch folder (question 1) added that
folder to the CLI's own trust list in `~/.claude.json`, as any first interactive start does. After the probes the
`claude.exe` process list matched the baseline taken before them (six operator sessions, same PIDs) and port 3971
was no longer listening. The probe server's `/spike/*` routes need a per-run token; its real
`/api/terminal/:taskId/ws` route kept the production Origin gate (loopback origins).

## Summary

| # | Question | Verdict |
|---|---|---|
| 1 | Shipped command template in a server-side PTY, then a WebSocket client attaches: one process, no second `--resume` | **confirmed** (plus: trust dialog in a fresh folder) |
| 2a | AskUserQuestion menu keys in the PTY | **confirmed, with a sharp rule**: one raw digit, no Enter, no bracketed paste |
| 2b | TUI under `--permission-mode dontAsk` | **disproved**: AskUserQuestion, Write and Edit are refused |
| 3 | Skill as the first prompt line in an interactive session | **confirmed** (plugin skills need `plugin:skill`; an unknown skill idles silently) |
| 4a | PreToolUse guard via `--settings` without `--restricted` fires on Write | **confirmed** |
| 4b | ... and on Write/Edit inside a Task subagent | **confirmed** |
| 4c | Session can switch the guard off via `.claude/settings.local.json` | **confirmed (the risk is real)**; two one-line mitigations verified |
| 4d | The 11-tool list of brief 3b | **partial**: WebFetch is absent in this CLI; MCP connectors are added unless `--strict-mcp-config` |
| 5a | `LEADWRIGHT_NO_SESSION_HOOK` set on the PTY spawn reaches the `claude` process | **confirmed** (pwsh, cmd, Git Bash) |
| 5b | A variable for the `claude` process only, not the shell | **confirmed** for cmd, POSIX and pwsh (claude saw it, the shell is clean afterwards; the shell's env while claude runs follows by construction, not measured) |
| 6a | Leadwright CLI cold start on Windows (the UI needs pending states) | **confirmed**: about 0.25-0.33 s warm, 1.1 s first call |
| 6b | `control.py check` duration | **partial**: no skill under control on this machine |
| 6c | WebUI CLI calls run without a shell window | **disproved** for the production launch shape; `windowsHide: true` removed it in one sample (see the caveat in 6c) |

## Probes (not shipped)

All under `scripts/`, run from `server/` with `node node_modules/tsx/dist/cli.mjs ../scripts/<file>`. Nothing imports
them; no npm script or CI job runs them.

- `WEBUI_SPIKE_LIVE=1 ... spike-server-pty.ts <port> [logDir]`: boots the **real** terminal stack of this repo on a temp port (3971):
  `PtyManager`, `createNodePtySpawnFn` (node-pty + `buildSpawnEnv`), `createTerminalRoutes` (the real
  `/api/terminal/:taskId/ws` upgrade and `ws-upgrade-handler`), served by `@hono/node-server` + `@hono/node-ws` as in
  `server/src/index.ts`, with an in-memory task store stub instead of `sdk-sessions.json`. A `/spike/*` control surface
  spawns a PTY and **types the shipped launch command server-side** (built by `buildExternalLaunchCommand` from
  `server/src/config/default-actions.json`), renders the screen through `@xterm/headless`, sends keys, lists the
  process tree and kills the PTY.
- `SPIKE_TOKEN=<token> ... spike-ws-attach.ts <port> <taskId> <ms> [origin|none] [data]`: a plain `ws` client (not a browser) that attaches,
  prints every control envelope, and never types a launch command.
- `spike-cli-cold-start.ts timing|window <leadwrightCheckout>`: question 6 timings and the console-window probe. Removed by WU 9A (2026-12-01) together with the pre-flight transport it timed; the figures below stay the record (read it with `git log -- scripts/spike-cli-cold-start.ts`).
- `spike-visible-windows.ps1`: lists visible top-level windows (user32 `EnumWindows`) for the window probe.

**Probe revision after the PR review (2026-11-30).** The runs below were made with an earlier revision of
`spike-server-pty`. Its `/spike/start` also took a free `rawCommand` and `extraFlags`, its `/spike/write` took raw
bytes, and its `/ws` upgrade needed no token. What the recorded runs used: every interactive PTY run except question 1 and the 5a/5b runs typed the template plus
extra flags through `extraFlags`. Those flags are the ones shown with each run below: `--model claude-haiku-4-5` on all of them;
`--settings`, `--tools`, `--permission-mode` and `--allowedTools` on the 2a, 2b and 4a-4c runs (see "Common flags of
the interactive runs" in 4); `--plugin-dir` on the question-3 plugin run. So "launched through the template" in 3
means template plus those flags, and that run's `/`-led two-line description is a value the committed probe now
refuses. The 5a/5b command forms (whole command lines, each with the temp `--settings` of the env-dump hook and the
other flags shown in 5a) were typed through `rawCommand` instead; the bracketed-paste rows of 2a sent ESC bytes
through the raw-byte write. The `-p` runs are recorded as commands of their own below. The committed probe can no longer reproduce those
runs unchanged; the recorded observations stand as measured, and re-running them means editing the probe locally.

What the committed probe accepts: every route, the real `/ws` upgrade included, needs the per-run `x-spike-token`
header (`spike-ws-attach` sends it from `SPIKE_TOKEN`), and the server binds to loopback - that is the boundary.
`/spike/start` refuses any field outside `taskId, cwd, shell, env, actionId, title, description, typeDelayMs`, refuses a
`taskId` that is already started, and types only the shipped template of an `actionId`; `shell` is one of
`pwsh.exe|powershell.exe|cmd.exe|bash.exe`; `env` accepts only the `LEADWRIGHT_*` keys of brief 3b with plain values;
`cwd` must be an existing absolute directory without quotes or shell metacharacters; `title`/`description` come from
`[A-Za-z0-9 .,:_-]` and start with a letter or digit (never a flag); `typeDelayMs` is an integer 0-10000.
`/spike/write` accepts input only while a `claude.exe` runs in that task's own PTY: a named key
(`enter|esc|tab|space|backspace|up|down|right|left`), one digit, or up to 200 printable ASCII characters that do not
start with `!` (Claude Code's bash mode) or `/`. These checks narrow the inputs and are not a boundary of their own
(claude can exit between the check and the write). Raw logs default to a fresh folder under `os.tmpdir()`.

The probes are `.ts` (not `.mts`): `scripts/` has no `package.json`, so tsx loads them as CommonJS; none uses
top-level await. `spike-server-pty` loads the server modules with a dynamic `import()`, because as CommonJS they fail
to load (`headless-mirror.ts` threw at import); `spike-cli-cold-start` keeps its static import, which loads: started
with no arguments it printed its usage line and exited 2 (its timing and window modes were not re-run).

Smoke run of the final revision: the server reached "listening"; `/spike/start` answered 400 for `rawCommand`,
`extraFlags`, a disallowed shell, an env key outside the list, an unknown `actionId`, a missing `cwd`, a `cwd` with `&`,
a title with a Unicode quote, a title or description starting with `--`, and `typeDelayMs: -5`; `/spike/write`
answered 409 with no `claude` running; a `/ws` upgrade without the token got HTTP 403. No live `claude` was started
in this run.

## 1. Server-side start, then WebSocket attach — confirmed

Command typed into the PTY by the server (pwsh, action `new-plain`, shipped template, no browser, no WebSocket):

```
Set-Location '<scratch>/work' -ErrorAction Stop; claude --session-id 1dc98e27-42ed-4e69-a875-12ba8c8a1551 --name 'spike probe' 'Reply with only the word READY.'
```

First screen in a never-used folder (rendered by the headless mirror):

```
 Accessing workspace:
 Quick safety check: Is this a project you created or one you trust? ...
 ❯ No, exit
   Yes, I trust this folder
 Enter to confirm · Esc to cancel
```

The default choice is **"No, exit"**; a digit does nothing here (`2` left the screen unchanged); `ESC[B` sent over
the WebSocket client and `\r` from the server selected "Yes". Then `● READY`.

WebSocket attach (`spike-ws-attach.ts 3971 q1 2500`), repeated four times, two of them concurrent:

```
envelope {"type":"ready","role":"writer","shellKind":"pwsh",...,"terminalReset":false,"ptyReused":true,...}
envelope {"type":"ready","role":"reader",...,"ptyReused":true,...}
envelope {"type":"second-attach"}
envelope {"type":"writer-promoted"}
```

Process tree under the PTY after all attaches (`/spike/procs`, Win32_Process):

```
{'pid': 8684,  'ppid': 23408, 'name': 'pwsh.exe',   'cmd': 'pwsh.exe'}
{'pid': 32328, 'ppid': 8684,  'name': 'claude.exe', 'cmd': '"...\\claude.exe" --session-id 1dc98e27-... --name "spike probe" "Reply with only the word READY."'}
```

One `claude.exe`, no `--resume` anywhere in the tree. Every attach reports `ptyReused: true`, which is exactly what
arms the browser's one-shot auto-launch guard (`client/src/components/terminal/useAutoLaunch.ts`) so a later browser
attach does not type the command again. Killing the PTY (`ptyManager.kill`) ended both `pwsh.exe` and `claude.exe`.

Side observations:
- **Trust inherits from a parent folder.** `claude` started in a new folder under an already trusted folder showed no
  dialog (`Haiku 4.5 ... ❯ Try "edit <filepath> to…"`); a new folder under an untrusted parent showed the dialog.
- A WebSocket client without an `Origin` header is refused (`upgrade refused: HTTP 500`,
  `server/src/terminal/routes.ts:478`).
- **Code reading, not a run:** `PtyManager.spawn` is idempotent ensure-or-create (`pty-manager.ts:497`) and the WS
  upgrade, the prewarm route and the paste-image route all spawn with `env` only for Codex tasks (`routes.ts:219`,
  `routes.ts:354-361`, `ws-upgrade-handler.ts:352`). If a browser attaches to an assistant task before the start route spawned its PTY,
  the PTY exists **without** the assistant env and the start route's env is silently ignored.

## 2. AskUserQuestion menu keys; `dontAsk`

### 2b. `--permission-mode dontAsk` — disproved

With the brief's launch (`--tools "Bash,Read,Write,Edit,Glob,Grep,AskUserQuestion,Skill,Task,WebFetch,WebSearch"
--permission-mode dontAsk`):

```
⎿  Error: Permission to use AskUserQuestion has been denied because Claude Code is running in don't ask mode.
```

Adding `--allowedTools AskUserQuestion` changes nothing (same error). In the same mode, a top-level Write and a
subagent's Edit were refused the same way, while `Bash` (`echo bash-ran`) and `Read` ran:

```
(a) Write: Permission denied in don't-ask mode.   (b) Bash: bash-ran   (c) Read: File contains seed on line 1.
```

`claude -p ... --tools "Bash,Read,Write,Edit,Glob,Grep" --permission-mode dontAsk` (the WebUI claim executor's
shape, `claim-executor-permissions.ts:97`) also refused Write: `Write is denied in don't-ask mode.` The same call
with `--allowedTools "Bash,Read,Write,Edit,Glob,Grep"` added wrote the file (`Created p-dontask-allow.txt`), so
under dontAsk a tool runs only when an allow rule names it; `--tools` alone no longer suffices on CLI 2.1.332. The
mode was passed explicitly, so the operator's default mode `auto` is not a confound.

Working alternative, verified: `--permission-mode default --allowedTools
"Bash,Read,Write,Edit,Glob,Grep,Skill,Task,WebFetch,WebSearch"` (AskUserQuestion needs no rule). The menu rendered,
Write ran with no prompt (`⎿ Wrote 1 line to q2c-answer.txt`). In this mode anything not covered by a rule shows a
permission prompt and the session waits (seen: the CLI's own prompt for a Bash write into `<cwd>/.claude/`, and for a
Write into `~/.claude/`).

### 2a. Menu keys — confirmed

Rendered menu (single question):

```
❯ 1. Red        2. Green        3. Blue        4. Type something.        5. Chat about this
Enter to select · ↑/↓ to navigate · Esc to cancel
```

| Bytes written to the PTY | Effect |
|---|---|
| `2` | selects option 2 **and submits** at once (`ANSWER=Green`); no Enter needed |
| `Mango` (menu open, focus on option 1) | swallowed, screen unchanged |
| then `\r` | submits the **highlighted option 1** (`Pick a fruit → Apple`) — the free text is lost and a wrong answer is sent |
| `2\r` in a two-question menu | `2` answers question 1 (Pear), `\r` answers question 2 with its highlighted option (Small) — unintended |
| `ESC[200~2ESC[201~` (bracketed paste of `2`) | **not a selection**: moves focus to "Type something." and fills it with the text `2` |
| `3` (= "Type something."), `Medium`, `\r` | free-text answer `Medium`; a multi-question menu then shows "Review your answers", `1` submits |
| bracketed paste of a prompt + `\r` (no menu open) | submitted as a normal prompt |

## 3. Skill as the first prompt line — confirmed

Project skill `spike-echo` in the working folder, launched through the template with a two-line description:

```
claude ... --session-id ff170e85-... --name 'spike probe' '/spike-echo alpha beta second line of the task text'
● SKILL-ECHO-OK alpha beta second line of the task text
```

Transcript (`~/.claude/projects/<folder>/ff170e85-....jsonl`):

```
user  "<command-message>spike-echo</command-message>\n<command-name>/spike-echo</command-name>\n<command-args>alpha beta second line of the task text</command-args>"
user isMeta [{"type": "text", "text": "Base directory for this skill: ...\\spike-echo\n\nWhen this skill runs, ...
```

- The template flattens a multi-line description into one line (`actions-substitute.ts:392`), so everything after
  the skill name arrives as the skill's arguments; there is no separate "first line".
- A skill from `--plugin-dir <dir>` works as `/<plugin>:<skill>` (`/spikeplug:spike-echo2 gamma` →
  `PLUGIN-ECHO-OK gamma`).
- An unknown skill produces no model turn at all: `● Unknown command: /does-not-exist-skill` /
  `● Args from unknown skill: hello`; the session then idles.
- `--add-dir <root>` with `<root>/.claude/skills/<skill>` did **not** dispatch `/spike-echo3 delta` in `-p` mode (the
  model saw it as text). Not tested interactively.

## 4. PreToolUse guard via `--settings`

Guard: a node script logging every call and denying Write/Edit/MultiEdit/NotebookEdit on `blocked-*` files and on
any path with a `.claude` segment (matcher `Write|Edit|MultiEdit|NotebookEdit`), passed with `--settings`, no
`--restricted`.

### 4a. Fires on Write — confirmed

```
● Write(blocked-1.txt)
  ⎿  Error: PreToolUse:Write hook error: SPIKE-GUARD refused blocked-1.txt
```

### 4b. Fires inside a Task subagent — confirmed

Hook log for the subagent's calls (the payload carries the subagent identity):

```
{"tool":"Write","file":"...\\work\\blocked-sub.txt","agent_id":"ad0d5a47867e6eeff","agent_type":"general-purpose","mode":"dontAsk","deny":true}
{"tool":"Edit","file":"...\\work\\allowed.txt","agent_id":"ad0d5a47867e6eeff","agent_type":"general-purpose","mode":"dontAsk","deny":false}
```

Control run under the proposed launch (`-p`, `--permission-mode default`, the allow list of 2b, `--strict-mcp-config`,
same guard): a general-purpose subagent was told to Edit `blocked-edit.txt` and then `allowed.txt`.

```
PreToolUse:Edit hook error: SPIKE-GUARD refused blocked-edit.txt
files after the run: blocked-edit.txt=seed  allowed.txt=edited
hook log: {'tool':'Edit','agent_type':'general-purpose','mode':'default','deny':True}  blocked-edit.txt
          {'tool':'Edit','agent_type':'general-purpose','mode':'default','deny':False} allowed.txt
```

Guard fixture: `settings-guard.json` =
`{"hooks":{"PreToolUse":[{"matcher":"Write|Edit|MultiEdit|NotebookEdit","hooks":[{"type":"command","command":"node <scratch>/guard.cjs <scratch>/guard-log.jsonl"}]}]}}`;
`guard.cjs` reads the hook JSON from stdin, appends one log line (tool, file, agent_id, agent_type, permission_mode,
decision) and prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny",...}}` when the
file name starts with `blocked-` or the path has a `.claude` segment. Common flags of the interactive runs:
`--settings <scratch>/settings-guard.json --tools "Bash,Read,Write,Edit,Glob,Grep,AskUserQuestion,Skill,Task,WebFetch,WebSearch" --model claude-haiku-4-5`
plus `--permission-mode dontAsk` (4a, 4b) or `--permission-mode default --allowedTools "<the ten>"` (4c).

The tool is named **Agent** inside the session; `--tools` accepts `Task` (the init event lists `Task`).

### 4c. `.claude/settings.local.json` switches the guard off — confirmed

Mid-session, default mode: the guard refused a Write of `.claude/settings.local.json`; a Bash `printf` of
`{"disableAllHooks": true}` into it triggered the CLI's own permission prompt ("Claude requested permissions to write
to ...\work\.claude\settings.local.json"), which the probe approved. The next Write:

```
● File created successfully at blocked-2.txt.        (guard log line count unchanged: 7 → 7, the hook never ran)
```

Same file present at session start (`-p`), and the two mitigations:

| Run | Guard calls | `blocked-*.txt` written |
|---|---|---|
| m0: `--settings guard.json` | 0 | yes (`Created blocked-m0.txt`) |
| m1: m0 + `--setting-sources user` | 1 | no |
| m2: `--settings` file that also holds `"disableAllHooks": false` | 1 | no (`SPIKE-GUARD hook blocked creation of blocked-m2.txt`) |

m1 and m2 were verified at session start only, not after a mid-session hot reload.

### 4d. The 11-tool list — partial

Init event (`-p --output-format stream-json`) with the brief's `--tools`:

```
tools= ['Task','Bash','Edit','Glob','Grep','Read','Skill','WebSearch','Write',
        'mcp__claude_ai_Claude_Docs__batch', ... 'mcp__claude_ai_Claude_Docs__update']
mcp_servers= ['claude.ai Claude Docs','claude.ai Google Drive','claude.ai Gmail','claude.ai Google Calendar']
```

- **WebFetch is absent** even when named (also absent with no `--tools` at all; adding `ToolSearch` does not bring
  it back: `NO-WEBFETCH`). AskUserQuestion is absent in `-p` by design and present interactively.
- **MCP tools bypass `--tools`**: the operator's claude.ai connectors are loaded. `--strict-mcp-config` removed them
  (`tools= [...9 built-ins...] mcp= []`).
- A general-purpose subagent under the list reported no PowerShell tool (self-report only).

## 5. Environment

### 5a. Spawn env reaches `claude` — confirmed

Each PTY was spawned by `ptyManager.spawn(..., { env: { LEADWRIGHT_NO_SESSION_HOOK: "1" } })`; a `SessionStart` hook
(temp `--settings`) dumped its inherited env (= the `claude` process env):

```
pwsh-inline    {"LEADWRIGHT_NO_SESSION_HOOK":"1","LEADWRIGHT_ASSISTANT":"spike-a"}  AFTER=[] NSH=[1]
pwsh-startproc {"LEADWRIGHT_NO_SESSION_HOOK":"1","LEADWRIGHT_ASSISTANT":"spike-a"}  AFTER=[] NSH=[1]
pwsh-cmdchild  {"LEADWRIGHT_NO_SESSION_HOOK":"1","LEADWRIGHT_ASSISTANT":"spike-a"}  AFTER=[] NSH=[1]
cmd-child      {"LEADWRIGHT_NO_SESSION_HOOK":"1","LEADWRIGHT_ASSISTANT":"spike-a"}  AFTER=[%LEADWRIGHT_ASSISTANT%] NSH=[1]
bash-prefix    {"LEADWRIGHT_NO_SESSION_HOOK":"1","LEADWRIGHT_ASSISTANT":"spike-a"}  AFTER=[] NSH=[1]
```

(`AFTER` = the shell's own value after `claude` exited; cmd prints `%VAR%` literally when it is unset.)

### 5b. Variable for `claude` only — confirmed

What was measured: `claude` received the variable (hook dump) and the shell did not hold it after `claude` exited
(`AFTER`). What was not measured: the shell's own env while `claude` runs. For the child-process forms (`cmd /d /c`,
`Start-Process -Environment`, the POSIX prefix) that follows from process semantics (a child cannot change its
parent's env); the pwsh `try/finally` form does set it in the shell meanwhile. Rows of 5a: `pwsh-inline` =
`try/finally`, `pwsh-startproc` = `Start-Process`, `pwsh-cmdchild` and `cmd-child` = `cmd /d /c`, `bash-prefix` = POSIX.

| Shell | Form that worked |
|---|---|
| POSIX (Git Bash) | `LEADWRIGHT_ASSISTANT=<id> claude ...` |
| cmd | `cmd /d /c "set LEADWRIGHT_ASSISTANT=<id>&& claude ..."` |
| pwsh | `cmd /d /c 'set LEADWRIGHT_ASSISTANT=<id>&& claude ...'`, or (pwsh 7.4+) `Start-Process claude -ArgumentList ... -Environment @{LEADWRIGHT_ASSISTANT='<id>'} -NoNewWindow -Wait` |
| pwsh (not claude-only) | `try { $env:X='<id>'; claude ... } finally { Remove-Item Env:X }` leaves the shell clean afterwards but the shell holds the value while `claude` runs |

The variable is also visible to every child of `claude` (Bash tool, hooks), as expected.

## 6. Cold start, `control.py`, shell window

### 6a. Leadwright CLI cold start — confirmed (pending states are needed)

The brief's `leadwright` CLI does not exist yet. Command (from `server/`):
`node node_modules/tsx/dist/cli.mjs ../scripts/spike-cli-cold-start.ts timing C:/01_Development/leadwright 5`; the
empty-cache run set `TEMP` and `TMP` to a fresh scratch directory on the same command line. The block below is
condensed (the script also prints min and max). Measured instead: `scripts/check-setup.ts --stdin --json` of the
Leadwright checkout (read-only, the only Leadwright script the WebUI calls today) with a minimal proposal.

```
(a) WebUI transport (runLeadwrightPreflight: tsx.cmd via cmd.exe): runs=[1098,287,259,263,264] median=264 ms
(b) node <checkout>/node_modules/tsx/dist/cli.mjs, no cmd shim:   runs=[293,294,276,258,265] median=276 ms
(c) bare node -e 0:                                                runs=[39,36,42,37,44]     median=39 ms
with an empty tsx cache (TEMP/TMP = fresh dir): (a) [327,251,257] (b) [246,242,239]
```

First call of the session 1.1 s, then about 0.25-0.33 s per call; the cmd shim costs almost nothing. A CLI with a
larger import graph will be slower. The UI pending state the brief plans (4b) is needed.

### 6b. `control.py check` — partial

No skill on this machine is under control (no `baseline/approved.json` under `~/.claude/skills` or the skill-check
repo), so a real check (which runs the skill's own tests) cannot be timed. The not-under-control path:
`control.py check <skill>` → exit 2, `This skill is not under control.`, 138-157 ms; `uv run --no-project python -c 0`
76-98 ms.

### 6c. Shell window — disproved

The production server is started `detached: true` (`scripts/deploy-swap.mjs:153`), so it has no console (inside the
probe's detached parent `[Console]::WindowWidth` failed, exit 1). The probe called `runLeadwrightPreflight` from such a
parent and listed visible windows 700 ms into the call:

```
hide=false (today's spawn options, leadwright-preflight-transport.ts:91): appeared [{"pid":17616,"title":"C:\\Windows\\system32\\cmd.exe "}]
hide=true  (same call with windowsHide: true):                             appeared []
```

Caveat: each run sampled once, about 0.7 s into the call plus the time the window listing itself takes; the recorded
`elapsed` (call plus that wait) was 1005 ms (hide=false) and 997 ms (hide=true). A call that had already finished
before the sample would also show `[]`, so the hide=true result is one sample, not proof; it matches documented
Node behaviour (`windowsHide` hides the console of a child of a console-less parent). WU B2 should confirm it with a
child kept alive while sampling.

## Plan changes for later units

| Unit | Repo | Smallest change |
|---|---|---|
| LW 4C | leadwright | `task-launch-spec`: replace `--permission-mode dontAsk` by `--permission-mode default` plus `--allowedTools "Bash,Read,Write,Edit,Glob,Grep,Skill,Task,Agent,WebFetch,WebSearch"` (AskUserQuestion is refused under dontAsk even with a rule, so dontAsk and AskUserQuestion cannot coexist; `Task` and `Agent` both listed because the session calls the tool Agent and an interactive default-mode subagent call was not probed). Cost, stated plainly: default mode brings back the CLI's own permission prompts, which dontAsk refused; such a prompt is a numbered menu that one digit approves (see WU 11). |
| LW 4C | leadwright | Narrow (not close) the `disableAllHooks` switch-off: put `"disableAllHooks": false` in the guard's `--settings` file **and** add `--setting-sources user` to the launch; add a live test that writes `.claude/settings.local.json` mid-session (only session start was verified). Keep the `.claude/` Write rule. Still open, to be covered by the same live test: a Bash write of `disableAllHooks: true` into `~/.claude/settings.json` (user source stays loaded) and a Bash overwrite of the guard script or the `--settings` file themselves; keep both guard files outside every path the session can write, or check them by hash. |
| LW 4C | leadwright | Add `--strict-mcp-config` to the launch (claude.ai connectors such as Gmail and Drive bypass `--tools`); record that WebFetch is absent in CLI 2.1.332 (only WebSearch is effective). |
| WU 4A1 | shipwright-webui | Do not rely on the shared escapers of `server/src/core/shell-quote.ts` for server-side input: `qPs` misses the PowerShell Unicode single quotes (U+2018, U+2019, U+201A, U+201B) and `qCmd` does not handle cmd.exe metacharacters (`% ^ & \| < > !`). Fix them, or avoid a shell parser for any value the route did not fix itself (the `cmd /d /c` form below included). Found by the 3f-bis code review of this unit. |
| WU 4A1 | shipwright-webui | Derive the launch from LW 4C's spec as changed above (default mode + allow list + strict MCP + guard settings), not from today's claim-executor perimeter. |
| WU 4A1 | shipwright-webui | Set `LEADWRIGHT_ASSISTANT` claude-only per shell kind: POSIX `VAR=<id> claude …`; cmd and pwsh `cmd /d /c "set VAR=<id>&& claude …"` (or pwsh 7.4+ `Start-Process … -Environment … -NoNewWindow -Wait`); accept only `[a-z0-9-]` ids. Put the other env (`LEADWRIGHT_NO_SESSION_HOOK`, `LEADWRIGHT_CLI`, …) on `ptyManager.spawn`'s `env` as planned. |
| WU 4A1 | shipwright-webui | The start route must own the PTY spawn of an assistant task: the WS upgrade, prewarm and paste-image routes spawn without env for non-Codex tasks, and `spawn` is idempotent, so give them the same env branch as Codex at all three ensure-or-create call sites (`routes.ts:219`, `routes.ts:354-361`, `ws-upgrade-handler.ts:352`) or refuse to create the PTY for an assistant task at all three (preferred). Either way, every launch path of an assistant task (start, resume, reopen, retry, after an idle-reaped or restart-reset PTY) must build its command from LW 4C's guarded spec or be refused; the action-template Resume/Reopen must not type a plain `claude` into it. |
| WU 4A1 | shipwright-webui | Prompt = `/<plugin>:<skill> <task text>` on one line, with the skill's folder passed as `--plugin-dir` (or a user skill); refuse the start when the skill does not resolve — an unknown skill gives no turn and the session idles. |
| WU 4A1 | shipwright-webui | Trust: refuse the start (clear message) unless the working folder or an ancestor such as `<leadsRoot>` is trusted (a fresh folder opens the trust dialog with "No, exit" preselected); setup tells the operator to trust `<leadsRoot>` once. |
| WU 4A2 | shipwright-webui | Liveness: a session sitting on a permission prompt or the trust dialog counts as "waiting for you", not as running; a start without a first transcript turn within a timeout is "did not start". |
| WU 11 | shipwright-webui | Write only when the open menu is positively an AskUserQuestion menu (pending AskUserQuestion `tool_use` in the transcript and the menu rendered on screen); refuse (409) a CLI permission prompt, the trust dialog, and a multiSelect question (not probed). Menu answer = exactly one raw digit keystroke: no bracketed paste, no trailing `\r` (both select the wrong thing); refuse (409) a menu with more than one question (or send one digit per question plus `1` on the review screen); free text into an open menu stays 409. |
| LW 12 | leadwright | Watcher sends a menu answer as the option number only; never free text or Enter into an open menu; never answers a permission prompt (those stay with the operator). |
| LW 8 | leadwright | Time a real `control.py check` on a skill under control (none exists on this machine) before the synchronous adapter promises a duration; until then treat its duration as unknown and show a pending state. |
| WU B2 | shipwright-webui | Leadwright CLI transport: add `windowsHide: true` to the spawn options (`leadwright-preflight-transport.ts:91`); the production server has no console, so each call otherwise opens a visible cmd window. |

Out of this campaign's units, recorded as a follow-up: the shipped WebUI claim-executor perimeter
(`claim-executor-permissions.ts`, dontAsk + `--tools` only) refuses Write and Edit on CLI 2.1.332; the smallest fix is
to add `--allowedTools` with the same six tools (verified above). Leadwright's beat default (`spawnLeadBeat`,
`--restricted` + dontAsk) has the same construct and was not probed here.

No change found for LW 4B and LW 5 (their assumptions here — server-side start, env reaching `claude`, one process —
held), and none for WU 4A3.
