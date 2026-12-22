# Architecture — shipwright-webui
<!-- shipwright:architecture v=2 last-sync=7dc6d4fa -->

## System Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│  USER TERMINAL (external) OR EMBEDDED-TERMINAL PANE (xterm.js)      │
│                                                                     │
│   $ claude --session-id <uuid> --name <title> --add-dir ...         │
│                       │                                             │
│                       ▼                                             │
│   ┌──────────────────────────────┐                                  │
│   │  Claude Code CLI             │                                  │
│   │   writes JSONL transcript    │                                  │
│   └──────────────────────────────┘                                  │
└──────────┬──────────────────────────────────────────────────────────┘
           │ writes
           ▼
   ~/.claude/projects/<encoded-cwd>/<uuid>.jsonl
           ▲ reads (byte-range, stateless)
           │
┌──────────┴──────────────────────────────────────────────────────────┐
│  SHIPWRIGHT COMMAND CENTER (this repo)                              │
│                                                                     │
│  ┌────────────────────┐         ┌─────────────────────────────────┐ │
│  │ Vite (React 19)    │ ──/api──▶ Hono server (Node 20+)         │ │
│  │  :5173             │  proxy  │  :3847                          │ │
│  │                    │   WS    │                                 │ │
│  │  TaskBoardPage     │ ────────▶ external/ (registration shell)  │ │
│  │  TaskDetailPage    │         │  + 12 sub-routers:              │ │
│  │  ProjectsPage      │         │    tasks/  launch/  transcript/ │ │
│  │  InboxPage         │         │    inbox/  actions/ preview/    │ │
│  │  TriagePage        │         │    tree/   file/    run-config/ │ │
│  │                    │         │    model-config/                │ │
│  │  DiagnosticsPage   │         │    media/  pr-status/           │ │
│  │  SettingsPage      │         │  routes/{projects,settings,     │ │
│  │                    │         │         profiles,diagnostics,   │ │
│  │  TanStack Query +  │         │         triage}.ts              │ │
│  │  1 s polling       │         │                                 │ │
│  │  (no SSE)          │         │  terminal/ (WS pty pane)        │ │
│  │                    │         │   pty-manager.ts                │ │
│  │  Embedded terminal │         │   routes.ts (registers WS)      │ │
│  │  pane via WS       │ ◀───────▶ ws-upgrade-handler.ts           │ │
│  │  (xterm.js 6.0.0)  │         │   headless-mirror.ts            │ │
│  │                    │         │   snapshot-store.ts             │ │
│  └────────────────────┘         │   scrollback-store.ts           │ │
│                                 │   replay-snapshot.ts            │ │
│                                 │   image-paste.ts                │ │
│                                 │   boot-wipe.ts                  │ │
│                                 │   headless-probe.ts             │ │
│                                 │   terminal-reset.ts             │ │
│                                 │   ws-heartbeat.ts               │ │
│                                 │   idle-reaper.ts                │ │
│                                 │                                 │ │
│                                 │  core/                          │ │
│                                 │   launcher.ts                   │ │
│                                 │   session-{watcher,parser}.ts   │ │
│                                 │   inbox-derive.ts               │ │
│                                 │   sdk-sessions-store.ts (v1-v4) │ │
│                                 │   project-manager.ts            │ │
│                                 │   profile-loader.ts             │ │
│                                 │   run-config-reader.ts (RO)     │ │
│                                 │   model-tier-config-reader.ts   │ │
│                                 │   project-actions-loader.ts     │ │
│                                 │   actions-substitute.ts         │ │
│                                 │   actions-schema-validator.ts   │ │
│                                 │   parameter-resolver.ts         │ │
│                                 │   preview-session-manager.ts    │ │
│                                 │   path-guard.ts (realpath)      │ │
│                                 │   gitignore-cache.ts            │ │
│                                 │   cli-compat.ts                 │ │
│                                 │   contract-version.ts           │ │
│                                 │   task-editability.ts           │ │
│                                 │   terminal-prompt-detect.ts     │ │
│                                 │   triage-{store,paths,write,    │ │
│                                 │            lock,enrich}.ts      │ │
│                                 │   jsonl-records.ts (leaf)       │ │
│                                 │   campaign-{store,events,parse, │ │
│                                 │     paths,loop-state,write,…}.ts│ │
│                                 │  types/ (mirror of client/types │ │
│                                 │    — drift-guard via            │ │
│                                 │    no-cross-package-imports     │ │
│                                 │    + action-schema-sync; ADR-080)│ │
│                                 └───────┬─────────────────────────┘ │
└─────────────────────────────────────────┼───────────────────────────┘
                                          │ proper-lockfile guarded
                                          ▼
         ┌────────────────────────────────────────────────────┐
         │ ~/.shipwright-webui/                               │
         │   projects.json   sdk-sessions.json   settings.json│
         │   terminal-scrollback/<taskId>.{log,snapshot}      │
         └────────────────────────────────────────────────────┘
                                          │ read-only
                                          ▼
         <project.path>/shipwright_run_config.json (framework-owned)
         <project.path>/.shipwright/triage.jsonl    (producer-owned;
                                                     webui appends
                                                     status events)
         <project.path>/.shipwright/triage.outbox.jsonl (gitignored
                                                     per-tree buffer; webui
                                                     reads it in the union +
                                                     residence-writes flips)
         <project.path>/.shipwright-webui/actions.json         (user-editable)
         <project.path>/.shipwright-webui/pastes/   (image-paste cache)
