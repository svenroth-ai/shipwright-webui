# Shipwright Command Center (WebUI)

## WHAT
- **Purpose**: Local web application for managing multiple Shipwright SDLC projects in parallel.
- **Architecture**: Hono backend (Node.js) + React 19 frontend (Vite 6), monorepo in `webui/`. **External-launch model (Plan D'' variant a, 2026-04-19; embedded-terminal auto-execute via ADR-068-A1)**: webui owns no Claude subprocess. The user clicks Launch / Resume / Relaunch on the TaskDetail header; the same pre-bound `--session-id <uuid>` command is auto-executed inside the embedded terminal pane (xterm.js + node-pty, shell-only whitelist) via a client-side WS data-frame. Users may still copy the command and run it in their own terminal — webui observes the resulting JSONL at `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl` either way.
- **Stack**: TypeScript strict, Hono, React 19, Vite 6, TailwindCSS 4, Radix UI, TanStack React Query.

## Shared vocabulary

Allowlist · Ratchet · Anti-Ratchet · Producer · Action-Unit · Canon-Gate are
defined in [`../shipwright/shared/glossary.md`](../shipwright/shared/glossary.md)
(sibling clone; otherwise [online](https://github.com/svenroth-ai/shipwright/blob/main/shared/glossary.md)); it is mandatory for bloat anti-ratchet and ADR-template fields.

## Pre-commit hooks

Install the bloat anti-ratchet pre-commit hook **once per clone**
(requires Python 3.10+; the install script prints remediation if missing):

```bash
bash scripts/install-hooks.sh       # POSIX / Git-Bash on Windows
.\scripts\install-hooks.ps1         # PowerShell on Windows
```

Sets `git config core.hooksPath scripts/hooks` (idempotent; refuses to
overwrite a different existing value without `--force`). The hook only
blocks commits that ratchet an existing entry in
`shipwright_bloat_baseline.json` — new crossings are advisory (caught by
the Group H detective audit in the shipwright dev repo, not webui).
Vendored from `shipwright/shared/scripts/hooks/anti_ratchet_check.py`
(canonical-source hash + version in the vendored header).

## Architecture reference

Plan of record: [`~/.claude/plans/plan-d-double-prime-external-launch.md`](../.claude/plans/plan-d-double-prime-external-launch.md).
PoC findings that shaped the implementation: [`~/.claude/plans/external-launch-poc-results.md`](../.claude/plans/external-launch-poc-results.md).
Decision record: `.shipwright/agent_docs/decision_log.md` ADR-034.

Two hard rules, survivors of every review round: **(1) webui spawns no Claude process directly** and **(2) the server is stateless on transcript reads** — Architecture rules 1 + 4 below.

## Structure

Two independent npm workspaces — **`server/`** (Hono backend on port 3847, TypeScript strict; routes under `server/src/{routes,external,terminal}/`, core domain modules under `server/src/core/`) and **`client/`** (React 19 + Vite 6 on port 5173; components grouped by UI area under `client/src/components/{external,terminal,sidebar,wizard,settings,triage,common}/`, pages under `client/src/pages/`, Playwright E2E under `client/e2e/`). Compliance + planning + agent docs live under `.shipwright/`; CHANGELOG drops accumulate in `CHANGELOG-unreleased.d/`. Full component-level inventory, data flow, and write-surface map: [`.shipwright/agent_docs/architecture.md`](.shipwright/agent_docs/architecture.md) + [`.shipwright/agent_docs/component_inventory.md`](.shipwright/agent_docs/component_inventory.md) (file-tree dumps rot fast and duplicate those docs — removed in Phase 0f).

## HOW

### Development

This repo has **no root `package.json`** — `server/` and `client/` are independent workspaces. Run each in its own terminal:

```bash
# Install (once)
cd server && npm install
cd client && npm install

# Terminal 1 — Hono backend (tsx watch, port 3847)
cd server && npm run dev

# Terminal 2 — Vite client (port 5173 by default, proxies /api to 3847)
cd client && npm run dev
```

Other scripts (run from the respective subdir):

```bash
npm run build                 # Production build
npm run test                  # Vitest
npm run test:e2e              # Playwright (client only)
npm run lint                  # oxlint (client + server)
npm run typecheck             # tsc --noEmit
```

### Key Environment Variables
```
PORT=3847                     # Hono server port (override via env)
VITE_PORT=5173                # Vite dev server port (override via env)
```

Default is a single dev-server stack. For parallel worktrees set both vars explicitly — see [shipwright docs/guide.md §8.5 "Parallel Development with Worktrees"](https://github.com/svenroth-ai/shipwright/blob/main/docs/guide.md#85-parallel-development-with-worktrees). The Vite proxy reads `PORT` at startup so `/api` routes to the matching Hono instance.

### Profile resolution (post-split)

Bundled stack profiles ship at `server/profiles/` (a snapshot of `shipwright/shared/profiles/`; refresh via `npm run sync-profiles` from `server/`, see `server/profiles/README.md`). The loader (`server/src/core/profile-loader.ts`) resolves in order: **1.** `SHIPWRIGHT_PROFILES_DIR` (explicit override) → **2.** `SHIPWRIGHT_MONOREPO_PATH` + `/shared/profiles` (monorepo dev-loop: live edits without re-syncing) → **3.** bundled `server/profiles/` (default).

### Conventions
- TypeScript strict mode everywhere.
- Hono routes in `server/src/routes/`, one file per resource. External-launch routes live at `server/src/external/routes.ts`.
- React components in `client/src/components/`, grouped by UI area.
- TanStack React Query for data fetching + sequential polling for transcript updates.
- TailwindCSS 4 for styling, Radix UI for accessible primitives.
- Files under 300 lines — split if larger.
- Conventional Commits (feat:, fix:, refactor:, test:, docs:, chore:).
- **Motion uses the tokens, never magic numbers** (A20, FR-01.64): durations/easings/stagger live in `client/src/lib/motion.ts` (TS constants) mirrored by `client/src/styles/motion.css` (CSS custom props + the earned keyframes + the global reduced-motion FLOOR). **`prefers-reduced-motion: reduce` is the PRIMARY user's everyday state** — under it every screen renders its COMPLETE FINAL state (all content present, opaque, in position, immediately). Content is NEVER hidden by default and revealed by an animation; animate FROM a visible-safe resting state, or gate the animation not the content. JS-driven moments (count-up, ring/sparkline draw) read `useReducedMotion` / `useCountUp` and render the final value immediately under reduce (and when `matchMedia` is absent — fail toward no motion, never toward hidden content). Motion only where it means something (arrived / running / decided / counting); decorative motion is out of scope.

### Architecture rules

One-line index — rationale lives in the cited ADRs (`.shipwright/agent_docs/decision_log.md`). Numbering is load-bearing (source comments cite "CLAUDE.md rule N") — never renumber.

1. **Webui never spawns Claude** — three narrow exceptions, all `claude.exe` with an argv array, never a shell: in the task's pty `POST /api/external/tasks/:id/start-in-terminal` (`external/assistant-start/`) and `POST /api/external/assistant-work` (`external/assistant-work/`, FR-01.82); and the chat engine (`server/src/chat/`, FR-01.86): one headless stream-json child per task, off unless Settings `taskView` is `chat`, never beside a terminal. A Shipwright 2.0 step (`chat/turn-runner.ts`, off unless `SHIPWRIGHT_SW_TURN_RUNNER=1`) uses the same engine regardless of `taskView`: one unattended child per change, started only for a loop the WebUI itself started. Everything else: `core/launcher.ts` only builds command strings; the embedded terminal auto-executes them after an explicit CTA click (ADR-067 + ADR-068-A1). Guard: spec `35-no-chat-panel.spec.ts`. 2.0 project: `core/sw-runner.ts` runs `sw loop`.
2. **Task state = JSONL + persistent store.** `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl`; session UUID pre-bound at task creation via `crypto.randomUUID()`.
3. **Discovery is filename-first.** `<uuid>.jsonl` is the primary match (PoC finding 1); first-line sessionId is a secondary sanity check.
4. **Transcript endpoint is stateless.** `GET /api/external/tasks/:id/transcript?fromByte=<n>&expectFingerprint=<fp>` — no server-side byte-offset cache; multi-tab for free; optional `tailBytes=<n>` bounds every answer to the newline-cut end of the file.
5. **UTF-8-safe chunking.** Server reads are cut on `\n` boundaries only.
6. **Torn-read retry budget.** `core/session-jsonl-io.ts` retries EBUSY/EPERM/EACCES/ENOENT up to 6 attempts, 50→1600 ms backoff. It also owns the POSITIONAL tail read — `readChunk` reads `[fromByte, EOF)`, never the whole file — and the append/truncate contract that goes with it. ENOENT is retryable on the READ but fatal for discovery; do not collapse the two.
7. **No SSE for transcript.** Sequential 1 s client polling via `useTaskTranscript`.
8. **No chokidar.** Heartbeat-free; watcher state derived on demand from mtime probes.
9. **Re-pass plugin dirs on every launch.** `--plugin-dir` does not reliably survive `--resume`.
10. **MIN_SUPPORTED_CLI is pinned** in `core/cli-compat.ts`; anything older shows a banner via `/api/diagnostics`.

### Preview-capability precedence

The Preview dev-server spawn path (not Claude — see ADR-044) gates on four sources: **1.** profile `stack.frontend` (capability gate) · **2.** profile `dev_server.command` (spawn target) · **3.** `.shipwright-webui/actions.json` → `actions.preview.enabled` (user-level opt-out) · **4.** (iterate-2026-08-09-triage-filter-styling) `CreateControls` scope: Preview spawns a dev server for ONE project, so it renders only when `resolvedProjectId === activeProjectId` — a genuine single-project selection, not the fallback (`realProjects[0]`) TaskBoardPage substitutes for BOTH "All projects" (`activeProjectId === null`) and the synthesized "Unassigned" pseudo-project. `<PreviewButton>` renders only when 1, 2 and 4 hold; 3 (`enabled = false`) hides it regardless. A boot-time coherence check warns when `stack.frontend` is set but `dev_server.command` is missing (button would render, spawn would 500). Full diagram: [`.shipwright/agent_docs/architecture.md`](.shipwright/agent_docs/architecture.md).

### DO-NOT regression guards (see ADR-035)

**Keep this file lean — an iterate adds at most ONE line (≤600 chars) per rule here: imperative + guard/ADR pointer. Rationale, history, amendments and mechanics go to [`.shipwright/agent_docs/regression_guards.md`](.shipwright/agent_docs/regression_guards.md) (and the cited ADR); new architecture notes go to `architecture.md` § Architecture Updates, convention notes to `conventions.md` § Convention Updates — never into CLAUDE.md.** Enforced by `client/src/test/claude-md-lean.test.ts`.

One-line index — imperative + pointer only; rationale and full mechanics live in the cited ADRs (`.shipwright/agent_docs/decision_log.md` + `.shipwright/planning/adr/`). Numbering is load-bearing (source comments cite "CLAUDE.md rule N" / "DO-NOT #N") — never renumber.

1. **DO NOT write into Claude's JSONL files under `~/.claude/projects/`** — read-only polling observer; title sync = `--name` at launch, never JSONL mutation (ADR-035).
2. **Auto-scroll is CSS-first** (`overflow-anchor: auto`), `useAutoScroll` as safety net — DO NOT add scroll libraries (ADR-035).
3. **DO NOT re-introduce a chat composer on the default page** (ADR-034) - a message field and `chat-*` test ids exist only inside `client/src/components/chat/`, mounted only when the task is shown as chat (Settings `taskView` = `chat`, FR-01.86); spec 35 guards the default page. Detail: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#3).
4. **DO NOT re-add `@assistant-ui/*`** — rendering is bespoke `react-markdown` + `remark-gfm` + `rehype-highlight` + `strip-ansi` (ADR-035).
5. **DO NOT run `claude --resume <uuid>` as a webui side-effect** while the user's session may be live — SQLite-lock/JSONL-interleave risk (ADR-035).
6. **Multi-writer state files MUST use `proper-lockfile`** (never just temp-file + rename); PATCH surfaces ELOCKED as 409 (ADR-035).
7. (ADR-080) **DO NOT add cross-package imports** — shared shapes are verbatim mirrors in `server/src/types/`; drift guards: `action-schema-sync.test.ts` + `no-cross-package-imports.test.ts`.
8. (ADR-044) **Schema v2 is write-on-touch** — DO NOT batch-rewrite on boot (ADR-038 rejected).
9. (ADR-044) **Preview spawn uses `shell: false`**, ONLY through `core/preview-session-manager.ts` — no parallel spawn path.
10. (ADR-044) **Path-guard is `realpath + path.relative`, NOT `startsWith`** — all tree + file routes share `core/path-guard.ts`.
11. (ADR-044) **DO NOT hardcode `shipwright-run` / `shipwright-iterate` / phase strings in components** — read from `/api/external/projects/:id/actions`; meta-test `client/src/test/doc-sync.test.ts` guards this + the file-map bundle (CLAUDE.md ∪ architecture.md ∪ component_inventory.md).
12. **DO NOT write into the user's `shipwright_run_config.json`** — read-only via `core/run-config-reader.ts` / `useRunConfig()`; the design gate is likewise a read-only observer of `run_loop_state.json` (`core/run-loop-state-reader.ts`). WebUI writes only `sdk-sessions.json` + `.shipwright-webui/actions.json` stubs + (FR-01.45) the transient gitignored `.shipwright/designs/design-feedback-round{N}.md` (via `external/design-review/feedback-write.ts` — never run_config / `run_loop_state.json` / Claude JSONL).
13. **Phase-task launches use the pre-bound run-config `sessionUuid` — never re-generate** (server rejects mismatch: `409 phase_task_session_uuid_mismatch`; `phaseTaskRef` + `actionId` together: `400 mixed_launch_intents`).
14. **All pipeline-continuation entry points funnel through `useContinuePipeline()`** — parallel launch paths bypass the staleness re-check.
15. **Schema is additive + write-on-touch** — loader accepts v1–v4, persist writes v4; DO NOT batch-rewrite on boot.
16. **Stale `in_progress` detection uses run-config timestamps only** — never JSONL mtime.
17. (ADR-067) **pty spawn target MUST be a whitelisted shell binary, never `claude`** — except the spawns of rule 1's two pty routes with `PtySpawnOpts.claude` (program + argv) (rule 1's exception: target must be `claude`/`claude.exe`, argv array, no shell; a shell is never created for an assistant's task, `terminal/pty-create-gate.ts`); `paste-image` / `append-gitignore` flow through `realPathGuard`; image caps + magic-byte sniff non-negotiable; WS upgrade is the authoritative pty creation path.
18. (ADR-068-A1) **`ScrollbackStore`: `realpath` at EVERY operation**, UUID-validated, `<taskId>.log` naming (not sessionUuid), per-task `PQueue`; replay NEVER drops chunks; `/clear-scrollback` is the only destructive path.
19. (ADR-068-A1) **Auto-execute is a CLIENT-side WS data-frame, NOT server-side `pty.write`** — built EXCLUSIVELY by `core/launcher.ts buildCopyCommands()` after an explicit CTA click. Rule 1's assistant start is not auto-execute: it types nothing, the argv goes to the process itself, and the ordinary launch refuses an assistant's task (409). Chat start (FR-01.86): the launch route decides the target on the server and sends the start text into the chat engine (`chat-server-start.ts`), never via a pty. Detail: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#19).
20. (ADR-087, amended by ADR-097) **Cell-state snapshots are the SOLE replay primitive** — one `replay_snapshot` per WS attach, chunked path RETIRED; no fallback without a fresh M2 re-verify. Detail: [ADR-087](.shipwright/planning/adr/087-cell-state-snapshot-iterate-c.md) + [ADR-088](.shipwright/planning/adr/088-headless-mirror-iterate-a.md).
21. (ADR-092) **WS replay is LIVE-mirror first, disk-snapshot fallback**; snapshot-on-detach via atomic `detachAndCount`; never `mirror.dispose()` in `flushMirrorSnapshot`. Guard: `v0-9-6-live-pty-replay.spec.ts`.
22. (ADR-097 + ADR-098) **xterm.js + paired addons are exact-pinned (6.0.0 family, NO carets)**; snapshot envelope v2-only; `CLAUDE_CODE_NO_FLICKER` defaults ON (opt-out `SHIPWRIGHT_TERMINAL_NO_FLICKER=0`); DO NOT add `windowsMode`.
23. (iterate-2026-06-17 + ADR-204) **Board column is DECOUPLED from session `state`** — `POST /tasks/:id/column` sets the user-owned `boardColumn` ONLY (never `state`/JSONL); `/close|/backlog|/reopen` sync it; DO NOT re-couple. Exception: a `done` card moved out of Done routes through `/reopen` (state→draft, lands unlocked — ADR-204).
24. (iterate-2026-07-14) **A self-scrolling column-flex container MUST carry `[&>*]:shrink-0`** — CSS drops the automatic minimum size of any direct child whose `overflow` is not `visible`, so that child gets squeezed below its content, silently CLIPPED, and (having eaten the negative free space) the container never scrolls, making the content unreachable. DO NOT hand-roll a dialog scroll body — use `components/common/ModalScrollBody.tsx` (the sole carrier; its `className` takes the height budget + gap ONLY). Meta-test `client/src/test/modal-scroll-body-invariant.test.ts` ratchets both.
25. (iterate-2026-07-18, amended 2026-10-08) **GitHub-owned actions (`actions/*`, `github/*`) stay on mutable tags; third-party actions stay SHA-pinned; `.github/dependabot.yml` lists the `github-actions` ecosystem ONLY.** `SHIPWRIGHT_SEMGREP_ACCEPT_GH_OWNED_ACTION_TAGS` in `.claude/settings.json` is load-bearing — DO NOT move it into `security.yml`. Accepted risks need a `shipwright_accepted_risks.yaml` entry + paired `.trivyignore.yaml` line. Guard: `server/src/test/ci-action-pinning-posture.test.ts`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#25).
26. (iterate-2026-07-21) **DO NOT hand-roll a board/page create CTA — use `.btn-primary` / `.btn-primary-split`** (`client/src/styles/buttons.css` owns the fixed geometry: 36px, 132px min-w, 8px radius, `--btn-primary-bg`). Icon-only phone variants are the documented exception. Guard: `client/src/test/create-cta-standard.test.ts`. Full rationale + amendments: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#26).
27. (iterate-2026-07-21) **Scroll belongs to the ROUTE, below its title bar — the shell scroller (`.scene-fore`) must never scroll or reserve width** (no `scrollbar-gutter: stable`, no `overflow-y: scroll`). Bound each page body mode with one `flex-1` + `overflow-y-*` element. Guards: `client/src/test/shell-scroll-invariant.test.ts` + `client/e2e/flows/title-bar-full-bleed.spec.ts`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#27).
28. (iterate-2026-07-24) **The embedded terminal renders via the DOM renderer BY DEFAULT; WebGL is opt-in (Settings → Terminal, key `shipwright:terminal-renderer`) — DO NOT flip the default back.** The WebGL atlas heals stay (best-effort for the opt-in arm). Guards: `terminal-renderer.test.ts`, `xtermAddons.test.ts`, `93-terminal-renderer-toggle.spec.ts`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#28).
29. (iterate-2026-07-27) **After restoring a terminal snapshot the pty MUST be nudged to repaint via `{type:"redraw"}` -> `PtyManager.forceRedraw` — DO NOT collapse it into `resize()`** (the resize dedupe is load-bearing). Dimension-less, writer-gated, once per settled replay. Guards: `cuf-stale-cell-repro.test.ts`, `pty-manager.force-redraw.test.ts`, `96-terminal-post-replay-redraw.spec.ts`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#29).
30. (iterate-2026-07-31) **The required `PR Review` context is a COMMIT STATUS posted by `.github/workflows/pr-review-run.yml` (stage 2) — DO NOT put it back on a job, and DO NOT move tier or waiver policy into stage 1** (`pr-review.yml`, which holds no credential and no policy). Four fail-closed divergences from upstream are load-bearing. Guards: `scripts/ci/tests/test_pr_review_*.py`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#30).
31. (iterate-2026-08-01) **The Semgrep scan-scope file (`.semgrepignore`), the scanner invocation in `security.yml`, and every inline suppression directive are PINNED — adding one fails CI until the pinned set is updated with a written rationale. DO NOT convert them into `shipwright_accepted_risks.yaml` entries, and DO NOT relax the ratchet.** Guards: `scripts/ci/tests/test_semgrep_{scan_scope,inline_suppressions,ratchet_integrity}.py`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#31).
32. (iterate-2026-09-19) **Codex-runtime terminal flicker has TWO upstream causes — A is fixed by `-c tui.animations=false` (`launcher-codex.ts`, opt-out `SHIPWRIGHT_CODEX_TUI_ANIMATIONS=0`), B (startup relayout) has no code fix here. DO NOT re-attempt either as a #28/#29-style fix.** Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#32).
33. (iterate-2026-10-30) **The webui's OWN per-project files live OUTSIDE the repo by default — DO NOT write them under `project.path` unless `project.shared === true`, and DO NOT re-introduce a repo-write lock.** Resolve ONLY via `core/project-data-dir.ts`; `getProjectById` must forward `shared`. Guards: `project-data-dir-invariant.test.ts`, `central-data-default.test.ts`. Full rationale: [regression_guards.md](.shipwright/agent_docs/regression_guards.md#33).
34. **Shipwright work is its own action, never a plain session** — whatever runs under Shipwright rules (a change, a campaign planning session) is created, named, listed and counted as its own action and brings its instruction as that action's prompt; only the launch mechanism underneath may be shared with a plain session. Plain Claude / Plain Codex are for talk outside Shipwright.

### Title integration (`--name`)

Webui owns the task title in `sdk-sessions.json`. Every launch command (initial or resume) emits `--name "<title>"` after `--session-id` / `--resume`; Claude pre-seeds the picker title and writes `custom-title` + `agent-name` JSONL events. No mid-session sync — renames apply on the NEXT user-initiated launch. See `core/launcher.ts`, `external/routes.ts` PATCH handler, and `client/src/components/external/EditableTaskTitle.tsx`.

### Dev-server troubleshooting

If recent code changes don't show up, `tsx watch` has probably gone stale on Windows — kill the PID on :3847 explicitly:

```bash
# Windows:
netstat -ano | findstr :3847
taskkill //F //PID <pid>
cd server && npm run dev
```

`EADDRINUSE` on `npm run dev` usually means another worktree's dev server holds the port. Since v0.3.2 both halves fail loud instead of silently half-starting: Hono exits with a deterministic FATAL message (also for `EACCES` / `EADDRNOTAVAIL`), Vite via `strictPort: true`. `npm run dev:fresh` (dev-restart.js) reads `PORT` + `VITE_PORT` from the environment and kills only those two ports; the historic `VITE_ALT_PORT=5177` hardcode was removed in v0.3.2 — if you run Vite on 5177, set `VITE_PORT=5177` explicitly.

## Review subagents: standing request. Workflows: ask every time.

**The review cascade is requested by default — spawn it, never pause to ask, and never record a review `not_run` citing a session policy.** That is `spec-reviewer` → `code-reviewer` → `doubt-reviewer` plus the review subagents other phase skills prescribe (build Step 6, campaign review). Claude Code withholds subagent spawning until the user asks; **this file is that request, and it stands for every session.** **The grant covers reviewers, not fan-out.** Dynamic workflows, deep-research, and parallel implementation subagents (build's `section-builder` loop) spend openly and stay the operator's call — ask explicitly, every time, and never infer them from the grant above. A project that does not want this can delete the section; it is deliberately plain and must not be compressed further, because it has to read as the user's request at runtime.

## Asking the user questions (plain language)

When you ask the user a question — a clarification, a choice between options,
or a confirmation — phrase it so a **non-senior developer or a normal user**
can understand, from a functional standpoint, what is actually being decided.
The person answering may not know the internals; do not make them decode
jargon to reply.

- **Lead with the functional meaning:** say what the choice changes about what
  the user sees or does in the Command Center — not the implementation detail.
  Ask "Should a closed task disappear from the board, or stay visible in a
  'Done' column?" rather than "Set `boardColumn` to `done` or filter the
  derived state?".
- **Avoid unexplained jargon.** If a technical term is genuinely unavoidable,
  add a short plain-language gloss in parentheses (e.g. "stateless read — the
  server keeps no memory of where you were, so multiple tabs just work").
- **Make options concrete and comparable.** Give each option in plain words
  with its real-world trade-off ("Option A shows updates instantly but uses
  more CPU; Option B refreshes once a second and is lighter"), not a raw
  technical menu.
- **Rule of thumb:** a product owner reading the question should be able to
  answer it without asking "what does that mean?". If they couldn't, rewrite it.

This applies to every interactive question — clarifications, design feedback,
and remediation choices alike. It governs *phrasing only*; the underlying rigor
of the work is unchanged.
