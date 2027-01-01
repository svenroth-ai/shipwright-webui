# Shipwright Command Center — User Guide

A friendly walkthrough for Shipwright users who want **one Kanban board
across every Claude project**, without giving up the terminal
workflow they already love.

---

## Table of contents

1. [What is the Command Center?](#1-what-is-the-command-center)
2. [How Launch works — the architecture in plain English](#2-how-launch-works--the-architecture-in-plain-english)
3. [Recommended setup](#3-recommended-setup)
4. [Installation](#4-installation)
5. [Your first project — step by step](#5-your-first-project--step-by-step)
   - [5.4 Use it without Shipwright — where the data lives](#54-use-it-without-shipwright--where-the-data-lives)
6. [Daily workflow](#6-daily-workflow)
   - [6.11 Leadwright setup and daily use](leadwright-setup.md)
7. [Updating the Command Center](#7-updating-the-command-center)
8. [Autostart on Windows](#8-autostart-on-windows)
9. [Configuration](#9-configuration)
   - [9.1 Environment variables](#91-environment-variables)
   - [9.2 Parallel worktrees](#92-parallel-worktrees)
   - [9.3 Custom actions](#93-custom-actions)
     - [9.3.1 Installing or replacing the file](#931-installing-or-replacing-the-file)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. What is the Command Center?

Shipwright is the harness your AI follows. It keeps your project's
context **true** as it changes, re-checking every change against your
requirements, architecture, and decisions and blocking anything that
drops a requirement or reverses a past call. The **Command Center** is
where you watch that happen across every project at once.

You already use Shipwright from VS Code or the terminal. One project, one
Claude session, one chat. That works great until you have **two or
three projects running in parallel**, and now you're hunting between
windows: which project was the build phase done? Did Claude ask me a
question two hours ago in that other tab? Where was that test result?

The **Shipwright Command Center** is a small local web app that gives
you one place to see every Shipwright project at a glance:

- **Kanban board:** every task, every project, in columns (Backlog → In
  Progress → Done). One scroll, no tab-juggling.
- **Mission tab per task:** what Claude is doing right now, as a
  plain-language activity feed you can read like a running story — not
  a raw chat log.
- **Files & Terminal tab per task:** hit **Launch** and the pre-bound
  `claude` command auto-runs right there on the task page, alongside a
  live file tree. No copy-paste, no separate window to babysit.
- **Ship's Log per project:** a project's home page — logbook, current
  grade, and a scoped `/shipwright-iterate` launcher — one click away
  from the project list (see [§5.3](#53-youre-ready)).
- **Inbox:** every "Claude is asking permission for..." pinned in one
  list, regardless of which project. No more missed prompts in
  background terminals.
- **Triage:** pre-backlog findings from Shipwright's quality, security,
  and compliance hooks, collected per project. Promote the ones worth
  acting on into tasks; dismiss or snooze the rest (see [§6.8](#68-the-triage-tab)).
- **Diagnostics:** Claude CLI version, session count, watcher health,
  all on one page.
- **Custom actions:** you can wire your own slash skills (e.g. a
  personal `/content-orchestrator`) into the "+ New" menu (see [§9.3](#93-custom-actions)).

It's **optional**: every Shipwright skill works perfectly fine without
it. And the reverse holds too: the Command Center works **without
Shipwright** for plain Claude Code sessions — see [§5.4](#54-use-it-without-shipwright--where-the-data-lives). But once you have more than one Shipwright project running, the
Command Center stops being a luxury.

> **What it is not:** a replacement for VS Code or the terminal. The
> Command Center never spawns Claude itself, never edits your code, and
> never sees your file content. It's an observer with a really nice
> dashboard.

---

## 2. How Launch works — the architecture in plain English

When you hit **Launch** on a task, the Command Center generates a
command like:

```
claude --session-id <uuid> --name "Build: login redirect" /shipwright-build planning/03-login.md
```

The task detail page that opens contains an **embedded terminal pane**.
The command auto-runs there (no copy-paste step)
and the Command Center **watches** the resulting transcript file on
disk, updating the Kanban board live as Claude works.

**Why this design?**

- **No spawned Claude under the hood.** The embedded terminal hosts a
  shell (your `pwsh` / `bash` / `zsh`); your click on Launch is what
  authorizes the shell to start, and the Claude command runs inside that
  shell. The web server itself never spawns a Claude process, so
  architecture, plugin compatibility, and your CLI updates all stay
  exactly the same as if you ran the command yourself.
- **No CLI / SDK lock-in.** The Command Center doesn't depend on any
  specific Claude SDK version, IDE plugin, or RPC protocol. Anthropic
  ships a new CLI feature → you get it in the embedded terminal
  immediately, no Command Center update needed.
- **Multiple windows, multiple tabs.** Two browser tabs open? Both work.
  Refresh? Picks up where you left off. The Command Center is stateless
  on every read.

You'll see the same model in every action: **Save to Backlog** parks a
task without launching anything, **Launch** auto-runs the command in
the task's embedded terminal and opens the page.

---

## 3. Recommended setup

For the everyday flow you need **one** extra window next to your usual
editor: the Command Center browser tab:

| Window | What it does |
|---|---|
| **Command Center** (browser tab: `localhost:3847` normally, `localhost:5173` if you're running the dev servers from source) | Your status board *and* your terminal. Every task detail page has an embedded terminal pane where the Claude command auto-runs, so you watch the kanban board, follow the Mission activity feed, answer inbox prompts, and see Claude work, all without leaving the browser. |

Because the Command Center has its own embedded terminal, you do **not**
need a separate terminal app.

---

## 4. Installation

> If the words below feel too "command-line-y", don't worry: this is
> one command, and you copy-paste it. There's no scripting.

### What you need

- **Node.js 20 or newer:** the runtime the Command Center is built on.
  Download from <https://nodejs.org/>. After install, open a terminal
  and run `node --version`. It should print `v20.x.x` or higher.
- **Git:** used under the hood. <https://git-scm.com/>
- **Claude Code CLI 2.1.114 or newer:** the same one you use today.
  Check with `claude --version`.
- **Python 3.11 or newer, with [uv](https://docs.astral.sh/uv/):** the
  `/shipwright-*` plugin hooks run through `uv run`. A system Python is
  fine, and so is a Python that uv manages itself (`uv python install 3.11`).
  Check with `uv --version`.

The one command below checks all of this first and **stops** (with an
install hint per missing tool) if Claude Code, Python 3.11+ with uv, or
Git is missing: without them the plugins cannot install and the Command
Center would be empty. If you only want the Command Center board (no
`/shipwright-*` plugins), add `--webui-only`: that path needs just
Node.js, and Claude Code once you launch tasks. No databases, no Docker,
no system services either way.

### One command

Open a terminal (Warp, iTerm2, Windows Terminal, your VS Code terminal,
whatever) and run:

```bash
npx @svenroth-ai/shipwright@latest
```

This one command installs (and later updates) **both** the
`/shipwright-*` plugins and the Command Center: it verifies your
prerequisites, installs every plugin from the marketplace manifest
(and syncs the plugin cache so their hooks actually run), then boots
the Command Center on **:3847** and opens it in your browser — or, if
one is already running, attaches to it (swapping an older one in
place). Always include `@latest`: a bare `npx` can reuse a stale cached
copy.

Open <http://localhost:3847/> if it didn't open automatically, and
register your first project — see [Chapter 5](#5-your-first-project--step-by-step).

**Options:** `--plugins-only` (install/update the plugins, skip the
Command Center — use this if you only want the `/shipwright-*` slash
commands, not the dashboard), `--webui-only` (boot/attach the Command
Center, skip the plugin phase), `--no-open` (don't open the browser —
CI / headless), `--port <n>` (Command Center port, default `3847`, or
set `PORT`), `--version`/`-v`, `--help`/`-h`.

On Windows you can have the server start automatically on every login,
see [§8](#8-autostart-on-windows). That's the smoothest setup for daily use.

### From source (contributors, or an unpublished checkout)

Source builds and rebuilds require Node 20.19+, 22.12+ or 24+ (LTS recommended).

The repo is two independent workspaces with no root `package.json`.

```bash
git clone https://github.com/svenroth-ai/shipwright-webui.git
cd shipwright-webui
make install        # npm install in both server/ and client/
make build          # compiles server/dist + client/dist (1-2 min)
cd server && npm start
```

You'll see `Shipwright Command Center listening on
http://localhost:3847`. Open <http://localhost:3847/> in your browser.
That's the **whole** dashboard, no Vite / `make dev-client` needed.

> **No `make`?** (Common on Windows.) Run the npm scripts directly:
> `cd server && npm install && npm run build`, then
> `cd ../client && npm install && npm run build`, then
> `cd ../server && npm start`.

**Developing the Command Center's own code?** Run the two halves as
separate dev servers with hot-reload, in **two separate terminal
windows**:

**Terminal 1** (backend):

```bash
make dev-server
```

You'll see `Shipwright Command Center listening on
http://localhost:3847`. Leave it running.

**Terminal 2** (frontend):

```bash
make dev-client
```

You'll see `Local: http://localhost:5173/`. Leave this one running too.

Now open <http://localhost:5173/> in your browser; in dev mode you use
the Vite port (`5173`), which proxies `/api` to the backend on `3847`.

> **Want it to start automatically on login (Windows)?** See [§8](#8-autostart-on-windows).

---

## 5. Your first project — step by step

You've got the Command Center open in your browser (`:3847` normally,
`:5173` if you're running the dev servers from source). Time to
register a Shipwright project.

### 5.1 Open the Projects page

Click **Projects** in the left sidebar. You'll see an empty list and a
**Create Project** button at the top.

### 5.2 Run the wizard

Click **Create Project**. It opens a **door picker**: "What do you want
to do?" with three choices, plus a "Register a project manually…"
escape hatch for a classic form (name, path, stack profile, plugin
directories) if you'd rather skip the guided flow.

- **Build something new** — a fresh project. Answers four plain-language
  questions (describe it, who's it for, does it need to remember
  things, where should it run) and derives a stack profile from them —
  you never pick `supabase-nextjs` or `vite-hono` by name. A plan card
  then shows the 7 pipeline phases you're about to run and asks for a
  project **name** and the **folder** to create it in; **Go — build it**
  hands your answers to `/shipwright-run` as a brief.
- **Bring Shipwright to an existing repo** — point it at a local folder.
  It walks the same question-and-plan shape and previews what
  `/shipwright-adopt` would find and write (the preview is a
  representative sample, not a live scan of your repo yet — the real
  scan happens once you launch); confirming hands off to
  `/shipwright-adopt` as a task.
- **Grade your repo** — a read-only Control Grade (A–F) for a repo,
  local or remote, with no commitment to register it at all. Same
  engine as `/shipwright-grade` run from the terminal, surfaced here as
  a guided flow, about 60 seconds, no account needed.

A **readiness gate** checks your environment first (Claude CLI,
Shipwright plugins, plugin cache, `uv`, Python, git) and holds back
**all three doors together** if something's missing — it is not a
per-door check, so it won't tell you *which* door is affected, only
that setup needs attention.

### 5.3 You're ready

Once you launch, the project is registered and its first task starts
running — you'll land on the task detail page, and the project now
shows up wherever projects are listed (the Projects page, the Kanban
board's project picker). You can register more projects right away; the
Command Center watches all of them in parallel.

> Back on the **Projects** page later, clicking a project's card opens
> that project's **Ship's Log** — its home page, with a logbook, its
> current grade, and a scoped `/shipwright-iterate` launcher — not the
> Kanban board directly. The gear icon in the card's footer opens the
> Settings dialog (rename, color); the trash icon removes the project
> from the registry without touching files on disk.

### 5.4 Use it without Shipwright — where the data lives

You do **not** need Shipwright to use the Command Center. A project gets the
board, the live transcript, the embedded terminal and Launch / Resume with no
Shipwright plugin installed; the launch command carries no `--plugin-dir`
unless you add one yourself.

**Set it up**

1. Start just the Command Center: `npx @svenroth-ai/shipwright@latest --webui-only`
   (or, from a clone, `npm install` and `npm run dev` in `server/` and
   `client/` — neither installs plugins).
2. **Projects → Create Project → Register a project manually…**
   (the readiness check that guards the three guided doors does not apply to
   manual registration). The folder is created if it does not exist.
3. Add tasks and click **Launch**.

**Where things are stored (default: not in your repo)**

| What | Where |
|---|---|
| Project list, tasks, settings | `~/.shipwright-webui/` |
| Per-project files (custom `actions.json`, pasted screenshots, the `.code-workspace` file) | `~/.shipwright-webui/projects/<project-id>/` |
| Terminal scrollback | `~/.shipwright-webui/terminal-scrollback/` |
| Claude's session transcripts | `~/.claude/projects/` (Claude's own location, unchanged) |

Set `SHIPWRIGHT_DATA_DIR` (see [§9.1](#91-environment-variables)) to move
the first three rows to another folder.

**Keep Web UI data in the repo (actions.json, screenshots …)**

The exception, off by default: a project with this box ticked (at
registration or in its **Settings** dialog) keeps the per-project files in
`<repo>/.shipwright-webui/` as before, e.g. to share a custom `actions.json`
with your team via git. Switching the box does not move files; a project
that still has files in the repo shows **Move to user folder** in its
Settings dialog, which copies, verifies and then removes them (it never
overwrites a file that already exists in your user folder). Existing
projects keep working unchanged: the Command Center reads the central
`actions.json` first and falls back to the one in the repo.

**Your repo stays editable.** There is no write protection: saving Markdown
from the file viewer, design feedback, triage and campaign actions work for
every project. Setting a project's autonomy only updates a
`shipwright_run_config.json` that already exists; it never creates one.

**Hide the Shipwright-only pages (Settings → Standalone view)**

Tick **Hide Triage and Ship's Log** to remove what only makes sense for
Shipwright projects: Triage disappears from the sidebar and the command
palette, and a project's Ship's Log is hidden — opening a project (project
card, command palette) takes you to the task board filtered to that project,
and `/triage` or a project's `/log` address redirects to the board. This is a
per-browser display preference, off by default and independent of where a
project's data lives.

**Good to know**

- A pasted image is saved in the central folder, so the path typed into the
  terminal points **outside** the repo. Claude may ask once for permission to
  read it. No `.gitignore` suggestion is shown for central projects.
- "Move to user folder" (and **Reset** of custom actions) delete the files from the repo; if `actions.json` is tracked in git, that shows up as a deletion to commit or discard. Ticking *Keep Web UI data in the repo* later keeps using an existing central `actions.json` until the repo has its own.
- Deleting a project does not remove its folder under
  `~/.shipwright-webui/projects/`.
- A task whose project cannot be resolved keeps the old paste location
  inside its working directory.
- The "+ New" menu still lists the `shipwright-*` actions; without the plugins
  they simply do nothing useful, plain tasks are what you want here.

---

## 6. Daily workflow

This is the loop you'll repeat for every change you ask Claude to make.

### 6.1 Start a task

On the Kanban board, find the controls in the **top-right of the Task
Board header**. The **+ New ▾** split-button opens a dropdown with the
three standard Shipwright modes:

- **New task:** a single Shipwright phase (e.g. just `/shipwright-test`).
- **New pipeline:** full SDLC, brief → deploy.
- **New iterate:** daily change on a finished project (the most common
  one after the first build).

Next to it sits a separate **Plain session** button, a chat session
without a Shipwright skill.

If you've added [custom actions](#93-custom-actions) for your own slash
skills, they show up in the dropdown too. A **Continue Pipeline** entry
appears when the active project has a multi-session pipeline run waiting
for the next phase; see [6.7](#67-multi-session-pipelines). In the **All
Projects** view the menus are project-first: you pick a project, then
that project's own actions.

Pick one. A modal opens.

### 6.2 Fill in the task

- **Title:** what you're doing in human words. The Command Center
  auto-detects which Shipwright phase fits ("fix login bug" → Build,
  "test the new endpoint" → Test, etc.). You can override.
- **Description:** optional. If filled, this becomes the **first
  prompt** Claude sees. Use it to drop the URL of the issue, the file
  paths, the exact error. The more context, the better Claude works.
- **Phase** (Task mode only): auto-picked from the title. Override if
  the auto-pick is wrong.
- **Autonomy** (Pipeline / Iterate): *Guided* (Claude asks before each
  major step) or *Autonomous* (Claude pushes through).

You'll see a **live command preview**: exactly what will run when you
click Launch.

### 6.3 Two buttons: Save to Backlog vs. Launch

- **Save to Backlog:** writes the task to the Kanban Backlog column.
  Nothing spawns, nothing runs. Pick this when you're planning ahead.
- **Launch:** marks the task as **In Progress**, opens the task detail
  page, and auto-runs the command in the embedded terminal pane there.

For now, click **Launch**.

### 6.4 Watch it run in the embedded terminal

The task detail page opens on a **Mission | Files & Terminal** switch at
the top. **Files & Terminal** holds the embedded terminal pane, already
focused on the project folder: the launch command auto-runs there, you'll
see the shell prompt, then `cd "<your project path>" && claude ...`, then
Claude's first output. A file tree sits alongside it so you can check
what changed without leaving the tab.

The terminal **auto-focuses** when you switch to the Files & Terminal tab, with no
extra click into the canvas before you start typing. On touchscreens, a
**one-finger drag** scrolls the buffer (xterm.js 6.x's virtualized
scrollbar listens to wheel events only, so this is a Command-Center
add-on); pinch / two-finger gestures are left to the browser.

**Selecting and copying text.** Drag with the mouse to select; the
selection is auto-copied to the OS clipboard on mouseup. Right-click
selects the word under the cursor; double-click selects a word,
triple-click selects a line. `Ctrl+C` (with a selection) and
`Ctrl+Insert` copy explicitly; `Ctrl+V` and `Shift+Insert` paste. When
the running program switches the terminal into mouse-tracking mode
(Claude's TUI does this whenever its picker is open), a small
`Maus-Modus aktiv — Shift+Drag zum Markieren` badge appears in the
top-right of the pane: that's your cue to hold **Shift while dragging**
to bypass mouse-tracking and get a normal selection back. Dismiss the
badge with the `✕` once you've seen it.

### 6.5 Watch the Mission tab

Switch to **Mission** and you get a plain-language **activity feed**
instead of a raw chat log: what Claude just did, narrated turn by turn,
grouped into cards rather than scrolled as messages. Updates live. You
don't need to switch back to the terminal to follow along.

If Claude asks a permission question (`Allow this tool?`), it shows up
in the **Inbox** in the left sidebar. One badge, one number, one
glance. You answer in the terminal as usual; the inbox updates.

### 6.6 Done

When Claude finishes, the task moves to **Done**. The Mission feed stays
available; go back any time to read it again.

> **Multi-project parallel:** repeat the loop for as many projects as
> you want. Each task gets its own browser tab, its own transcript, its
> own inbox slot. The Kanban board is your status overview.

### 6.7 Multi-session pipelines

When you run `/shipwright-run`, each SDLC phase runs in its own
terminal Claude session: the master writes a
`shipwright_run_config.json` at the project root, prints a launch card
for the first phase, and ends. For the lifecycle, state machine, and
recovery commands, see the [framework guide §4 *The Pipeline: Phase by
Phase*](https://github.com/svenroth-ai/shipwright/blob/main/docs/guide.md#4-the-pipeline-phase-by-phase).

The Command Center reads that file and renders a **Pipelines lane**
above the Kanban columns:

- One **Master TaskCard** per Run, labelled `Run-<short>` (e.g.
  `Run-a1b2`) with a status pill (`IN PROGRESS` / `COMPLETE` /
  `FAILED` / `NEEDS VALIDATION`).
- Inside the card, one row per `phase_task` with phase, optional split
  id, status pill, and the last 8 chars of the session UUID.
- Rows whose phase task has a webui shadow (i.e. you continued through
  the Command Center at least once) are **clickable**: they jump to
  the matching task detail page. Rows without a shadow stay plain text.

To advance the pipeline, you have two equivalent paths:

- **Master TaskCard → green Continue button** on the next
  `awaiting_launch` row. One click, no picker.
- **+ New ▾ → Continue Pipeline** opens a modal that lists every ready
  phase task. When the run uses splits and several branches are
  parallel-ready (`plan/01-core` AND `plan/02-ui-shell` both waiting),
  the modal shows a radio list so you pick which branch to launch
  first.

Both paths run the same flow: re-read run-config, look up (or create)
the matching webui shadow task, build the launch command for the
phase's pre-bound `--session-id`, and navigate to the new task detail
page. The command auto-runs in the embedded terminal there.

> Repeated clicks for the same phase task reuse the existing shadow:
> no duplicates appear in the Kanban.

If a phase fails, the Master TaskCard shows a red banner with a
copy-able `recover-phase-task` snippet for each failed task. For runs
that finish but leave non-terminal tasks behind (`needs_validation`),
the snippet uses `--force-status skipped`. For runs sitting in the same
state for over an hour with no `updated_at` movement, an amber "stale"
banner appears with the same recovery affordance.

If a project has no `shipwright_run_config.json`, or the file predates
schema v2 (i.e. an older Shipwright run), the Pipelines lane stays
hidden and the Kanban behaves exactly like before, with no functional
change for non-pipeline workflows.

### 6.8 The Triage tab

Not everything worth your attention is a task you filed. Several
Shipwright hooks (Phase-Quality, compliance, security, performance,
drift detection) surface *findings*: things worth a look before they
turn into real work. Instead of cluttering the Kanban backlog, they
land in a per-project file (`<project>/.shipwright/triage.jsonl`) and
the Command Center collects them on the **Triage** tab in the left
sidebar.

The sidebar carries a `Triage (N)` badge (orange, to set it apart from
the red Inbox badge) counting open findings across every registered
project. Open the tab and they're grouped by which hook produced them,
severity-sorted within each group.

Click a finding for a detail view. Hooks that produce a
**launchPayload** (the briefing the agent should start from) render it
as a copy-able code block at the top of the modal. Below the detail
sit four actions:

- **Fix now:** opens the New-Issue modal with the triage finding
  pre-populated (title, description, priority, domain), so launching
  the task is one extra click. `github-source` items route to a
  **new-task** with `phase=security` (the security skill takes over);
  every other source routes to **new-iterate** (the standard mini-SDLC
  for a small change). Use this when you've decided to act on the
  finding *now*.
- **Promote:** turns the finding into a real task in the Kanban
  Backlog, tagged with its source and severity and back-linked to the
  triage item. Use this when you want to schedule the finding for later
  instead of launching immediately. Promote is safe to retry: a
  half-finished promote reuses the same task instead of creating a
  duplicate.
- **Dismiss:** drops the finding. If the underlying issue is still
  there next time the hook runs, it re-appears as a fresh triage item.
- **Snooze:** hides the finding for now. Same re-surfacing behaviour as
  Dismiss; there's no timed wake-up, snooze just means "not now".

> A `github-source` item with no `launchPayload` shows the loud
> placeholder `[no launch payload — producer bug; please report]`
> instead of a silent fallback. That's a hook bug worth reporting;
> **Fix now** still works (the modal just opens without a pre-filled
> brief).

A project with no `.shipwright/triage.jsonl` simply contributes nothing
to the tab: nothing to set up, and nothing breaks if the file never
appears.

### 6.9 The Campaigns lane

Above the Kanban columns, beside the Pipelines lane, the Command Center
shows a **Campaigns lane** when a project has active Shipwright campaigns
(multi-iterate efforts planned under
`.shipwright/planning/iterate/campaigns/`). It's read-only: the
framework owns campaign state; the Command Center only surfaces it.

Each campaign card shows its slug, a **done/total** progress bar, and one
row per sub-iterate with a status glyph (`✓` done · `▶` in progress · `○`
pending). Cards are collapsible (collapsed by default) and the lane is
height-capped with its own scroll, so several open campaigns don't push
the board off-screen.

Two launch affordances per campaign:

- **Launch (Cx):** on the next pending sub-iterate, one click opens a
  task-detail terminal that auto-runs `/shipwright-iterate "<specPath>"`
  for that step. A confirm dialog appears only when the step previously
  failed/escalated or is plan-first.
- **Launch autonomous:** opens a terminal that auto-runs
  `/shipwright-iterate --campaign <slug> --autonomous` to drain the whole
  campaign, behind a confirm dialog that warns about risky steps. Only
  one autonomous run can attach at a time (a second attempt is blocked).

A finished campaign drops off the lane automatically once every step is
done. You can also **dismiss** a card by hand (and restore it later):
handy for a campaign whose planning dir is gitignored on a redeployed
instance, where completion can't be auto-detected. Campaign-umbrella
items in the [Triage tab](#68-the-triage-tab) carry a **Start Campaign**
button that activates the campaign and jumps you here.

### 6.10 Viewing and editing project files

A task detail page isn't only Mission and Terminal. Its **file browser**
(SmartViewer) opens any file under the project root: Markdown renders,
images and short video play inline, and diffs are syntax-highlighted.

Markdown files get an **Edit** button that opens a rich-text editor and
saves your changes back as Markdown. This is one of the few places the
Command Center writes into your *project* files; it's otherwise a
read-only observer. Saving shows a mandatory diff first and uses
optimistic concurrency: if the file changed on disk since you opened it,
you get a conflict prompt that keeps your edits instead of clobbering the
other change.

### 6.11 Leadwright setup and daily use

Open **Settings > Leadwright** on the host or over its private Tailscale HTTPS address. The [Leadwright setup and field guide](leadwright-setup.md)
explains initial setup, assistant permissions, budgets and reviewing observations.

---

## 7. Updating the Command Center

**If you installed via `npx` (the recommended path):** re-run the exact
same command, from anywhere, any time — safe to run even from inside
the Command Center's own embedded terminal:

```bash
npx @svenroth-ai/shipwright@latest
```

It updates the `/shipwright-*` plugins and swaps the running Command
Center in place: republishing a `@next` build makes it swap onto that
build automatically rather than reattaching to the stale server it
found running. There's no clone, no `make`, no `git pull` to remember.

**If you installed from source,** pull the latest code first:

```bash
git pull
make install        # only strictly needed when dependencies changed
```

Then restart the half you actually run; it depends on which path you
picked in [§4](#4-installation):

- **Production (`npm start`):** rebuild, then restart the server.
  ```bash
  make build
  cd server && npm start      # stop the old one with Ctrl+C first
  ```
  On **Windows** the bundled `scripts\start-server-production.ps1` does the
  rebuild + stop-old + start-fresh swap in one step. It first fetches the
  latest trusted WebUI main and fast-forwards a clean local main. If the
  update cannot complete safely, it stops before rebuilding. Local tracked
  changes, including a lockfile changed by a previous npm install, must be
  reviewed and resolved manually before retrying. It then
  repairs, as a best-effort step, a corrupted `~/.claude.json` (with a timestamped
  backup) so the restart can't leave your running Claude sessions broken (see
  [§10](#10-troubleshooting)). Re-running `scripts\install-windows.ps1`
  refreshes the autostart build too.

  On Windows, the production launcher also refreshes a running managed
  Leadwright daemon when its actual installed runtime differs from the newly
  selected runtime. It waits for the new WebUI listener and health check,
  requests a cooperative stop (waiting for the current sweep), then starts and
  confirms the selected runtime. A stopped, unconfigured or unmanaged daemon,
  an explicit Leadwright checkout, and an already current runtime are left
  alone. The native status cannot distinguish an unmanaged daemon from an
  otherwise unknown state, so this state is reported and no action is taken.
  If the runtime cannot be confirmed, or the stop/start times
  out, the WebUI remains available and the launcher reports the partial
  failure in `deploy-status.json` and `deploy-swap.log`. Check the daemon
  status in Org before using its Start or Stop control. A stop request can
  still finish after the timeout.

  On **macOS / Linux** the same one-step swap lives in its bash twin
  `scripts/start-server-production.sh` (identical rebuild + stop-old +
  start-fresh, and the same best-effort `~/.claude.json` heal). Run it with
  `bash scripts/start-server-production.sh`; stop the server with
  `bash scripts/stop-server.sh`.
- **Dev servers (`make dev-server` / `make dev-client`):** just stop
  both (Ctrl+C) and start them again. `tsx watch` and Vite run straight
  from source, so there's no build step.

> **Why the production build needs the rebuild:** the production server runs the
> compiled output in `server/dist` + `client/dist`. A `git pull` alone
> updates the source but not those build artefacts, so a merged change
> stays invisible until you run `make build`. (The dev servers run from
> source and don't have this gap.)

If you have [custom actions](#93-custom-actions), the Command Center
keeps working even if the schema drifts in a new version: it falls
back to defaults and shows you a small warning. You can fix the file at
your leisure.

---

## 8. Autostart on Windows

Want the Command Center server to start automatically every time you
log in? One PowerShell command:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
```

This:

1. Verifies Node.js is installed.
2. Installs all dependencies.
3. Builds the production version (faster startup, less memory).
4. Creates a hidden background launcher so the server starts silently
   on login (logs go to `~\.shipwright-webui\server.log`).
5. Adds a startup shortcut to your Windows **Startup** folder.

After your next login, the **full dashboard** is live at
<http://localhost:3847>: the production server serves the UI itself, so
you do **not** need Vite or `make dev-client`. Just open that one address
(a browser bookmark to it is the most convenient setup).

### Custom port

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Port 3848
```

### Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Uninstall
```

Removes the startup shortcut and the launcher. Your code is left
untouched.

### macOS / Linux

No first-party autostart helper. Wire `make dev-server` into launchd
(macOS) or systemd-user (Linux); the actual command is the same.
Under systemd set `KillMode=process`, so that a restart does not end a
running Shipwright 2.0 change.

---

## 9. Configuration

For most users the defaults are right. The variables below let you run
multiple Command Centers side by side, point at a custom stack-profile
folder, or wire your own slash skills into the menu.

### 9.1 Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3847` | Backend port. The frontend reads this so `/api` calls hit the right backend. |
| `VITE_PORT` | `5173` | Frontend port. Fails loud on collision (no silent half-start). |
| `SHIPWRIGHT_NETWORK_PROFILE` | _(unset → loopback)_ | **Recommended** for dev-server bind security. One flag steers BOTH Vite + Hono: `local` (only `127.0.0.1`, safe everywhere), `tailscale` (only the Tailscale IPv4, café-safe), `open` (all interfaces, startup warning emits; trusted networks only). Lowercase only. Read from `.env.local` since v0.9.x; see § 9.1.1 below. |
| `SHIPWRIGHT_TAILSCALE_IP` | _(unset → auto-detect)_ | Override the Tailscale-IPv4 auto-detection that `SHIPWRIGHT_NETWORK_PROFILE=tailscale` runs via `tailscale ip -4` (2-second timeout). Set this when `tailscale` CLI isn't on PATH or the host has multiple Tailscale interfaces. |
| `SHIPWRIGHT_TAILSCALE_HTTPS` | _(unset → off)_ | Set `1` to have the production start scripts run `tailscale serve --bg --https=443` after a successful deploy, so the WebUI is reachable at `https://<machine>.<tailnet>.ts.net` (a browser secure context → Ctrl+V / Shift+Insert paste works in the embedded terminal). Tailnet-only (never Funnel). Requires *HTTPS Certificates* enabled once in the Tailscale admin console (DNS tab). Optional `SHIPWRIGHT_TAILSCALE_HTTPS_PORT` (default `443`; `tailscale serve` replaces any existing serve config on that port, so pick another port if you serve something else). With it on, the Hono server binds loopback instead of the Tailscale IP (tailscaled cannot dial its own tailnet IP), so it is reachable only through the HTTPS URL — `http://<tailscale-ip>:3847` stops working. Production scripts only — not the Vite dev server. |
| `VITE_HOST` | _(unset)_ | **Legacy fine-grained override.** Bind the Vite dev server to a non-loopback interface. `true` = `0.0.0.0`; `<hostname-or-ip>` = a specific interface. Wins over `SHIPWRIGHT_NETWORK_PROFILE` when set. Prefer the profile flag above for new setups. |
| `HONO_HOST` | _(unset → loopback)_ | **Legacy fine-grained override.** Bind the Hono backend to a non-loopback interface. `true` = `::`; `<hostname-or-ip>` = a specific interface. Wins over `SHIPWRIGHT_NETWORK_PROFILE`. For typical Tailscale-from-phone you do **not** need this: Vite proxies `/api` to `localhost:3847`. Only set `HONO_HOST` if clients call the backend directly. |
| `SHIPWRIGHT_SW_KILL` | _(unset → off)_ | **Kill switch for the installed-app service worker.** Set `1` and restart the server: `/sw.js` then answers with a worker that deletes every `shipwright-precache-*` cache and unregisters itself, so the next visit of every browser runs without the worker (the page registers `/sw.js` on every visit, so the worker installs and removes itself each time while the switch stays on; unset it once the stragglers are clean). Unset it and restart to bring the normal worker back. **Rolling the app back:** the installed worker removes itself on its next activation or visit (a running worker asks at most every ten minutes; one the browser stopped while idle asks again on its next start) when `/sw.js` answers 404 or 410 or answers a page instead of a script. An answer that was redirected or did not come from `/sw.js` itself (a captive portal) never removes it, and a transient 404 removes it only until the next visit registers it again. So a revert to a build without the worker needs nothing more. A rollback to a server version from before the worker existed serves the HTML shell for `/sw.js`; that is also detected. Do not revert the server half (`sw-kill.ts` and the `/sw.js` branch of static delivery) while browsers may still hold the worker: keep it and set `SHIPWRIGHT_SW_KILL=1` for a while instead. Never set it on a development box; the worker only registers in a production build. Source: `server/src/core/sw-kill.ts`. |
| `WEBUI_TRUSTED_ORIGINS` | _(unset)_ | Comma-separated allowlist of `Origin` values the WS upgrade + HTTP CORS middleware accept. When unset, the policy follows `HONO_HOST`: loopback-only by default, "any non-empty Origin" when `HONO_HOST` is set. Use this to opt into multi-device access (e.g. `http://webui-host.tailnet.ts.net:5173`) while keeping the gate narrow. Boot log prints the resolved policy. |
| `SHIPWRIGHT_DATA_DIR` | _(unset → `~/.shipwright-webui`)_ | Folder for everything the Command Center stores itself: project list, tasks, settings, terminal scrollback and the per-project files ([§5.4](#54-use-it-without-shipwright--where-the-data-lives)). Claude's own transcripts under `~/.claude/projects/` are not affected. |
| `SHIPWRIGHT_PROFILES_DIR` | _(unset)_ | Override path to your stack-profile folder. Highest precedence. |
| `SHIPWRIGHT_MONOREPO_PATH` | _(unset)_ | If you're hacking on the shipwright repo and want live profile edits, point this at your shipwright checkout. The loader reads `<path>/shared/profiles`. |
| `SHIPWRIGHT_CLAUDE_BIN` | _(unset → auto-detect)_ | Absolute path to your `claude` executable. The Command Center normally finds it via `PATH` plus a list of known install locations; set this only when auto-detection fails: i.e. `/api/diagnostics` reports "Claude Code CLI not found" even though `claude --version` works in your shell. A path that doesn't exist is rejected loudly rather than silently ignored. |

Dev mode is a program argument, not an environment variable: the server's
`npm run dev` script runs `tsx watch ... src/index.ts --vite-dev`, which tells
the server that the Vite dev server is in front of it. Only then does
`VITE_PORT` count as one of the WebUI's own origins for operator routes reached
without `Sec-Fetch-Site` (plain http); a production server
(`node dist/index.js`, no `--vite-dev`) counts only `PORT`, so another app on
port 5173 is not treated as the WebUI. Because it is an argument, `.env.local`
cannot switch it on and child processes do not inherit it. An invalid `PORT` /
`VITE_PORT` falls back to its default there.

Profile resolution: `SHIPWRIGHT_PROFILES_DIR` →
`SHIPWRIGHT_MONOREPO_PATH/shared/profiles` → bundled `server/profiles/`.

> **Advanced tuning knobs.** A handful of rarely-needed terminal/session
> variables (e.g. `SHIPWRIGHT_TERMINAL_IDLE_TIMEOUT_MS` (idle-reap grace,
> default 12 h), `SHIPWRIGHT_TERMINAL_NO_FLICKER`, scrollback limits, and
> `SHIPWRIGHT_MAX_CONCURRENT`) are documented in `.env.example`. Most
> users never touch them; the table above covers everything you normally
> need.

#### 9.1.1 `SHIPWRIGHT_NETWORK_PROFILE` — one flag, three modes (recommended)

The simplest way to switch dev-server bind security per context. Edit
`.env.local` at the repo root (copy from `.env.example` if you don't
have one yet), pick a profile, restart both dev servers. Done. Both
halves read the same `.env.local` automatically (server via Node's
`--env-file-if-exists`; client via Vite's `loadEnv` with
`envDir: <repo-root>`).

```env
# .env.local — pick ONE
SHIPWRIGHT_NETWORK_PROFILE=local        # loopback only — safe everywhere (default)
SHIPWRIGHT_NETWORK_PROFILE=tailscale    # Tailscale interface only — café-safe + reachable
SHIPWRIGHT_NETWORK_PROFILE=open         # all interfaces — TRUSTED networks only
```

**`local`** binds both Vite (`:5173`) and Hono (`:3847`) to `127.0.0.1`.
Default behavior when the flag is unset. Only reachable from this host.

**`tailscale`** runs `tailscale ip -4` (2-second timeout) and binds both
halves to the resulting IPv4 (e.g. `100.64.0.1`). The Tailscale
mesh is authenticated + encrypted; only your paired devices reach
the address. The café / hotel WLAN interface is **not** exposed. If
auto-detection fails (CLI missing, daemon offline, multiple
interfaces), set `SHIPWRIGHT_TAILSCALE_IP=<your-ip>` explicitly. On
the local machine, access via `http://<tailscale-ip>:5173/`;
`localhost` won't work in this profile (intentional; you use the same
URL everywhere).

**`open`** binds both halves to `0.0.0.0`. ⚠️ **Only on trusted
networks** (home / office). The startup logs print:

```
[network-profile] WARNING: profile=open — server is exposed on
every interface; use only on trusted networks
```

The dev-server `/api` proxy follows the same bind decision: when
Hono is on Tailscale-IP, Vite proxies there; otherwise loopback.

**Precedence:** an explicit `VITE_HOST` / `HONO_HOST` (CLI prefix or
shell-export) wins over the profile. Useful for one-shot overrides;
for everyday use the profile flag in `.env.local` is enough.

**Switching networks:** edit `.env.local`, kill both dev servers, run
`npm run dev` again on each side. No shell environment to manage.

##### Legacy: `VITE_HOST` / `HONO_HOST` direct opt-in

The historical way to expose the dev server. Still supported (and
documented below) for fine-grained control (e.g. bind to a specific
LAN IP). For most users `SHIPWRIGHT_NETWORK_PROFILE` is enough.

#### Reaching the dev server from another device (Tailscale / LAN)

By default Vite binds to loopback only: the Command Center is
unreachable from your phone, tablet, or another desktop. To open it up
on a trusted network (for example over Tailscale MagicDNS like
`http://webui-host.tailnet.ts.net:5173`), opt in with `VITE_HOST`.

The exact syntax depends on your shell:

| Shell | One-shot (this run only) | Persistent (current session) |
|---|---|---|
| Bash / zsh / sh | `VITE_HOST=true npm run dev` | `export VITE_HOST=true` |
| PowerShell (Windows / pwsh) | `$env:VITE_HOST="true"; npm run dev` | `$env:VITE_HOST="true"` |
| cmd.exe | `set VITE_HOST=true && npm run dev` | `set VITE_HOST=true` |

To make it survive new shells on Windows without exposing yourself
in foreign Wi-Fi (café / hotel), set it persistently in User scope and
unset it before you travel:

```powershell
# Set:    [Environment]::SetEnvironmentVariable("VITE_HOST","true","User")
# Unset:  [Environment]::SetEnvironmentVariable("VITE_HOST",$null,"User")
```

`VITE_HOST=true` binds `0.0.0.0` (or `::` on dual-stack hosts) and
unblocks Vite 6's host-header check so MagicDNS hostnames stop
returning `Blocked request. This host is not allowed.`. To bind a
single interface instead, pass an address, e.g.
`VITE_HOST=100.64.0.1 npm run dev` (bash) or
`$env:VITE_HOST="webui-host.tailnet.ts.net"; npm run dev`
(PowerShell).

When the variable is honoured, `npm run dev`'s output gains a
`Network: http://<your-ip>:5173/` line (instead of the default
`Network: use --host to expose`). If you don't see that line, the env
var didn't reach the Vite process; check you're in a fresh shell that
inherits it.

The Hono backend on `3847` does **not** need to change for this flow:
Vite proxies `/api` to `localhost:3847` locally, so the backend stays on
loopback (its default since v0.8.4) and only the frontend port is
exposed. Keep `VITE_HOST` unset on untrusted networks (café, hotel);
the loopback default is the safe choice there.

##### Embedded terminal over Tailscale — Trusted-Origin gate (v0.8.4)

The WS upgrade for `/api/terminal/:taskId/ws` and the HTTP CORS
middleware both check the browser's `Origin` header against a
trusted-origin policy. By default, only `localhost / 127.0.0.1 / ::1`
origins are accepted, so a tab opened at
`http://webui-host.tailnet.ts.net:5173` would load the page (Vite
proxies `/api` same-origin) but the **embedded terminal stays mute**:
Vite forwards the browser's original Tailscale-MagicDNS Origin to the
WS upgrade, the gate rejects it, and no `ready` envelope ever arrives.

Two ways to widen:

1. **Implicit (simplest, follows `HONO_HOST` posture):** if `HONO_HOST`
   is set to anything non-empty, the gate accepts any non-empty
   Origin. Most users on Tailscale already set `VITE_HOST=true` for
   the page itself; setting `HONO_HOST=true` alongside is sufficient
   even if you don't actually call the backend directly: the WS gate
   keys off the env var, not the bind itself. Anonymous (`null` /
   missing) Origin is still rejected (curl / scripted callers fall
   outside the browser CORS contract regardless).

2. **Explicit allowlist (narrower, recommended on shared / untrusted
   networks):** set `WEBUI_TRUSTED_ORIGINS` to the comma-separated set
   of `<scheme>://<host>[:<port>]` values you actually use:

   ```powershell
   # PowerShell — persistent, User-scope:
   [Environment]::SetEnvironmentVariable(
     "WEBUI_TRUSTED_ORIGINS",
     "http://localhost:5173,http://webui-host.tailnet.ts.net:5173",
     "User"
   )
   ```

   ```bash
   # bash / zsh — current shell:
   export WEBUI_TRUSTED_ORIGINS="http://localhost:5173,http://webui-host.tailnet.ts.net:5173"
   ```

   The allowlist takes precedence over `HONO_HOST` (narrowest match
   wins). Each entry is compared as an exact string against the
   incoming Origin: no wildcards, no scheme rewriting; list every
   `host:port` you actually use.

The boot log confirms the resolved policy on every server start, e.g.
`Trusted-Origin policy: HONO_HOST=true → any non-empty Origin
accepted (set WEBUI_TRUSTED_ORIGINS to narrow)` or `Trusted-Origin
policy: WEBUI_TRUSTED_ORIGINS allowlist (2 entries):
http://localhost:5173, http://webui-host.tailnet.ts.net:5173`.
If you see `loopback-only` and your terminal is mute over Tailscale,
that's the gate; widen via one of the env vars above.

#### Reaching the backend directly (rare; bypass Vite proxy)

Almost no one needs this. The 99% workflow keeps the backend on
loopback and reaches it through Vite's `/api` proxy on `5173`. But if
you're running an external client (a custom dashboard, a curl-based
smoke check from another box, an integration test driver) that can't
go through Vite, opt in with `HONO_HOST`:

```powershell
$env:HONO_HOST="true"; cd server; npm run dev
```

Same shell-syntax matrix as `VITE_HOST` (bash `HONO_HOST=true npm run
dev`, cmd.exe `set HONO_HOST=true && npm run dev`,
PowerShell-persistent `[Environment]::SetEnvironmentVariable("HONO_HOST","true","User")`).
The startup line confirms the bind: `listening on http://...:3847
(bind=...)`: `bind=127.0.0.1` is loopback, `bind=::` is all
interfaces.

> **Breaking change vs. v0.8.3 and earlier.** Before v0.8.4 the backend
> bound to `::` (all interfaces) implicitly because `serve()` was
> called without `hostname`. If your workflow relied on hitting
> `http://<this-machine>:3847/api/...` from another device, set
> `HONO_HOST=true` to restore it. The Vite-proxy flow is unaffected.

Refresh the bundled snapshot any time:

```bash
make sync-profiles
```

### 9.2 Parallel worktrees

If you want a second Command Center on the same machine (for example,
one for stable use, one for testing a new branch), override both ports:

```bash
PORT=3848 VITE_PORT=5174 make dev-server
PORT=3848 VITE_PORT=5174 make dev-client
```

Port collisions fail loud: neither half will silently bind to a wrong
port and confuse you later.

### 9.3 Custom actions

The **+ New ▾** menu reads its entries from a per-project catalog. By
default that catalog is the bundled
[`server/src/config/default-actions.json`](../server/src/config/default-actions.json),
which exposes the four standard Shipwright modes (`new-task`,
`new-pipeline`, `new-iterate`, `new-plain`).

To add your own buttons (for example a `/content-orchestrator` skill
you've built globally in `~/.claude/skills/`), install a file at
`<project.path>/.shipwright-webui/actions.json`. The Command Center offers three
ways to do that (see [9.3.1](#931-installing-or-replacing-the-file)
below); regardless of which path you pick, edits show up on the next
page load (mtime-cached server-side).

#### When to use it

- You have a personal slash skill (`/content-orchestrator`,
  `/audit-foo`) and want it on the New menu.
- You want different menus for different project types: content
  projects show your content skills, code projects show the standard
  Shipwright pipeline.

#### Where the file lives

`<project.path>/.shipwright-webui/actions.json`, relative to the **project**, not
the Command Center install. If the file is personal to you, add
`.shipwright-webui/` to your project's `.gitignore`. If your team shares the same
skills, commit it.

#### 9.3.1 Installing or replacing the file

You have three ways to put `actions.json` on disk for a registered
project. Pick whichever fits your moment:

**A: Settings page (most common, post-creation).**

`Settings` → **Configure actions** card. You'll see one row per
registered project with a small badge:

| Badge | Meaning |
|---|---|
| `BUNDLED` | No `.shipwright-webui/actions.json` on disk → the Command Center serves the bundled default. |
| `CUSTOM` | A valid `.shipwright-webui/actions.json` is in use. |
| `MALFORMED` | A `.shipwright-webui/actions.json` exists but failed to parse / validate. The bundled default is served as a fallback so the Kanban stays usable. |

For each project the row exposes:

- **Upload .json:** opens the OS file picker. The selected file is
  parsed and validated server-side; on success it replaces
  `<project.path>/.shipwright-webui/actions.json` atomically (tmp + rename) and the
  catalog cache for that project is invalidated. Other projects are
  unaffected. On failure (bad JSON, schema error, unknown placeholder,
  >256 KB) the row shows an inline red banner with the structured error
  and the on-disk file is **not** touched.
- **Reset to default:** opens a confirm dialog; on confirm, the
  `.shipwright-webui/actions.json` is deleted and the project falls back to the
  bundled default. The button is enabled when the project is `CUSTOM`
  *or* `MALFORMED` so you can recover from a broken upload without
  opening a terminal.

**B: Project Wizard Advanced (at creation time).**

When creating a new project: open **Show advanced options** on the
Confirmation step → pick **Custom** → optional **Choose file…** to
attach an `actions.json` from disk. The picker parses the file
client-side as a pre-flight check; if it doesn't parse, the **Create
Project** button is disabled with an inline error so you don't waste a
round trip. After the project is created, the file is uploaded through
the same validation pipeline as path A. If the upload fails, the
project is still created; the wizard stays open with the error so you
can pick a different file or close and retry from Settings later.

If you skip **Choose file…** under **Custom**, an empty schema-valid
stub is written and the docs page opens, exactly as before.

**C: Direct edit on disk.**

Open `<project.path>/.shipwright-webui/actions.json` in your editor and save. The
server's catalog is mtime-cached, so your changes show up the next time
the catalog is read (e.g. opening the project page or the **+ New ▾**
menu). This path skips the upload validators: you find out about
schema / placeholder mistakes when the page reads the file.

> Tip: regardless of path, every write goes through a `realpath +
> path.relative` traversal guard, so symlinks under `.shipwright-webui/` cannot
> redirect the write outside the registered project root.

#### Minimal example — four custom skills

```json
{
  "schemaVersion": 1,
  "defaults": { "autonomy": "guided" },
  "actions": [
    {
      "id": "new-content-orchestrator",
      "label": "Content Orchestrator",
      "kind": "external_launch",
      "description": "Full content pipeline — research, curate, batch-create.",
      "command_template": "{cd.prefix}claude --session-id {task.uuid} --name {task.title} {plugin.dirs} /content-orchestrator{task.description?}",
      "modal_fields": ["title", "description"]
    },
    {
      "id": "new-content-research",
      "label": "Content Research",
      "kind": "external_launch",
      "description": "Research trending topics.",
      "command_template": "{cd.prefix}claude --session-id {task.uuid} --name {task.title} {plugin.dirs} /content-research{task.description?}",
      "modal_fields": ["title", "description"]
    },
    {
      "id": "new-content-creator",
      "label": "Content Creator",
      "kind": "external_launch",
      "description": "Create / update / regenerate articles.",
      "command_template": "{cd.prefix}claude --session-id {task.uuid} --name {task.title} {plugin.dirs} /content-creator{task.description?}",
      "modal_fields": ["title", "description"]
    },
    {
      "id": "new-content-publisher",
      "label": "Content Publisher",
      "kind": "external_launch",
      "description": "Publish to Webflow / LinkedIn.",
      "command_template": "{cd.prefix}claude --session-id {task.uuid} --name {task.title} {plugin.dirs} /content-publisher{task.description?}",
      "modal_fields": ["title", "description"]
    }
  ],
  "phases": [{ "id": "content", "label": "Content", "color": "#A855F7" }],
  "preview": { "enabled": false }
}
```

After saving the file, refresh the project page in the Command Center.
The split-button now shows your four buttons. Each opens the **generic
mode** of the New-Issue modal: heading from `action.label`, subheading
from `action.description`, no Shipwright phase picker, no autonomy
toggle.

#### Schema reference

```jsonc
{
  "schemaVersion": 1,                    // currently 1

  "defaults": {
    "autonomy": "guided"                 // "guided" | "autonomous"
  },

  "actions": [
    {
      "id": "string",                    // unique within the catalog
      "label": "string",                 // shown on the button + dropdown
      "kind": "external_launch",         // only kind currently supported
      "description": "string",           // optional; subtitle + generic-mode subheading
      "command_template": "string",      // see Placeholders below
      "modal_fields": [                  // optional; any of: title, description,
        //   phase, autonomy, project, domain, priority, complexityHint,
        //   tags, blockedBy  (the bundled new-task uses the project ones)
        "title", "description", "phase", "autonomy"
      ],
      "parameters": [ /* ParamSchema */ ],            // phase-independent CLI params
      "phase_parameters": {                            // phase-bound CLI params (new-task only)
        "<phase-id>": [ /* ParamSchema */ ]
      }
    }
  ],

  "phases": [
    {
      "id": "string",                    // matches phase_parameters keys
      "label": "string",
      "color": "#RRGGBB",                // optional
      "supports_autonomy": true          // optional; toggles AutonomyToggle in task mode
    }
  ],

  "preview": { "enabled": "auto" }       // "auto" | true | false
}
```

`ParamSchema`:

```jsonc
{
  "name": "section",                     // matches PARAM_NAME_PATTERN
  "label": "Section file",
  "type": "string",                      // "string" | "boolean" | "enum"
  "cli_flag": "--section",               // matches CLI_FLAG_PATTERN, or "@" for positional
  "value_separator": "space",            // "space" | "equals" | "none"
  "enum": ["a", "b"],                    // required for type=enum
  "cli_flag_map": { "a": "--alpha" },    // optional per-enum-value flag override
  "pattern": "^[A-Za-z0-9_./-]+\\.md$",  // optional regex validator (string only)
  "default": "01-build.md",              // optional; rendered as placeholder
  "required": true,                      // optional; renders the field outside Advanced
  "sensitive": true,                     // optional; masks value in command preview
  "helpText": "string",                  // optional
  "placeholder": "string"                // optional
}
```

#### Placeholders

`command_template` accepts only these tokens:

| Placeholder | Value |
|---|---|
| `{project.id}` | Project UUID, raw. |
| `{project.path}` | Project folder absolute path, shell-escaped. |
| `{cd.prefix}` | `cd <path> && ` (POSIX) / `cd /d <path> && ` (cmd, the `/d` also switches drive) / `Set-Location <path> -ErrorAction Stop; ` (PowerShell). |
| `{task.uuid}` | Pre-bound session UUID, raw. Use after `--session-id`. |
| `{task.slug}` | Title as a slug, raw (unquoted): lowercase `[a-z0-9-]` only — umlauts transliterated (`ä→ae`, `ö→oe`, `ü→ue`, `ß→ss`), everything else `-`, runs collapsed, edge dashes trimmed, cut to ~30 chars; empty result → `task`. E.g. `Gap Analyse` → `gap-analyse`. |
| `{task.short_id}` | First 6 characters of `{task.uuid}`, raw. Combine for readable worktrees: `claude -w wt-{task.slug}-{task.short_id}` → `wt-gap-analyse-3d9e8b`. |
| `{task.title}` | Task title, shell-escaped. Use bare after `--name`, never `--name "{task.title}"` (the value is already a quoted token; wrapping it double-quotes the name). |
| `{task.session_name}` | Claude session display name, shell-escaped as one token: `Pipeline: <title>` / `Iterate: <title>` / `<phase>: <title>` for the bundled actions, bare `<title>` for `new-plain` and custom actions. Use bare after `--name`. |
| `{task.description?}` | Trailing space + escaped description, or empty. Newlines rejected. |
| `{task.phase}` | Phase id from `phases[].id`. Validated against the catalog. |
| `{task.phase_label}` | Phase label, shell-escaped. |
| `{task.autonomy_flag?}` | ` --autonomous` when `autonomy === "autonomous"`, else empty. |
| `{task.parameters?}` | Resolved CLI flags from the modal, per-shell escaped. |
| `{task.initial_prompt}` | Bundled-mode only. Custom actions must not use this: emit the slash literally and use `{task.description?}` / `{task.parameters?}`. |
| `{plugin.dirs}` | `--plugin-dir <a> --plugin-dir <b>`, or empty. |

#### Generic mode UX

When the action `id` is not one of `new-task` / `new-pipeline` /
`new-iterate` / `new-plain`, the New-Issue modal renders in generic
mode:

- Heading: `New <action.label>`.
- Subheading: `action.description` if set.
- No phase dropdown.
- No autonomy toggle.
- Live command preview replaced by a static hint. The actual command is
  generated at Launch and shown on the task detail page.

Title + Description fields stay; Description is the first prompt Claude
sees.

#### Validation

The same validators run for the upload UI (Settings + Wizard) and the
catalog-read endpoint (`GET /api/external/projects/:id/actions`). Direct
edits on disk only see the read-side validators: the upload-only rows
(`payload_too_large`, `path_unsafe`) are by definition not reachable.

| Failure | Result |
|---|---|
| Body > 256 KB on upload | 413 `payload_too_large` (rejected via `Content-Length` pre-check, before buffering). |
| Malformed JSON on upload | 400 `invalid_json` with parser detail. |
| Malformed JSON on direct edit | Bundled default served + a diagnostic chip on the project page (`actions_file_malformed`). The Kanban stays usable. |
| Schema error (duplicate `id`, missing `command_template`, invalid `defaults.autonomy`, empty `phases[]`, unsupported `modal_fields` entry, boolean param with `required:true`, …) | 400 with the full `errors[]` array. On **upload** the top-level `error` is `schema_validation_failed`; on the **catalog-read** endpoint it's the first specific code (e.g. `duplicate_action_id`). |
| Unknown placeholder in `command_template` | 400 `invalid_placeholder` naming the offending token + `actionId`. Same check runs at upload time AND at every catalog read. |
| `.shipwright-webui/` resolves outside the project root (symlink escape) | 400 `path_unsafe` with the rejected `reason` (`traversal` / `symlink_escape` / `drive_change`). |
| Unknown `actionId` at launch | 400 `unknown_action_id`. |
| `slash_command` with anything beyond the skill token and plain fixed flags (`/my-skill --noreview --depth=3`), e.g. quotes, `;`, `$`, `\|` | 400 `invalid_slash_command`. Fixed flags are always emitted; a boolean parameter with `default: true` opens pre-checked instead and the user can uncheck it. |
| Unknown phase, invalid title/parameter, unknown placeholder, or a custom action missing its `slash_command`, at launch | 400 `command_substitution_failed`. |

#### Constraints

- `command_template` is tokenised; user input is escaped per shell, not
  evaluated.
- Placeholders are emitted **pre-quoted as a single shell token**: never
  wrap one in literal `"…"` or `'…'`. `--name "{task.title}"` double-quotes
  the value; write `--name {task.title}` (or `--name {task.session_name}`).
- `{task.initial_prompt}` is bundled-mode only. Custom actions using it
  raise `UnknownActionError`.

---

## 10. Troubleshooting

### Port 3847 (or 5173) is already in use

Another Command Center, a previous run that didn't clean up, or a
totally different app. Find and stop the offender:

```bash
# Windows (cmd / PowerShell)
netstat -ano | findstr :3847
taskkill /F /PID <pid>

# macOS / Linux
lsof -i :3847
kill -9 <pid>
```

Or use the bundled helper, which only touches the configured ports:

```bash
cd server && npm run dev:fresh
```

### Recent code changes don't show up in the dashboard

Sometimes the dev-watcher gets stuck on Windows. Stop the backend with
Ctrl+C, kill any leftover Node process on `:3847` (recipe above), then
`make dev-server` again.

### Banner: "Claude CLI < MIN_SUPPORTED_CLI"

Update the Claude Code CLI:

```bash
claude --version
npm install -g @anthropic-ai/claude-code
```

### Project page shows "actions.json malformed"

Your custom `.shipwright-webui/actions.json` failed to parse. The Command Center
falls back to the standard buttons; nothing is broken, but your custom
ones are gone until you fix the file. Hover the warning chip for the
parser error. Common mistakes:

- Trailing comma after the last `"action"` entry.
- Unescaped backslashes in `command_template` (Windows paths).
- Unknown placeholder name (typos in `{task.title}` etc.).
- Two actions with the same `id`.

Validate against [§9.3 Schema reference](#93-custom-actions).

### I clicked Launch but nothing happens / no transcript appears

In the default flow the launch command auto-runs in the task detail
page's embedded terminal. The web server itself never spawns Claude:
the embedded terminal hosts a shell and the Claude command runs inside
it. The task sits at "Awaiting external start" until Claude actually
runs and writes the session file.

If the embedded terminal pane is blank, check that:

- The shell process started: there's a prompt visible in the pane.
- The launch command itself appeared in the pane (you should see the
  full `claude --session-id ... /shipwright-...` line).

If the dashboard doesn't pick up the transcript, check:

- The project's **path** in the Command Center matches the folder you
  ran the command in.
- The session UUID matches: open the latest file in
  `~/.claude/projects/<encoded-cwd>/` and check the first line.
- The `/api/diagnostics` page in the dashboard for any session-watcher
  errors.

### Two browser tabs open — am I going to step on myself?

No. The Command Center is built to handle multiple tabs. If two tabs
race on a write (e.g. both rename the same task), one wins and the
other gets a 409: refresh the losing tab and try again. Reads are
always safe.

### I can't select text in the embedded terminal while Claude is running

Claude's TUI puts the terminal into mouse-tracking mode whenever its
picker or prompt UI is open: every drag gets consumed by the picker
instead of producing a selection. When that's active you'll see a small
`Maus-Modus aktiv — Shift+Drag zum Markieren` badge in the top-right of
the pane. Hold **Shift while dragging** to bypass mouse-tracking and
get a normal text selection back; the selection still auto-copies to
the clipboard on mouseup.

### The terminal pane shows a "terminal was reset" banner

The Command Center noticed that the previous Claude session in this
task's terminal was lost, usually because the backend restarted, the
machine slept, or something else killed the underlying shell. A fresh
shell is now ready in the pane; click **Resume** to reconnect to your
Claude session instead of typing into an empty prompt. Dismiss the
banner with the `✕` once you're back on track.

### Hard-reload of /triage / /inbox / /tasks/... returns JSON 404

Older releases of the production server only served the SPA shell on
`/` and treated every other path as an unknown API route. Pull the
latest code, rerun `make install`, and restart the server: non-`/api`
GETs now return `client/dist/index.html` so hard-reload and bookmarked
deep links work everywhere in the UI. The `/api/*` 404 contract is
unchanged.

### After a deploy, every Claude session fails with "config corrupt"

`~/.claude.json` is written by the Claude CLI itself; the Command
Center only reads it. When a production restart kills all your
embedded-terminal sessions at once, the many `claude` processes that
restart can race on that file and leave it half-written (a valid but
shorter object followed by the leftover tail of the previous version),
and every running `claude` then fails to parse it.

The production restart script (`scripts\start-server-production.ps1` on
Windows, `scripts/start-server-production.sh` on macOS / Linux) now
repairs this automatically before building: it salvages the valid
part, saves the broken original as `~/.claude.json.corrupt-<timestamp>.bak`
(the last ~10 are kept), and rewrites the file before anything restarts.
It is best-effort and never blocks the deploy; if the file is too
damaged to salvage safely it is left untouched: restore it from a
`.bak`, or just let the Claude CLI recreate it.


### Tools in an interactive chat

Open **Tools** above the message box to inspect the current Claude process's reported tools, last reported service connections, skills and last tool call. Access to a specific target depends on the tool, current mode and account rights. In Discuss only mode, external and local tools are restricted. If discovery has not been reported, the list is unknown or incomplete. Native Claude Artifact access depends on the current Claude process and account. A Claude Docs error leaves Artifact access unverified. When you supplied an Artifact link, an applicable failure offers **Open in Claude**.

If an earlier model or permission choice was not confirmed, review the current selection before sending. A reconnect does not replay an unconfirmed change or grant.

### Dictation in chats and task forms

Open **Settings > Dictation** and enable dictation. Local transcription runs on the Command Center host. Whisper Turbo is the default model; available local installations include NVIDIA Parakeet TDT 0.6B V3 and Qwen3-ASR 1.7B. OpenAI cloud is optional and must be selected explicitly; it sends audio and selected language context to OpenAI and can incur charges. The host must have a working local model or cloud configuration. Settings shows readiness for the selected model and which comparison models are installed. No automatic provider fallback occurs. With local dictation enabled and saved, use **Compare local models** to record once and view results from the installed engines, elapsed time and whether each model was already loaded. Each engine processes the same recording locally without translation or editing. Whisper and Qwen use the saved input language and term hints. Parakeet detects the language automatically. All three apply the dictionary and spelling after recognition. Model selection still requires Save settings.

Choose spoken and written language, including German (Switzerland), and your editing preference. Add special terms and spoken-to-written corrections for names or technical vocabulary. Translation and advanced local editing require a compatible local editor.

In an active chat, tap the microphone beside Send, speak, then tap Stop recording. The text appears in your unsent message, which you can edit and send yourself. To send directly, tap Send while recording or transcribing. The chat finishes the recording, inserts the recognised text and sends the complete draft once. A failed or discarded recording leaves the draft unsent. If you change the draft or its attachments after pressing Send, the transcription stays in the draft for another review. Recordings are limited to two minutes. If transcription fails, you can retry or discard the temporary recording while staying in the chat. In native Codex terminal tasks, dictate into the editable preview and choose Copy before pasting where you want it.

New task dialogs also provide separate microphones beside Title and Description. Dictate into the field you choose, then edit the text before saving or launching. Only one recording can run at a time. Finish or discard pending dictation before saving or launching. If a transcript exceeds the field limit, shorten the retained transcript and retry insertion without recording or uploading again. The Settings card distinguishes provider readiness from browser microphone support. HTTPS or localhost is required for browser recording. If dictation is enabled on another device, interact with the open chat field to refresh microphone availability.