```

## Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Frontend | react, react-dom, vite | — |
| Backend | @hono/node-server, hono, tsx | — |
| Database | — | — |
| Auth | — | — |
| Runtime | typescript | — |

## Layers Detected

- **docs**: `docs`, `project-docs`
- **infrastructure**: `scripts`

## Key Architecture Decisions

See `decision_log.md` for detailed ADRs. Profile-level decisions (stack, auth pattern, DB strategy, folder structure) are defined by the stack profile (`vite-hono`).

## Data Flow

Shipwright Command Center is a two-half local stack: a Hono backend on Node 20+ at `:3847` and a Vite-served React 19 frontend at `:5173`, communicating over a JSON HTTP API under `/api`. The Vite dev server proxies `/api` to the Hono port, so both halves run independently and refuse to silently half-start (Vite via `strictPort`, Hono via a bind-error handler). The sections below group the data flow by theme rather than by the order features shipped.

### 1. The external-launch contract (webui spawns no Claude)

The load-bearing choice (ADR-034, amended by ADR-067/068-A1) is that the WebUI **never spawns a Claude process** (rule 1). On task creation the server pre-binds a `crypto.randomUUID()` session-id (rule 2). The launcher (`core/launcher.ts buildCopyCommands()`) only **builds command strings** — one per shell kind (PowerShell / cmd.exe / POSIX) carrying `--session-id <uuid> --name "<title>" --add-dir …` (`--plugin-dir` re-passed on every launch, rule 9). After an explicit CTA click (Launch / Resume / Relaunch), the embedded terminal **auto-executes** the matching command via a client-side WS data-frame (rule 19) — the pty spawn target is whitelisted to shell binaries only, never `claude` (rule 1/17). The user may instead copy that command and run it in their own terminal or VS Code; the WebUI observes the result either way. Claude writes its JSONL transcript at `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl` (rule 2); `core/session-watcher.ts` observes it. Discovery is filename-first (`<uuid>.jsonl`, rule 3); the first-line sessionId is a secondary sanity check.

**One exception (assistant-sessions WU 4A1):** a task claimed by one of Leadwright's assistants is started by the server, not typed by the browser. `POST /api/external/tasks/:id/start-in-terminal` (`external/assistant-start/`; Leadwright's daemon token or the operator's page behind the org write guard + operator-route guard) runs `leadwright task-launch-spec`, checks the answer (`launch-spec-check.ts`) and spawns `claude.exe` itself in the task's pty with an argv array (`PtySpawnOpts.claude`, never a shell). The WebUI owns such a task's pty: `PtyManager`'s create gate (`terminal/pty-create-gate.ts`, wired with the on-disk claim in `assistant-start/wiring.ts`) refuses a shell for it, and the ordinary launch answers 409 `assistant_task_uses_start_route`.

**Assistant work sessions (FR-01.82):** `POST /api/external/assistant-work` (`external/assistant-work/`, Leadwright's daemon token only, no browser fallback) starts an ordinary project session for a work request stored in `<leadsRoot>/leadwright.json` (`core/leadwright-work-state.ts`, one fresh validated snapshot). Checks in order: body shape, command template, digest; then under the ledger lock (`<dataDir>/assistant-work-ledger.json`): once per idempotency key, stored request and approval (`approval-check.ts`), project (`project-check.ts`), campaign or triage card (`targets.ts`), limits (6 per assistant per 24 h, 2 running, 1 per project). It spawns `claude.exe` with `--permission-mode auto` and the command as the last argv element; the card is an ordinary task with an `assistantWork` record. While a start is pending or that session runs, the card gets no shell and no ordinary launch (409 `assistant_work_session_running`); `/close` ends its pty. The Inbox list delivers a work proposal's whole text (`routes/org-work-proposal.ts`). Contract: `contracts/assistant-work.contract.json`.

**Chat engine (FR-01.86, third exception to rule 1):** `server/src/chat/` runs the Claude Code CLI headless (`claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --replay-user-messages --permission-prompt-tool stdio --permission-mode <mode>`) as ONE long-lived child per task and relays the conversation to the browser over `GET /api/chat/:taskId/ws` (own JSON frames: `snapshot`, `item_added`, `item_updated`, `status`, `turn_end`, `error`; client frames `send`, `permission`, `answer`, `plan`, `stop`, `set_mode`, `set_model`) plus `POST /api/chat/:taskId/paste-image`. No pty, no shell (`shell:false`, argv array, `chat-process.ts`); the CLI's wire format stays behind `chat-protocol.ts` and is pinned by the gated live test `chat-cli-contract.live.test.ts` (CLI 2.1.353, `chat-cli-version.ts`). Off by default: Settings `taskView` absent or `terminal` closes both routes (`chat-guard.ts`: operator-route guard semantics, refused outright while any origin is trusted). One writer per session (DO-NOT #5): `ChatManager.isLive` is true from the start of a start until the child's `exit`; `terminal/pty-gate-compose.ts` composes that verdict with the assistant create gate on the PtyManager instance and refuses any pty spawn (also the Claude-spawn routes) while a chat is live; the launch/fork refusal, `start-in-terminal`, `assistant-work`, terminal prewarm and paste answer 409 `chat_session_running`; a chat start answers `terminal_session_running` when a pty exists, is stopping or may be stranded (`chat-checks.ts`). Close, backlog, delete and the project-delete cascade end the chat (`chat-registry.ts`). `liveChat` rides on task reads like `liveSession` (`external/_shared/live-chat.ts`). The conversation lives in server memory only (history after a restart is a later unit); the isolated E2E stack replaces the CLI with `chat/fixtures/fake-claude.mjs` through `SHIPWRIGHT_CHAT_CLI_OVERRIDE` (honoured only with `SHIPWRIGHT_E2E_ISOLATED=1`, loopback bind and a script inside that folder).

**Wake tasks (wake-session WU 4, FR-01.78):** the same route starts a claimed task of kind `wake` (an internal task Leadwright's daemon makes when an assistant wakes). `POST /api/external/tasks` with `leadTaskKind:"wake"` needs the daemon token (`external/tasks/wake-create.ts`; no project, cwd defaults to the leads folder) and any create may carry an idempotency key (`core/task-idempotency.ts`; key + body hash stored on the row, same key + other body = 409). The launch-spec check consumes Leadwright CLI contract version 2 (`allowedTools` are permission rules, `assistant-start/launch-spec-rules.ts`; the row's kind must equal the spec's). `start-auth.ts` puts the verified caller in the request context (`startCaller`); liveness adds `lastActivityAt`; `POST /api/external/tasks/:id/wake-close` (`assistant-start/wake-close.ts`, daemon token only) marks the task done and ends its pty, and the token-less `/close` ends a wake task's pty after a grace. The client hides wake tasks from every list (`lib/wakeTasks.ts`) and shows them under the assistant page's Doing now (`AssistantWakeNow`); done ones are pruned beyond 60 per assistant (`core/wake-task-retention.ts`). `types/leadwright-vendor-revision.ts` records the vendored Leadwright revision and the minimum compatible one.

**Approved answers and Approve (wake-session WU 5, FR-01.79):** the answer route (`external/assistant-answer/`, contract version 2) types a `proposes` watcher's answer only for a request carrying `itemId` of a `watcher_answer` item the operator approved (`decidedBy` `you` or `operator-turn:*`, state `approved` or `executing`) for this task and turn with a matching sha256 and length (`answer-item-check.ts`). The id is stored durably in `<dataDir>/assistant-answer-items.jsonl` (`answer-items.ts`, `writing` fsynced BEFORE the terminal write, `written` after): a replay answers 200 `already_sent` with the stored result, an unfinished one 409 `send_indeterminate`. `POST /api/org/items/:id/approve|decline` need the item `rev` and call `item approve|decline --if-match <rev>`; the list route adds `rev`, `decidedBy`, `consentText` and, for a watcher answer, `answerLength`, `answerSha256` and the verified full text read from Leadwright's kept file (`routes/org-watcher-answer-file.ts`). The Inbox button says what Approve executes (`assistantItemModel.approveLabel`). Any create with an idempotency key needs the daemon token. Both Leadwright schemas are vendored at e5ea56f; item state `executing` is not in them yet (re-vendor with Leadwright 5).

### 2. Reading transcripts (stateless, poll-based)

The transcript endpoint is stateless (rule 4): clients pass `GET /api/external/tasks/:id/transcript?fromByte=<offset>&expectFingerprint=<fp>`, so multi-tab support works by construction with no server-side offset cache. The read is POSITIONAL — `core/session-jsonl-io.ts readTailFromDisk` moves only `[fromByte, EOF)` off disk, never the whole file — and runs through the EOF the open handle's own fstat observed, so a concurrent append defers to the next poll while a concurrent truncation re-stats and clamps. UTF-8-safe byte slicing cuts on linefeed boundaries only (rule 5); EBUSY/EPERM/EACCES/ENOENT retry up to 6 attempts with 50→1600 ms backoff (rule 6), ENOENT being retryable on the read but fatal for discovery. Client polling at 1 s (`useTaskTranscript`) replaces SSE — no chokidar, no heartbeat (rules 7–8) — and it sends a real cursor: the hook accumulates deltas through the pure `accumulate` fold (replace on `fromByte 0`, append on `fromByte === cursor`, otherwise drop and rewind), with a whole-file resync every 60th poll because `rotated` only fires on a shrink. `readChunk` returns the `JsonlLocation` it resolved and accepts a pre-resolved one, so a transcript, Mission-context or Inbox cold-path poll walks `~/.claude/projects` once rather than twice. Auto-scroll is CSS-first (`overflow-anchor: auto`) with `useAutoScroll` as the safety net.

### 3. The Inbox (detecting a session that needs the user)

`core/inbox-derive.ts deriveSessionInbox()` (cache key `(sessionUuid, mtimeMs, dismissedKey, contentLength)`) unifies three detection sources with precedence `ask_tool > terminal_prompt > text_question`: (1) pending `tool_use` blocks in the JSONL; (2) `detectAwaitingUserQuestion()` — a plain-text question as the latest turn-ended assistant message (auto-clears on the next user turn, no persisted state); (3) `core/terminal-prompt-detect.ts extractTerminalPrompt` over the live `@xterm/headless` mirror (`PtyManager.peekTerminalText`, a post-pass outside the mtime cache) for a waiting `AskUserQuestion` picker that never reaches the JSONL (best-effort, live-mirror-only). Inbox cards pass `{ focusTerminal: true }` nav-state. Detail: decision_log ADR-113.

The cross-task aggregator (`external/inbox/_derive.ts` + `routes.ts`, `AggregatedEntry` union in `_types.ts`) layers further written or derived kinds on top, among them `lead_question` (FR-04.17/18/19, iterate-2026-09-01-lead-question-inbox), the webui half of a cross-repo feature with sibling repo leadwright. Unlike the other three (derived from a JSONL/terminal read, all carrying `bestEffort: true`), a `lead_question` is WRITTEN — `external/inbox/_lead.ts` `appendLeadQuestions()` scans every non-`done`/`launch_failed` task for a `<!-- lead-question:TYPE -->` marker leadwright puts at the top of `description` (a verbatim, independent mirror of leadwright's own detection regex per DO-NOT #7 — no cross-package import), strips it (FR-04.37 outbound: the marker never reaches the rendered card), and surfaces the remaining body as a fact, not an inference — no `bestEffort` field. A task's lead_question is suppressed once `poFeedback` is set OR its synthetic `lq-<taskId>` id is in `dismissedToolUseIds` (both reused fields, not new schema); the suppression is per-TASK, not per-question — see `_lead.ts`'s header comment for the contract. On the client, `client/src/lib/leadQuestionApi.ts` adds `LeadQuestionInboxItem` (extends the same `InboxItemBase` the other three now share via a base/common split in `client/src/lib/inboxItemTypes.ts`, split out of `externalApi.ts` — grandfathered at the bloat ceiling) and `answerLeadQuestion()`, which PATCHes `poFeedback` with the PO's text plus a generic `<!-- answered-at:<ISO> -->` timestamp marker (per-question-type answer decoding stays leadwright's own concern, FR-04.18, not webui's). `pages/inbox/InboxCard.LeadQuestion.tsx` (`LeadQuestionCard`) renders it with an inline answer `<textarea>` + Send/Dismiss — the one deliberate, narrow, documented exception to the Inbox Fence (`inbox-no-writepath.test.ts`): a lead_question is not a live Claude turn, so there is no pty to protect, and the PATCH goes over the same ordinary REST surface the Edit Task dialog already uses. `InboxCard.tsx`'s `inboxItemKey()`/`InboxCard()` dispatchers gained a `never`-typed `unhandledInboxItemKind()` exhaustiveness guard so a future kind left unhandled is a compile error, not a silent wrong-card render.

### 4. Persistent state & configuration

State lives in three `proper-lockfile`-guarded files under `~/.shipwright-webui/` (ELOCKED → HTTP 409): `projects.json` (registry), `sdk-sessions.json` (task store, schemaVersion v1–v4, additive write-on-touch migration per ADR-038/044 — v4 adds the optional `boardColumn` override; rule 15), and `settings.json`. `SdkSessionsStore.persist()` re-reads and 3-way-merges under the lock, then writes atomically (tmp+rename) via `core/sdk-sessions-merge.ts`, so two webui instances sharing `~/.shipwright-webui` can't clobber each other's rows (rule DO-NOT #6). Stack profiles resolve in three steps: `SHIPWRIGHT_PROFILES_DIR` → `SHIPWRIGHT_MONOREPO_PATH/shared/profiles` → bundled `server/profiles/`.

Project configuration is read-only: `<project>/.shipwright-webui/actions.json` overlays the bundled `default-actions.json` (`core/project-actions-loader.ts` + `actions-substitute.ts`), `<project>/shipwright_run_config.json` is consumed via `core/run-config-reader.ts` — the v2 read surfaces the optional `mode` (`multi_session | single_session`, absent or unrecognised→`standalone` (`DEFAULT_RUN_MODE`, not a drivable run) via `resolveRunMode`, an unrecognised value dropped+warned rather than rejecting the config) — and `shipwright_model_config.json` is consumed through `core/model-tier-config-reader.ts` from the main Git root (so a linked worktree cannot show a stale copy). New Iterate reads effective `plan_review` and `review` defaults only when its start form mounts; action schemas own the supported opt-in launch overrides. The WebUI **never** writes framework-owned run or model config (rule 12).

### 5. The Task Board (column decoupled from liveness state)

The Task-Board column is a sticky, user-owned status (`boardColumn ∈ {backlog, in_progress, done}`, server type in `core/board-column.ts`), decoupled from the machine-derived liveness `state` (rule 23). The board groups by `resolveBoardColumn(task) = task.boardColumn ?? deriveBoardColumn(state)` (`client/src/lib/boardColumnApi.ts`), so a task with no override falls back to the historical state→column mapping (zero behavior change without a drag) while a live task can be parked in any column and still show its Resume CTA + liveness badge (both key off `state`). Drag-and-drop lives in `TaskBoardColumns.tsx` (`@dnd-kit/core`; mouse-distance / touch-press-delay / keyboard sensors). The **sole** column write surface is `POST /api/external/tasks/:id/column` (sets `boardColumn` only — JSONL/state untouched; 400 `invalid_column`, 409 ELOCKED); `/close`, `/backlog`, `/reopen` sync it inline so a prior drag can't strand a card. **Exception (ADR-204):** a terminal `done` card is locked in *every* column, so moving it OUT of Done routes through `boardColumnApi.moveReopensTask(state, target)` → `POST /reopen` with the dropped `{ column }` (state → `draft`, lands unlocked) — `/reopen` is a *lifecycle* command allowed to set `state`; rule 23 only forbids `/column` from doing so. Columns and List view default to last-modified-descending (`client/src/lib/taskSort.ts`).

### 6. Write surfaces

Beyond the state files in §4, every in-project write flows through `realPathGuard` (symlink-escape refusal, null-byte reject) and uploads add a `Content-Length` pre-check. The Preview dev-server spawn uses `shell: false` exclusively through `core/preview-session-manager.ts` (rule DO-NOT #9/#10). The base write set is the list below; area-specific writes are the rule lines under Standing rules (Write surfaces, Tasks and board, Reminders, Org and leads, Campaigns, Preview and profiles, Security and CI), and the assistant ledgers are in §1:

- `~/.shipwright-webui/{projects,sdk-sessions,settings}.json` — registry / task-store / settings, `proper-lockfile`-guarded (ELOCKED → 409).
- `<project>/.shipwright-webui/actions.json` — stub create + upload/reset (FR-01.27).
- `<project>/.shipwright-webui/<slug>.code-workspace` — idempotent VS Code bootstrap, POST `/api/projects` only (ADR-059).
- `PUT /api/external/projects/:projectId/file` — markdown-only project-file write: `.md`/`.markdown` allowlist, `realPathGuard`, content-hash `If-Match` (409 on drift), atomic tmp+rename (FR-01.35 / ADR-155).
- `<task.cwd>/.shipwright-webui/pastes/img-<unix-ms>-<hex>.<ext>` — embedded-terminal image paste (magic-byte sniff, 8 MiB cap, keep-last-N; ADR-067), plus an idempotent `.shipwright-webui/` append to `<task.cwd>/.gitignore` (a legacy `.claude-pastes/` line already counts as covering).
- `~/.shipwright-webui/terminal-scrollback/<taskId>.{log,snapshot}` — scrollback + cell-state snapshot, rotated at `SHIPWRIGHT_TERMINAL_SCROLLBACK_MAX_BYTES` (default 1 MiB); dir `0o700` / files `0o600` (POSIX only); UUID-validated, realpath-at-op on `clear`/`rotate`, TTL daily sweep (≤100 groups, skips active tasks) (ADR-068-A1 / 087 / 088).
- Campaign lifecycle `status` `draft → active` flip via `core/campaign-write.ts setCampaignStatus` — `status.json` top-level `status` else `campaign.md` frontmatter, `.weblock` atomic; the ONLY webui write to campaign *state* (`campaign_init.py` / `campaign_progress.py` own the rest) (ADR-148 / FR-01.33).
- `${registryDir}/dismissed-campaigns.json` — webui-owned board dismiss/restore flag (`dismissed-campaigns-store.ts`), a quittance NOT a producer write (FR-01.33, PR #126).
- `POST /api/external/projects/:projectId/design-feedback` — the single-session design-gate round-feedback write: `<project>/.shipwright/designs/design-feedback-round{N}.md` (N disk-derived via `core/design-feedback.ts computeNextRound`; heading round normalized; `.md` contract-guarded + size-capped; exclusive `wx` create so two tabs don't clobber; transient gitignored scratch — never run_config/`run_loop_state.json`/JSONL). The paired reads `GET /design-gate` (`core/run-loop-state-reader.ts` derives the gate from `.shipwright/run_loop_state.json`) + `GET /designs/:rest{.+}` (serves the emitted viewer as text/html, `.shipwright/designs/`-rooted path-guard) are read-only (FR-01.45).
- `~/.shipwright-webui/deploy-status.json` + `deploy-swap.log` — the durable production-deploy verdict written by the detached swapper (`scripts/deploy-swap.mjs`), since the caller usually dies before it can report (ops tooling; no app-runtime write).
- **Central webui data (iterate-2026-10-30-central-data-default)** — the webui's own per-project files (`actions.json`, `pastes/`, `.code-workspace`) resolve via `core/project-data-dir.ts` to `<registryDir>/projects/<id>/` (`registryDir` = `~/.shipwright-webui` or `SHIPWRIGHT_DATA_DIR`) unless the project has the stored opt-in `shared: true` (then `<repo>/.shipwright-webui/`). `actions.json` reads central-first, falling back to the legacy in-repo file; `core/project-data-migrate.ts` + `POST /api/projects/:id/migrate-data` move legacy files centrally (copy, verify, delete, never overwrite). No repo-write protection: the user's own repo edits (markdown `PUT /file`, design feedback, triage, campaigns) work for every project. `terminal/data-target.ts` redirects image paste (task matched by project id OR by cwd inside a non-shared repo); `append-gitignore` answers `409 data_not_in_repo`; `updateAutonomy` touches `shipwright_run_config.json` only if it exists. No Shipwright plugin is required (a default launch carries no `--plugin-dir`). Guards: `server/src/test/central-data-default.test.ts`, `central-data-default.extra.test.ts`, `project-data-dir-invariant.test.ts`.

The WebUI never writes into `~/.claude/projects/` (rule DO-NOT #1) — title sync is `--name` at launch, never JSONL mutation.

### 7. The embedded terminal (pty over WebSocket)

`GET /api/terminal/:taskId/ws` (via `@hono/node-ws`, the codebase's WebSocket surface — ADR-067) is the authoritative ensure-or-create entrypoint for the per-task pty owned by `core/terminal/pty-manager.ts`. Writer ownership binds to the live WS connection identity (cleared on close/error so a new attach can become writer; WS ping/pong reaps stale writer slots). An **attachment-gated** idle ceiling (default 12 h via `SHIPWRIGHT_TERMINAL_IDLE_TIMEOUT_MS`, `terminal/idle-reaper.ts`) reaps the pty only when NO WS client is attached — armed on last-detach, disarmed on attach — so a session a user is watching is never reaped however long Claude waits. Outbound is drop-while-saturated past the `WebSocket.bufferedAmount` cap. `POST /api/terminal/:taskId/spawn` is an idempotent prewarm. The Origin gate matches the CORS loopback posture (remote access would need additional auth). `terminal/spawn-env.ts buildSpawnEnv` stamps `SHIPWRIGHT_WEBUI=1` (authoritative, after the caller-env merge) so `/shipwright-run` can detect the launch surface, and strips inherited `CLAUDE_CODE_CHILD_SESSION`-style markers so embedded `claude` launches top-level and writes a flat `<uuid>.jsonl`. Auto-launch: `LaunchCoordinatorContext` dispatches a monotonic `launchToken`; `EmbeddedTerminal` sends `commands[shellKind]` + a carriage return over the WS after a prompt-readiness handshake (250 ms quiesce, 3 s cap), cancelled on reader-role / unmount / 30 s.

### 8. Terminal replay (cell-state snapshots)

Replay evolved ADR-068-A1 → 088/089 → 087 (retired chunked replay) → 092 (closed the live-pty re-attach regression). **Current flow:** on each `onOpen` the server pauses the pty and resolves the snapshot **live-mirror-first, disk-fallback** — `ptyManager.serializeMirrorIfLive(taskId)` (in-memory `@xterm/headless` mirror) else `snapshotStore.read(taskId)` (written by cleanup-time `finalizeMirrorSnapshot` or detach-time `flushMirrorSnapshot`) — emits exactly ONE `replay_snapshot` envelope `{data, cols, rows, terminalVersion}` (envelope v2, xterm 6.0 exact-pinned; rule 22), then resumes; the client writes it once via `term.reset()` + `term.write(data)` + `term.scrollToBottom()`. On last detach (`detachAndCount` → 0) `flushMirrorSnapshot` persists to disk WITHOUT disposing the pty (server-restart resilience). No snapshot (missing / version-mismatch / `headless-probe.ts` import failure) ⇒ blank terminal + live shell (deliberate). Done / `launch_failed` tasks skip spawn+attach and get a `replayOnly` `ready` + snapshot + clean close ("Session ended" banner). Legacy chunked envelopes are RETIRED; stale-server frames dropped client-side. Scrollback append is `fs.appendFileSync`; rotation is a `p-queue`-serialized 3-state machine; `POST /clear-scrollback` and `DELETE /tasks/:id` (cascade-clears scrollback + snapshot) are the destructive paths. The terminal renders a faithful truecolor light/dark palette mirroring Claude Code's theme (`claude-theme-reader.ts` + the `terminal-appearance` route, `xterm-theme-options.ts` / `useTerminalAppearance.ts`; supersedes ADR-067's brand clamp), heals mid-stream WebGL atlas corruption via `webgl-atlas-repaint.ts`, and pans via a synthetic `WheelEvent` on touch.

### 9. Single-session pipeline mode

When `run_config.mode = single_session`, a run renders as a campaign-like card instead of a plain task: `external/PipelineLaneCard.tsx` (mode selector) → `external/SingleSessionRunCard.tsx` (progress bar via `lib/pipelineProgress.ts` + phase checklist + one `external/MasterRunLaunchButton.tsx` Launch/Resume CTA → `useLaunchMasterRun`). The server builds the `/shipwright-run` command in `external/launch/master-run-branch.ts` (body-only `masterRun`, `single_session`-gated, fail-closed, `409 master_run_already_attached`); the client wrapper is `lib/masterRunApi.ts`. `multi_session` / legacy runs keep `MasterTaskCard`. The design-gate review host (§6) reuses `MasterRunLaunchButton` as its Resume CTA (`DesignGatePanel` / `MockupReviewOverlay`, `useDesignGate` / `designReviewApi` over `external/design-review/*`). (Campaign `webui-pipeline-convergence`, W1–W3.)

### 10. Client-side rendering

The virtualized `BubbleTranscript` persists per-row measurement sizes to `localStorage["webui.virtualizerCache.<sessionUuid>"]` (schemaVersion 1, JSON, capped at 1000 entries) so revisiting a long session avoids the slow-scroll-up estimate-vs-measure cascade (ADR-066). Writes fire on `pagehide`, every 5 s, and unmount; the cache is pruned to active event keys before write and rehydrated on mount via TanStack Virtual's `initialMeasurementsCache`; a cold-cache one-frame warmup raises `overscan` so visible rows mount + measure first. This is browser-local — no server involvement. Motion is token-driven (A20 / FR-01.64); under `prefers-reduced-motion` every screen renders its complete final state.

**Transcript sub-tab retired (iterate-2026-08-13-mission-mobile-visual).** `TaskDetailPage` no longer routes to `BubbleTranscript` at all — the desktop `Tabs.List`/`Tabs.Content` switch (Transcript vs. Terminal) is gone; the center pane unconditionally renders `EmbeddedTerminal`. Mission's `MissionActivityFeed` (`external/mission/MissionActivityFeed.tsx`) now covers the "what happened" narration ground with richer, per-event cards, reusing `BubbleTranscript/MarkdownChunk` for safe markdown rendering. `BubbleTranscript.tsx` itself and its virtualizer-cache mechanics above are therefore currently unreached from any route — kept as a tested, still-correct component (covered at the component level, not via a live page) rather than deleted, since the sub-pieces (`MarkdownChunk`, `BubblePills`, `PrLinkCard`, `StopHookCard`, ANSI handling) remain load-bearing for their new consumer.

### 11. Read-only observers (Triage, Compliance Grade)

Two features are pure consumers of producer-owned files under `<project>/.shipwright/`:

- **Triage Tab** — read consumer + status-flip producer over `triage.jsonl` (ADR-101/106). Five `/api/triage/*` endpoints (`counts`, `:projectId` list, `promote`/`dismiss`/`snooze`). The list is a TS port of `shared/scripts/triage.py read_all_items` (last-status-wins, **record-boundary recovering**, Python-fixture-parity-gated), reading the **union tracked ∪ gitignored `triage.outbox.jsonl`** with status flips residence-derived (ADR-166) and each item annotated `pendingDelivery` (ADR-169) + `campaignSlug`/`campaignStatus`. Promote is a cross-store transaction (idempotent retry + orphan-promote guard); a 5 s mtime cache fronts reads; per-project fault isolation via `Promise.allSettled`. **Fix now** copies the producer `launchPayload` (`stripControlChars` byte-port; ADR-116) to the clipboard — never a server launch (rule 1); **Start Campaign** performs the `draft → active` write (§6). All fields render as plain text (XSS-safe). The Triage Detail modal additionally recognizes file-path-like tokens in `evidencePath` and free-text `detail` (`lib/extractFileMentions.ts`, regex-based, no I/O) and renders them as `FileLink`s; clicking one opens `TriageFilePanel` as a second column beside the existing detail column (widened `Dialog.Content`, not a second overlay), reusing the already path-guarded `SmartViewer` — read-only, no new write surface.
- **Compliance Grade** — read-only observer of `compliance/dashboard.md` (FR-01.43); the WebUI never writes it. `core/compliance-reader.ts` (`parseDashboard`, pure + fixture-tested) extracts the badge fields and slices the "Control Verdict" + "CI Security" markdown sections (excluding the dead-in-browser artifacts links). `GET /api/external/projects/:projectId/compliance` (`external/compliance/routes.ts`, mounted read-only; `{status: missing|invalid}` on graceful absence) feeds `lib/complianceApi.ts` + `useProjectCompliance` (30 s poll, `retry:false`). `ComplianceGradeBadge` (A→emerald / B→amber / ≤C→red) renders on the Projects table and the single-project board header; clicking opens `ComplianceDetailModal` (Radix Dialog), whose body renders the two slices via `DocumentMarkdown` (react-markdown + remark-gfm) 1:1 with the dashboard.
- **Ship's-Log Documents panel** — read-only observer curating four groups of a project's own docs (FR-01.60, iterate-2026-08-31-shipslog-documents-panel): Requirements (per planning-section `spec.md`, dynamically discovered), Iterate mini-specs (flat `.shipwright/planning/iterate/*.md`, search-filterable), and a fixed 5-row Agent Docs / Compliance curation each (skip-if-missing, no error row). `core/shipslog-docs-reader.ts` (pure fs reader, `pathGuard`+`realPathGuard` on every path even though none is client-supplied) backs `GET /api/external/projects/:projectId/shipslog-docs` (`external/shipslog-docs/routes.ts`); `ShipsLogDocumentsPanel.tsx` + `ShipsLogSpecsTabs.tsx` (`@radix-ui/react-tabs`) + `ShipsLogDocList.tsx` render it as the Ship's-Log page's new right column (2fr:1fr grid, `ShipsLogPage.tsx`), each row opening the existing `SmartViewerModal`. No new write surface — but it DID surface and fix a latent gap in an existing one: `SmartViewer.tsx`'s Edit-button gating (§6's `PUT /file`) was coupled to the `popOut` prop, so a modal-nested viewer (`SmartViewerModal`, `TriageFilePanel`) never showed Edit; `onSaved` is now always wired, decoupling Edit from pop-out (only the "Pop out" affordance itself stays non-recursive). `MarkdownEditorBanners.tsx` also gained a global "saved to disk only, not committed" notice across every `MarkdownEditorModal` use.
- **Codex model catalog** — a global (not project-scoped) read-only observer of the Codex CLI's own model catalog (iterate-2026-09-19-codex-model-catalog, follow-up to shipwright#471/#473). `core/codex-models-probe.ts` shells out to `codex debug models` via the same `defaultRunShim` win32-`.cmd`-shim pattern `readiness-probe.ts` already uses for `codex --version` (needs no auth — verified empirically), filters to `visibility==="list"` entries whose `slug` also passes the existing `CODEX_MODEL_SLUG_PATTERN` gate, and discards the large per-model payload (reasoning-level metadata, multi-KB prompt text) before it ever leaves the server. `GET /api/codex-models` (`routes/codex-models.ts`) wraps this in its own in-memory TTL cache (5 min success / 30 s failure, deliberately separate from readiness's own cache lifetime) and always returns HTTP 200 with `status: ok|stale|unavailable` — never blocking the launch form. `ModelTierOverrideFields.tsx`'s two Codex model fields (Plan review, Review — the former Implementation-model field was removed, iterate-2026-09-26-codex-model-field-removal) consume it via `useCodexModels()` (called unconditionally to satisfy the rules of hooks; the *fetch* is gated on `runtime === "codex"`) as a shared `<datalist>` combobox, free text always still accepted. No new persisted state (in-memory cache only, lost on restart) and no change to server-side launch validation.

## Standing rules

Current-state rules, one line per rule, grouped by area. The reasoning behind each is in `decision_log.md` (keyed by `Run-ID:`); the commit trail is in git.

### Write surfaces

- `POST /api/triage/:projectId/amend` is a Triage write route (inline Edit-in-place in the Triage Detail modal); the reader resolves `amend` events for Python parity.
- `DELETE /api/projects/:id` cascade-removes every task of the project (store row, best-effort scrollback and snapshot; `core/cascade-delete-project-tasks.ts`) and returns `{ ok, deletedTaskCount }`.

### Server and network

- `SHIPWRIGHT_NETWORK_PROFILE` (`local`, `tailscale` or `open`) selects the bind and proxy posture through `resolve{NetworkProfile,TailscaleIp,ProxyTarget}.ts`, and the Vite proxy follows it.
- Hono serves `client/dist/index.html` as the SPA fallback for every non-`/api` GET; `SHIPWRIGHT_STATIC_DIR` is the test seam.
- PR open/merged status is read through `gh` with `shell:false` (`pr-status/` sub-router, `core/pr-status.ts`).
- Video is streamed by the separate Range-capable `/media` route (`media/` sub-router, `VideoRenderer.tsx`); `/file` stays atomic.
- Windows `.cmd` and PATHEXT resolution never uses a platform shell: `cli-compat.ts` and the bootstrapper (`lib/win32-spawn.mjs`, a verbatim mirror guarded by a server-side parity test) resolve through `resolveSpawn` (binary discovery in `core/claude-bin-resolver.ts`), and their `nosemgrep` suppressions were deleted rather than registered.

### State and locks

- The `sdk-sessions.json` and `decisions-proposed.md` locks state `stale` and `realpath` explicitly from the vendored `claim-record-lock-contract.json` (`core/claim-record-lock.ts`), not from `proper-lockfile` defaults.
- `core/triage-lock.ts` uses a `.weblock` disjoint from the producer's lock and is taken once per write; a nested double lock self-deadlocks.
- `core/jsonl-records.ts` is the single record-boundary authority for append-only logs: readers (`triage-raw.ts`, `triage-store.ts`) RECOVER concatenated records instead of dropping the line, and corruption is surfaced as bounded metadata at the `triage-board-read.ts` boundary.
- The record-boundary contract also covers the event log: `recordsFromLines` serves all three projections over `shipwright_events.jsonl` (`event-log-reader`, `run-data-join projectGradeTrend`, `campaign-events`) so a concatenated line yields every record; the WebUI never writes that log.
- Every event-log reader goes through one assembler (`core/event-log-assemble.ts`, `event-log-files.ts`; origin/main via `mission-context/ref-event-log.ts`) over the legacy `shipwright_events.jsonl`, `shipwright_events.archive/` and `shipwright_events.d/`, with per-file status; doc bullets under `decision-drops/bullets/` are read by `core/doc-bullets.ts`.

### Tasks and board

- User-owned task states come from a global Settings list (`core/task-states-store.ts`, `/api/task-states`, stored in `${registryDir}/task-states.json`) beside the technical session state; `boardColumn` stays the sole column source. `GET /api/triage/:projectId` returns open items only unless `?status=all`.
- Server `DESCRIPTION_MAX_LENGTH` (6,000) has one source (`external/_shared/helpers.ts`); create, edit and triage-promote all reject an over-cap description with 400 and never truncate it.
- Move-to-Backlog sends an in-progress task to `draft`; `taskLifecycle.ts` is the client's lifecycle source of truth, and the transcript poller stays sticky on `draft`.
- `client taskEditability.ts` and `server core/task-editability.ts` stay in parity; PATCH freezes the four launch fields once a task has started.
- Re-open (`done` to `draft`, session kept) is a lifecycle command reached from `TaskCardMenu.tsx` and `taskReopenApi.ts`; the column drop path is in section 5.
- PATCH `poFeedback` is PATCH-only, never frozen once a task has started, and has the same 6,000-character cap as `description`; POST `leadParentTaskId` soft-drops an empty string; `GET /api/external/tasks?tag=` is an exact-match filter applied before the `findManyByUuid` filesystem walk (a cheap lookup, not an atomic check).

### Claims

- A claim-authorized `POST /launch` arms `--tools <allow-list> --permission-mode dontAsk` (`claim-executor-permissions.ts`); `claim-permission-perimeter-assert.ts` answers 409 to any claim-authorized launch that is not armed. Manual launches are unchanged.
- The claim HOLDER may (re)launch a claimed task, after a fresh-from-disk row re-read (`sdk-sessions-refresh.ts`) and `claim-holder-gate.ts` (24 h window).
- `ExternalTask` carries leadwright's extension fields, some user-creatable and some daemon-owned (`claimedBy` et al.); the daemon-owned ones are never browser-writable, and a write against a claimed task answers 409 `task_claimed`.
- `TaskCard` shows one assistant pill (`TaskCardAssistantPill.tsx`) naming the claim holder, else the `lead:` origin, by its org-chart name through the cached `useOrgChart()` query (`lib/assistantOwner.ts`); it is read-only and replaced the claim chip.

### Chat engine

- A chat child never runs in a pty and never beside a terminal of the same task; the check is `ChatManager.isLive` (true until the child's `exit` event, a `starting` entry is registered synchronously) plus a synchronous pty re-check right before the spawn. The create gate is composed, never replaced (`pty-gate-compose.ts`, installed by `wireChat` BEFORE `wireAssistantStart`; pinned by `chat-wiring.test.ts`).
- The chat child's env is `buildSpawnEnv` plus the assistant-work strips (`chat-env.ts`); `--permission-mode` is always passed and `bypassPermissions` is not a mode the engine can emit or accept (a CLI that reports it is killed, `bypass_detected`).
- A WebSocket upgrade through `@hono/node-ws` reaches the app WITHOUT `Sec-Fetch-Site`, so the guard decides on the Origin: only the WebUI's own origin (the server port; plus the Vite port in `--vite-dev`) passes. The isolated E2E harness serves the client from another port, so `chat-engine-ws.spec.ts` opens its sockets from a page on the server's own port.
- Retained size (E-13): the whole conversation, per item (`chat-budget.ts`); over 8 MiB the oldest bodies become stubs. A refused upgrade is a bare status (node-ws): unknown task 404, untrusted folder 403, set by a middleware before the upgrade.
- Lifecycle rules: regression_guards.md `#rule-1-chat`.
- `server/src/chat/fixtures/*.stream.txt` are sanitized recordings of the live contract test (placeholder paths, synthetic UUIDs); `chat-fixture-sanitize.ts` is the one place that scrubs them.

### Terminal

- A closed task's one-shot replay envelope appends an interaction-mode teardown suffix (`replay-snapshot.ts`); `useTerminalSocket.ts` reconnects on Reopen/Retry (socket-identity-guarded, no remount).
- A reader-role terminal connection reaches the shared pty only through the `{type:"mouse"}` WS envelope (SGR mouse reports for scroll/copy, `terminal-mouse-report.ts`), re-validated server-side ahead of the writer gate; `{type:"data"}` stays writer-only.
- The pty spawn env sets `CLAUDE_CODE_NO_FLICKER=1` by default (`server/src/config.ts`); `SHIPWRIGHT_TERMINAL_NO_FLICKER=0` turns it off.
- The embedded xterm runs with `convertEol:false`; `true` smears the left column (`embedded-terminal-convert-eol.test.ts`).
- The Resume CTA has no activity gate; auto-inject is a one-shot guard and Copy-Resume (`lib/clipboard.ts`) is the manual path.
- The coarse-pointer `TerminalKeyBar` writes Esc, Tab, Ctrl-C, arrows and Enter to the pty through the existing writer frame, as a sibling of the persistent terminal canvas.
- Touch scroll routes buffer-first (`touch-scroll.ts`): the normal buffer pans scrollback with `scrollLines` even while mouse tracking is on; mouse tracking in the alt buffer gets a pixel-mode synthetic `WheelEvent` on `term.element`, never arrow keys (Claude reads those as history navigation).
- Terminal repaint after resize or re-show uses two complementary mechanisms wired by `useTerminalResize.ts`: data-driven `repaint-on-settle.ts` (refresh on each `onWriteParsed` until the redraw settles) and data-independent `activation-repaint.ts` (130 and 350 ms trailing passes on tab activation and visibility/focus, which also call `handle.healAtlas`); an idle session needs the second.
- The embedded xterm renders through its DOM renderer BY DEFAULT; WebGL is an opt-in Settings checkbox (`terminal-renderer.ts`, `createEmbeddedXterm` takes the renderer as a parameter) and `?terminalRenderer=` or `localStorage["shipwright:terminal-renderer"]` override it. `term.refresh` cannot heal a corrupt WebGL glyph atlas on a multi-page atlas (`clearTexture()` early-returns on page 0), so the earlier heals are kept but never relied on.
- `useTerminalSizeSync.ts` `syncSizeNow` (safeFit plus resize) fires on the ordered WS right before the launch command (`useAutoLaunch` `onBeforeDispatch`), so Claude renders at the client's real width and not the pty's default 120 columns; a writer-gated convergence runs after replay (`useReplayDrainGate`).
- OSC 52 is the SOLE terminal copy path (`terminal-osc52.ts` decodes and writes through `copyText`) and it DENIES read requests; Ctrl+C passes through as SIGINT, and the WebUI has no copy interception or copy-on-selection of its own.
- `isRightButtonMouseReport()` (`terminal-mouse-report.ts`) filters RIGHT-button mouse reports out of the terminal `onData` sink, so Claude does not paste over the browser's context-menu Paste; left, middle and wheel are still forwarded.
- `PtyManager.spawn` throws a typed `PtySpawnFailedError` on a node-pty CreateProcess failure; the WS-upgrade and prewarm callers degrade cleanly (`task_cwd_unusable` 409 or a neutral `pty_spawn_failed` 500), never an uncaught Windows error 267.
- The terminal WS reconnect schedule never terminates, except that a clean 1000 close of a replay-only attach is not reconnected (ADR-117, `useTerminalSocket.ts`) (`client/src/hooks/wsReconnectSchedule.ts`: ramp, 5 s tail, 30 s slow tail, stuck-CONNECTING watchdog), and `wsLiveness` revives a stale socket through the one `reviveIfStale` probe on every resume signal: focus, visibility, `online`, a clock-drift wake (`wsWakeDetector.ts`) and a keydown or pointerdown after `WS_INTERACTION_STALE_MS` of inbound silence.
- A dimension-less `{type:"redraw"}` terminal WS frame routes to `PtyManager.forceRedraw`, which re-applies the pty's current size to raise SIGWINCH after a snapshot replay (the no-op resize dedupe stays); Claude Code repaints differentially, so a restored grid it never drew keeps stale characters.
- Dropped terminal-WS bytes are RESYNCED, never repainted over: `terminal/backpressure-telemetry.ts` accounts and logs every drop, and a dimension-less `{type:"resync"}` frame drives `performResync` on the attach pause, buffer, flush order behind a CAN+CUP preamble, because xterm `reset()` leaves the parser mid-sequence.
- The pty keeps a writer-stuck watchdog and a per-task pause refcount (`terminal/pty-manager.ts`), so several tabs can pause and resume one pty without racing.
- `replay-snapshot.ts` re-emits the mouse-mode set (including SGR `?1006h`) in the replay envelope so a restored terminal keeps mouse reporting.

### Client and viewers

- HTML files (`SmartViewer/HtmlRenderer.tsx`) render in an iframe sandboxed WITHOUT `allow-same-origin` and with an injected CSP (connect/form none); the xterm `WebLinksAddon` opens only http(s) links, through `openTerminalLink`, in a new noopener tab.
- A failed list fetch shows the shared `ListLoadErrorState` (retry), never the onboarding empty state.
- SmartViewer's markdown editor round-trips top-level raw HTML verbatim (`RawHtmlBlock` node, restricted to the document's own top level by `RawHtmlBlockDocument`) instead of rewriting it on save.
- File preview renders markdown through the separate `DocumentMarkdown` renderer (controlled HTML) and pops out to the `PreviewPage` route.
- The markdown editor's envelope preserves frontmatter and line endings across the round trip (`markdownTiptap.ts`).
- The in-app markdown editor (`MarkdownEditorModal`, `MarkdownEditorToolbar`, `MarkdownDiffView`) saves through `markdownFileApi` to `PUT .../file` (section 6).
- The compact layouts keep ONE persistent `PanelGroup` mounted (`TaskDetailThreePane.tsx` resizes rather than unmounts), so the terminal subtree never unmounts across a tab or breakpoint change; `useIsCompactViewport` is the compact-band source of truth (sidebar rail at 1023 px, phone below 768 px via `useIsPhoneViewport`).
- The design-gate mockup viewer is served read-only and path-guarded (`GET /designs/*`) and the client shows it in a sandboxed iframe (`DesignGatePanel`, `MockupReviewOverlay`); its Resume reuses `MasterRunLaunchButton`.
- `useParsedTranscript` parses only the appended newline-terminated sub-region (`external/incremental-session-parse.ts advanceIncrementalParse`), byte-identical to a full `parseSessionJsonl`, so events are reused across polls.
- `pages/RootRoute.tsx` gates `/`: `FirstContact` (redirect to the permanent `/first-contact`) only with 0 projects AND 0 tasks, otherwise the board.
- User-role records carrying a subagent hand-back or other-session message parse to `kind: "handback"` (`client/src/external/parsers/handback.ts`), never to a user bubble.
- The markdown editor serializes tables, task lists, images and code fences GFM-safely (`lib/markdownEditorNodes.ts`: aligned tables, HTML fallback for non-GFM tables, collision-proof fences).
- Every design-review response carries `Content-Security-Policy: sandbox allow-scripts allow-modals` (opaque origin), and the overlay iframe has no `allow-same-origin`.

### Preview and profiles

- Preview of a project's own or user stack profile goes through `core/custom-profile-loader.ts`: the resolver names the file, it is read once under realpath containment, only dev_server fields are copied and a command policy applies; the spawn re-resolves fresh. `POST /api/adopt/scan` is read-only.
- The Intent Wizard's brief ends with an `(Intake ...)` trailer that names the stack profile first, with the user's text cleaned (`client/src/components/wizard/IntentWizard/briefIntake.ts`; name rule mirrored from the server, drift-tested), because the monorepo's brief intake reads the last `(Intake` and refuses any other name; `POST /api/adopt/scan` stays read-only while it returns short `findings` (`core/adopt-scan-findings.ts`).
- Stack profiles are surfaced read-only by the `core/stack-profiles.ts` bridge to the monorepo resolver CLI (contract_version 1 pinned by a fixture); `core/stack-profiles-create.ts` is the only write surface.
- A custom action's `slash_command` is fused with the task description as `{task.initial_prompt}` (`actions-substitute.ts`, checked by `actions-schema-validator.ts`).
- Preview spawn on Windows (`core/preview-win32-spawn.ts`) tokenizes backslash-safe, resolves PATHEXT, runs `.cmd`/`.bat` shims through `cmd /d /s /c` with discrete argv and `windowsVerbatimArguments`, keeps `shell:false`, resolves a bare argv0 via PATH only and refuses `%`; POSIX is unchanged.
- `core/win32-spawn.ts` is the win32 resolver and returns `null` for an unresolvable bare name; `core/preview-win32-spawn.ts` is a thin wrapper adding `PreviewProfileInvalidError`; win32 string paths use `path.win32` while fs candidates keep the host.

### Runtimes

- `codexIntegrationMode` (`light` or `codextender`) is orthogonal to `runtime`; Codextender mode drives ordinary `claude` through a local proxy (`core/launcher-codextender.ts`) and is gated by a liveness probe in `runtime-chokepoint.ts`.
- Codex CLI is an alternate task runtime beside Claude (per-task or global `RuntimeToggle`): launch and resume in `core/launcher-codex.ts`, thread-id discovery filename-first (`core/codex-thread-discovery.ts`), and a launch-time Codex availability gate. `core/codex-task-observer.ts` checks launch confirmation and completion/delivery without writing to the terminal. Its completion check does not replace the campaign owner or the explicit assistant answer route.

### Deploy

- The production deploy's tsx-watch kill sweep is scoped to the deploying repo (`scripts/deploy-tsx-scope.js`), never machine-wide.
- The production deploy never kills the server from inside the process it is about to kill: kill, start, readiness and the `~/.claude.json` heal run in the detached `scripts/deploy-swap.mjs` and `deploy-procs.mjs` (`taskkill /F /PID`, never `/T`).

### Campaigns

- Campaign readiness is read-only (`GET /api/campaigns/:p/:slug/readiness`, shelling out to the monorepo's `loop_claim.py readiness` in the campaign's own worktree, cached 15 s); the launch route refuses a dependency-blocked step but fails open (`readinessChecked:false`) when the probe cannot answer.
- The Campaigns lane is read-only (`GET /api/campaigns/:projectId` over `core/campaign-paths.ts`, `campaign-store.ts` and `campaign-parse.ts`; client `campaignsApi`, `useCampaigns`, `CampaignLaneCard`); the only campaign-state write is the `draft` to `active` flip (section 6).
- Campaign launch commands are built server-side from a body-only `campaignSlug` (autonomous: `campaign-branch.ts`, `useLaunchCampaign`, `CampaignAutonomousLaunchButton`) or a body-only step (`campaign-step-branch.ts`, `useLaunchCampaignStep`, `CampaignStepLaunchButton`); a campaign with a run already attached per `loop_state.json` (`campaign-loop-state.ts`) answers 409 `campaign_run_already_attached`.
- The Campaigns lane filters on the producer-owned lifecycle status (`campaign-status-json.ts`); a `draft` campaign is hidden from the lane (triage only) until started.
- Campaign step status is overlaid read-only from `loop_state.json` (`readLoopRunState`, live `in_progress`) and from the tracked event log (`core/campaign-events.ts`: overlay completions, synthesize `derivedFromEvents` when the status directory is absent).
- Dismiss and restore of a campaign card is webui-owned state, a quittance and not a producer write (`dismissed-campaigns-store.ts`, `campaign-route-helpers.ts`, `useDismissCampaign`, `CampaignDismissButton` inside `CampaignsLane`).

### Triage

- `TriageItem` carries `revisitAt` and `revisitDue` (monorepo CONTRACT_VERSION 2 parity): `core/{triage-defer,triage-contract,triage-raw,triage-validation}.ts` port the parked-entry expiry overlay; the Deferred section of the Triage tab is read-only and the `GET /api/triage/:projectId` wire shape is unchanged.
- Triage polling is owned by `useAllTriageItems`; the card and modal `useTriageDrift` observers never poll, and the saved view lives in `localStorage` `shipwright:triage-view:v1`.
- `ExternalTask.fixNowForTriageId` is optional, create-only, regex-validated and task-owned (`sdk-sessions.json`), never a `triage.jsonl` write; the client joins it on `projectId:triageId` (`useTriageTaskLinks`).

### Inbox

- The Inbox kind `phase_gate` (`external/inbox/_phase-gate.ts`) marks a task whose `phaseTaskId` is the `currentPhaseTaskId` of a `paused_human_gate` `.shipwright/run_loop_state.json` (read-only, run-config terminal-status guard) as "Awaiting your reply" even when no picker text is detectable; specific question kinds win.

### Reminders

- Reminders go through `core/reminder-cli-runner.ts` and `routes/reminders.ts` to the monorepo's `reminder_cli.py` (`GET /api/reminders/due`, `/:projectId/due`, `POST done|snooze|add`); the WebUI never writes `reminders.jsonl`, and every answer carries an explicit state, never a bare "nothing due".
- Reminders and expired parked triage share ONE `["reminders-due"]` query (`hooks/useReminders`, also the sidebar count); Start task opens a pre-filled New Task dialog and never reads the stored command.
- Reminder mail (`core/reminder-mail/`, `routes/reminder-mail*.ts`) writes `reminder-mail.json`, `-ledger.json`, `-status.json` and `.env.local` (SMTP password, write-only) in the central WebUI user folder (`registryDir`), all under proper-lockfile; a 1-minute in-process timer starts its check 20 s after boot and the claim-before-send ledger makes sending at-most-once.

### Mission

- In the Mission feed `MissionContext` stays the sole verdict source; the feed's bounded `detail`, `status` and `question` fields on `blocker`, `test` and `user-input` cards never carry raw tool output.
- Mission derives its state from durable run evidence, never from a task's pipeline identity.
- The review-record reader is forward-tolerant: `schema_version` is a floor, not a pin; an unrecognised `reviews` key maps through the same `toRow` after the pinned five and its bad entry degrades to one unreadable row, while a bad pinned entry still fails the record; a newer version, or passes under an unread record key (`gates`), add a summary caveat (`review-record-entry.ts`).
- `core/mission-context/review-record.ts` reads the per-run `reviews.json` as the PRIMARY Review source; `review-state.ts` resolves precedence and reaches its marker path only on a verified ENOENT, so a corrupt or foreign record is an integrity fault, never a downgrade.
- Mission's narrator is a pure client library (`lib/narrator-strings.ts`, `narrator-record.ts`, `narrator.ts`); the pipeline rail shows the 7 real phases with NO secure node (security is CI-sourced) and the iterate rail takes its 5-node grouping from `sessionPlan.phases[].group`.
- The Mission resolver (`core/mission-context/`) detects the session scenario by ORDERED first match and joins by the `iterate_active` pointer's own `run_id`; the durable association is a typed `task.missionContext` written once under `proper-lockfile`, and `task.runId` is never overloaded.
- Mission resolves a phase task by EXACT `phaseTaskId` (never phase or session), splits a campaign into campaign-level and single-active-unit artifacts, and never caches them, so a mid-run `status.json` change is never stale.
- Mission's lifecycle stage derives from REAL phase markers (`lib/stage-markers.ts`, `stage-derivation.ts`; `classifyEditPath` is the single edit-path authority): an incidental write (scratch, plan, notes) never claims Build, Spec needs a real spec write, and the stage is scenario-gated (UNRESOLVED is not `plain`).
- Mission's Decisions resolve from decision-DROPS plus `decision_log`, deduplicated by `run_id` with the numbered log entry winning; a drop-sourced entry keeps `adrId: null` and reads "Decided - not yet published in a release", so no number is invented. The drops directory joins `sourceRev` even while absent, and `campaign-store` carries per-step `statusSource` and `statusJsonState` so a degraded read never reads as ok.
- Mission has a THIRD run-identity source, `core/mission-context/run-id-recovery.ts`: the session's own line-terminated `Run-ID` commit footer, corroborated by the project's records and persisted through the existing association write; `MissionContext.runLive` drives the pending rail.
- Mission's middle card is prose built without any LLM: `narrator-facts.ts` (window, `tool_use_id` result pairing, evidence-graded outcomes) feeds `narrator-prose.ts` (wording only); command heads come from the quote-aware `shell-heads.ts` and slash commands from `parsers/slash-command.ts`.
- A FINISHED run's Mission record falls back read-only to `git show origin/main:shipwright_events.jsonl` (`core/mission-context/merged-events.ts`: TTL-cached, finished runs only, a merged-ref miss is never cached); the Tests artifact LEADS with the recorded pass and total and treats the git diff as enrichment.
- `GET /api/external/tasks/:id/session-info` (`core/session-info/`) is read-only (bounded positional scan, per-file memo); the Mission info sidebar and Agents window never poll on a timer and refresh on mount, focus, state change, feed events or a manual Refresh.
- `GET /tasks/:id/subagents/:agentId/transcript` is read-only: strict agent id, realpath plus relative check, and a 1 MiB newline-cut tail.
- `GET /tasks/:id/session-file?path=` (`core/session-file/`) is read-only and serves a file inside the registered project root, or outside it only when THIS session evidences the whole path (Write output, chat text, tool_use input; never tool_result or command output); credential names are refused and the scan is stateless and serialized.
- `POST /tasks/:id/session-file/probe` (`core/session-file/probe.ts`) uses the same decision core as `session-file`, answers yes or no only, takes at most 40 paths per call and 30 calls per 10 s, and tells the client which chat, Outputs and terminal paths are openable; every Mission document link opens as a tab of the Info sidebar Viewer.
- `GET /tasks/:id/session-file?assetOf=<mentioned .html>` (`core/session-file/asset-access.ts`) serves only same-folder-tree, allowlisted image, font and css assets with a memoized owner proof; accepted risk: a scripted page can forward files it names.

### Intent

- `GET /api/external/projects/:projectId/intent-report` is read-only (reader states `ok`, `not_applicable`, `newer`, `invalid`) and feeds the Intent entry of the Ship's-Log Documents panel and `IntentReportDialog`; capability labels (`lib/intentLabels.ts`) come only from single-capability scenarios.

### Org and leads

- Org writes from the browser are plain-surface proxies of the secret-gated `/api/external/org/*` actions that share their pure cores (`POST /api/org/decisions/countersign`, `POST /api/org/decisions/reject`, `POST /api/org/leads/:leadId/beat-register/release`) plus the operator routes of the Leadwright bridge (see below); a reject also appends a block to `<leadsRoot>/decisions-rejected.md` (atomic, under the decisions-proposed.md lock, deduped on retry). Legacy writes into `org-chart.json`, `daemon-config.json` and `leadwright.json` are frozen (409 `moved_to_leadwright_json`, `legacy-write-freeze.ts`); every other `/api/org/*` route is read-only.
- Org-dependent UI (nav, Board lead filters, New-issue lead fields) hides only on a confirmed-absent org chart, through the one shared `useOrgChartPresence()` hook; it stays visible while loading or broken, and already-persisted lead data is never gated.
- `LeadCard` renders the server's own `staleness` and `cadenceUnresolvedReason`, never recomputed client-side.
- `/api/external/org/*` is host-allowlist and shared-secret gated and reads and writes leadwright's shared org documents under `~/.claude/leads/**` (GET/PUT file, org-chart read, usage read, lock-guarded decision countersign): an external write surface beyond the list in section 6; a PUT to a legacy target answers 409 `moved_to_leadwright_json`.
- Org proposal Reject (`external/org/reject-core.ts`) is audit-first and idempotent: it removes the entry under the decisions lock after appending one `decision_rejected` line to the lead's `audit.jsonl` (`decisions-audit.ts`; countersign appends `decision_countersigned`); `GET /decisions/rejected-keys` feeds the repeat badge.
- Org proposal decisions are guarded (`routes/org-write-guard.ts`), digest-checked under the decisions lock (`proposed-line.ts blockDigest`) and audited by the operator (`decisions-audit.ts isOwnRecord`, `audit-append.ts`); a countersign with an edited `line` rebuilds a fenced entry's log block from the line only (no fence, quotes or evidence text) and its audit record carries `edit` plus a structured evidence pointer, never text.
- Reject reuses this WebUI's own audit record under another reason, answers 409 `countersign_audit_pending` and removes a rewritten entry (`decision-residue.ts`); the quote-guard fold maps a bounded Cyrillic and Greek look-alike list (mirrored `proposed-confusables.ts`); window rows key on (timestamp, lead, ordinal) with a digest-bound status.
- The lead's evidence quote is read from the Evidence bullet (`<pointer> — "<quote>"`, mirrored `parseEvidence` in `proposed-grammar`), shown first and folded into the copy-guard needles in `proposed-line.ts`, and never logged or audited (the audit keeps the structured pointer).
- The evidence pointer grammar lives in a mirrored module (server `external/org/proposed-evidence-pointer.ts` = client `lib/orgProposedEvidencePointer.ts`, drift-guarded) with session, file-line (`file:<project>/<path>#L<n>`), journal-event (`event:<id>`), `rejected:` and `decision:` forms; the audit keeps decoded `{form, ...}` fields, never the quote.
- `POST /api/org/decisions/record-evidence` (`external/org/decision-record-evidence.ts`, a port of leadwright's positional reader) is read-only and returns the operator's reason or note only when the quote is confirmed.
- Org readers read `<leadsRoot>/leadwright.json` through one cached reader (`core/leadwright-state-reader.ts`, validated against the vendored Leadwright schema) and `external/org/assistants-view.ts` projects it; client presence is 404 `leadwright_absent`.
- `/api/org/leads/:leadId/page` reads the state reader (which validates the `outputs` slice on its own, `core/leadwright-state-outputs.ts`); `/skill` and `/control-status` go through the Leadwright CLI client; host paths and refusal text stay server-side.
- Every Leadwright-spawning `/api/org` GET goes through `routes/org-cli-read-gate.ts`; archived restore (`routes/org-archived.ts`: list, `state restore --preview`, POST restore) sits behind the operator-route guard.
- WebUI writes to Leadwright go through `core/leadwright-cli-client.ts` (CLI contract v1 pinned, exit mapped to HTTP, operator secret on stdin only) on `core/leadwright-process.ts`, and `lib/operator-route-guard.ts` guards the operator routes.
- The new-assistant wizard creates through `routes/org-assistant-wizard.ts` (`/api/org/assistants/*`; create = `leadwright state create` via the CLI client behind the operator-route guard); the legacy lead wizard, `/api/org/leads/{verdict,commit}` and the pre-flight transport are removed.
- The Leadwright CLI client refuses a daemon config whose `leadsRoot` or `sdkSessionsPath` disagree and a reply meant for another command; `operator-route-audit.jsonl` rotates to `.1` at 5 MiB.
- `POST /api/org/leads/:leadId/learnings/list` is a read; `learnings/fold` is an operator route on the start router sharing one audit sink; `GET /api/org/learning-fold-reminders` reads the state reader's `items` slice (`core/leadwright-state-items.ts`); the raw learnings read resolves `learnings_path` below `<leadsRoot>/<id>/` like Leadwright.
- Item approve and decline, output confirm and trust are operator POSTs (`routes/org-approvals.ts`: Leadwright CLI with the secret on stdin, start router, shared audit sink); `GET /api/org/assistant-items` lists open items except `learning_fold`; the guard accepts a missing Sec-Fetch-Site only when the Origin is trusted, and the literal null origin is trusted in no mode.
- `POST /api/org/leads/:leadId/settings/:group` (`routes/org-assistant-edit.ts`, `state update --group --if-match`, start router) answers 412 on a stale revision before any spawn; `core/skill-check-ledger.ts` allows only a checked skill; CLI timeouts kill the process tree.
- Proposal entries in decisions-proposed.md parse in both header forms (WebUI `## [ts] lead` and the daemon's `## Proposed ts - key` plus `decisionKey` marker; `external/org/proposed-entry-format.ts`, client mirror in `orgDecisionsApi.ts`); header lines inside the daemon's fenced quote are ignored (`docs/org-proposed-entry-contract.md`).
- `GET /api/org/leads/:leadId/messages` is one `message list --assistant` CLI read; an open message item gets its text from one bounded CLI read per sender, Approve stays off while it is unread, and a second decision on an item in flight is 409.
- `GET|POST /api/org/tasks/:taskId/watch` (`watch set|clear` through the CLI, operator only); an open `watcher_answer` item gets a `watcher` view read from the watched session's transcript tail (question open, gone or unknown), and the answer route reports a failed chunked write as 503 `answer_write_failed`.

### Security and CI

- Accepted security risks are recorded in the register `.shipwright/config/shipwright_accepted_risks.yaml` (why, `expires`, a named `rationale_ref`) while `.trivyignore.yaml` stays the operational suppression switch; the two must pair (`scripts/ci/accepted_risks_cli.py check` fails on an unrecorded suppression and on a stale entry).
- The accepted-risk register is a build gate: the `security.yml` job `Accepted-risk register (gate)` runs `check` and `expire` on every PR and on the weekly schedule (expiry is time-based); the shared modules are vendored under `scripts/ci/` with a sha256 manifest.
- The Tier-3 PR review is two stages: `.github/workflows/pr-review.yml` (`pull_request`, every PR including forks, no credential, no policy, uploads an audit diff, keeps `Reviewer Selftest`) and `pr-review-run.yml` (`workflow_run`, default-branch code), which derives tier and diff from the API and posts `PR Review` as a commit status.
- `.semgrepignore` and every inline Semgrep directive are pinned by exact-set ratchets under `scripts/ci/tests/`, each entry with a rationale; they are pinned, not registered in the accepted-risk register.
- Network-dependent tests: "could not ask" SKIPS loudly, "asked, got a bad answer" FAILS, and on the weekly `schedule` a skip FAILS too; the bootstrapper's manifest probe runs live, with no fixture.
- The Tier-3 PR reviewer (`scripts/ci/pr_review_dismiss.py`, `pr_review_dismiss_select.py`) is a write surface on the code host: a PASSING verdict dismisses only this reviewer's own superseded CHANGES_REQUESTED reviews, after proving ownership (positional last-line marker, `user.type=="Bot"`, login equal to this run's nonce-anchored review, reviewed/head/anchor agreement); it is best-effort, so the required check keeps what the review earned.

### PTY host

- (iterate-2026-12-16-pty-host-readopt-on-boot) Opt-in (`SHIPWRIGHT_PTY_HOST=1`): a detached host process owns the ptys behind the injected `PtySpawnFn` (`server/src/pty-host/`, NDJSON over a local authenticated pipe or socket, protocol 3). With `SHIPWRIGHT_PTY_HOST_KEEP_SESSIONS=1` sessions survive the server; at boot `selectPtySpawn.adoptSessions` lists the detached ones, `attach`es each by its task key (the `spawn` frame carries it) and registers it through `PtyManager.adopt` as already launched, after the assistant create gate is wired. The host refuses a second session per key (`key_busy`), assistant `claude` sessions are not adopted, and a lost link in keep mode refuses a respawn instead of starting an in-process twin.
- (iterate-2026-12-17-pty-host-stranded-sessions) Protocol 4 differs from 3 only in the answer to an unsupported `hello` (`protocol_mismatch` with `hostProtocol`, distinct from `auth_failed` after the challenge); host and server both speak every version in `SUPPORTED_PROTOCOLS` (`[4, 3]`), the handshake frames are frozen (pinned by `host-protocol-compat.test.ts`), and a server negotiates the host's version (`negotiateHost`: only a refusal AT `hello` moves to the next version), so an update no longer strands kept sessions. The hosted task keys are mirrored in `<dataDir>/pty-host/hosted-keys.json` (`HostedKeysStore`, write-ahead before the spawn frame, `proper-lockfile`). `StrandedGuard` refuses a second terminal for a key that may still run in a host this server cannot reach or take over, in every branch (also with hosting switched off); `PtyManager.preflight` (single-flight, about 2.5 s budget) awaits it before every creation path (prewarm, WS upgrade, paste-image, both claude start routes), takes a detached session over on demand, never kills one, and answers `409 terminal_still_running` (`PtyStrandedError`; the assistant-work route keeps its published contract and answers a plain `start_failed`, the card is taken back). Gone = the endpoint refuses (authoritative); a dead `host.json` pid is secondary; a timeout is never gone. Known limits: an older (protocol 3) server cannot be rolled back onto a protocol 4 host without that host being served by `SUPPORTED_PROTOCOLS` (it is, for 3 and 4); one server per data dir (the hosted-keys file is last-writer-wins, so a second server can erase the first one's keys; write-ahead is best effort when the lock cannot be taken); boot can wait about 11 s for a silent host; an on-demand adopt that the create gate then refuses leaves the session attached to this link until the server ends, so that key stays refused for the server's lifetime. `gone` needs the endpoint to refuse AND a readable token; a missing token, an unreadable `host.json` or a timeout never frees a key.
- (iterate-2026-12-17-pty-host-adopted-history) A re-adopted terminal starts with an empty headless mirror (the old server's died with it), and the live-mirror-first replay (ADR-092) would serve that blank grid, so it could not be scrolled until the next output. `PtyManager.adopt` therefore reads the task's scrollback log synchronously (`ScrollbackStore.readSync`) BEFORE `register()` subscribes and `register()` writes it into the mirror before `pty.onData`, so history comes first and any output the host buffered comes after, once. The log outlives every pty of the task, so a pty that finds an earlier lifetime in it writes `LIFETIME_MARK` (a private OSC, `terminal/pty-lifetime.ts`) when it registers, and an adopt replays only what follows the last mark, ended by CAN + SGR reset so a cut escape sequence cannot swallow live output. Known limits: only the persisted tail up to `maxBytesPerTask` (the synchronous read is bounded by it), nothing when the log was cleared, assistant sessions are not adopted, and the first adopt after the upgrade replays logs written before marks existed whole.
- (iterate-2026-12-21-chat-activity-status) Chat activity: `chat-protocol-status.ts` parses the CLI status lines (agents as `item.task`, shells and working text on `meta`). Remote Control: state machine `chat-remote.ts`, route `GET`/`POST /api/chat/:taskId/remote`, setting `chatRemoteControl`; phone messages are `remote: true` items. Detail: regression_guards.md#remote-control.
- (iterate-2026-12-22-chat-links-images-commands) The chat may start its process WITHOUT a message: `chat-remote-start.ts`, only from the Remote Control route (switch on, "Connect now"), only with an earlier conversation, never evicting. Images: `GET /api/chat/:taskId/image/:name` (`chat-image-route.ts`).
- (iterate-2026-12-22-chat-stays-reachable) A chat stays reachable: the manager keeps a record of the chats with a running process (`chat-lifecycle.ts` + `chat-live-record.ts`, `<data folder>/chat-live-<port>.json`, one log line per start and end); after the server listens `chat-restart-reconnect.ts` starts those with Remote Control wanted again, without a message, two at a time, once each. Idle limit 24 h. A newer CLI than `CHAT_VERIFIED_CLI` gives a quiet info line, not a warning.

## See also

- [`README.md`](../../README.md) — quickstart and setup
- [`docs/guide.md`](../../docs/guide.md) — user-facing docs
- [`CLAUDE.md`](../../CLAUDE.md) — load-bearing project instructions (rules and guards also in `conventions.md`)
- [`conventions.md`](conventions.md) — TS strict, file-size cap, render stack, regression guards, Conventional Commits
- [`decision_log.md`](decision_log.md) — full ADR catalogue (DEC-001 onward, plus carried-over h2 ADR-045b / 065 / 066); first 53 migrated from the pre-adopt root log, ADR-053 = adoption, the rest post-adoption. **SSoT for the history of every change** — each post-adoption ADR carries a `Run-ID:` line, so a run id found in git, a spec or a decision drop maps to its ADR in one lookup.
- [`component_inventory.md`](component_inventory.md) — React component inventory (refresh via `/shipwright-adopt`; current snapshot dated in the file header)
- [`design_tokens.md`](design_tokens.md) — raw Tailwind / CSS-var extraction
- [`../designs/visual-guidelines.md`](../designs/visual-guidelines.md) — canonical design tokens
- [`known_issues.md`](known_issues.md) — TODO/FIXME inventory (currently empty)
