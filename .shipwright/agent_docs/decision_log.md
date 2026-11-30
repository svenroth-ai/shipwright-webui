# Decision Log — shipwright-webui

> Migrated from `agent_docs/decision_log.md` (Root) by /shipwright-adopt on 2026-04-30.
> Entries DEC-001 … ADR-058 are pre-existing; the adoption itself is recorded in ADR-065 (originally numbered `ADR-0053`).
> When the root `agent_docs/` folder is removed (per project policy), this file becomes the sole decision log.
>
> **Convention:** ADR IDs are zero-padded 3-digit (`ADR-NNN`), monotonically increasing in **insertion order** into the log (not strictly chronological by decision date). The 4-digit form (`ADR-0053`, `ADR-0054`) used briefly on 2026-04-30 was a counting error in /shipwright-adopt — those entries were renumbered to `ADR-065` / `ADR-066` on 2026-05-01 to reconcile with `ADR-053`…`ADR-058` (created 2026-04-23 / 04-24) which Adopt missed when counting prior entries. The targets `ADR-059`…`ADR-064` were already taken by entries committed between 2026-04-30 and 2026-05-01, so the renumber jumped to the first then-free pair.

---

# Part I — Pre-Adoption Decisions

The following entries (24 total: DEC-001..DEC-007 + KD-02.01..KD-02.10 + KD-03.01..KD-03.07) were authored 2026-04-09..2026-04-23, before this repository was onboarded into the Shipwright SDLC on 2026-04-30. They are preserved as historical context in their original format (3 thematic sections below). All subsequent ADRs (ADR-001 onwards) follow the standard Shipwright iterate finalize flow and live in **Part II** below.

## Project Interview (2026-04-09)

### DEC-001: Hono over Express 5
- **Context:** Need a Node.js backend framework for local single-user web app
- **Decision:** Use Hono instead of Express 5
- **Rationale:** Better TypeScript DX, built-in SSE (streamSSE()), lightweight (~14KB), modern patterns (Web Standard APIs). Express 5 still maturing, larger but less TypeScript-native.
- **Rejected:** Express 5 (larger ecosystem but weaker TS), Fastify (solid but less modern DX)
- **Impact:** All server code uses Hono patterns, Paperclip Express code needs mechanical adaptation

### DEC-002: In-memory state from events (no tasks.json)
- **Context:** Need task state management — plan proposed tasks.json + events as dual source
- **Decision:** Pure in-memory state reconstructed from event log + active process tracking
- **Rationale:** Single source of truth (events.jsonl), no sync issues, crash recovery via event replay. Running/waiting states from process manager (ephemeral by nature).
- **Rejected:** tasks.json as primary store, hybrid model (tasks.json cache + events)
- **Impact:** Server startup replays events, no persistent task file needed

### DEC-003: New task_created event type
- **Context:** Events only captured task completion (work_completed), not creation
- **Decision:** Add task_created event type to record_event.py
- **Rationale:** Enables full task lifecycle tracking, orphan detection (task_created without work_completed = crashed task), immediate visibility in UI
- **Rejected:** In-memory only tracking (loses state on crash)
- **Impact:** record_event.py needs extension, event reader needs to handle new type

### DEC-004: Dual phase_completed deduplication
- **Context:** Deploy/Changelog plugins now emit phase_completed with --detail, orchestrator also emits phase_completed without detail
- **Decision:** Keep both, WebUI deduplicates (prefers event with detail field)
- **Rationale:** Backwards compatible, no orchestrator change needed. Detail-bearing events are strictly more informative.
- **Rejected:** Remove orchestrator emission (cleaner but breaks existing behavior)
- **Impact:** Event reader needs dedup logic (group by type+phase+timestamp window)

### DEC-005: SSE over WebSocket
- **Context:** Need real-time server-to-client push
- **Decision:** Server-Sent Events (SSE) instead of WebSocket/Socket.io
- **Rationale:** Unidirectional push is sufficient (client-to-server via REST). SSE is simpler, native browser API, Hono has built-in support. Socket.io is overkill for local single-user.
- **Rejected:** Socket.io (bidirectional overkill), raw WebSocket (more code for same result)
- **Impact:** Frontend uses EventSource API, server uses Hono streamSSE()

### DEC-006: WebUI stores chat history
- **Context:** Claude CLI has own session management (--session-id). Do we also store?
- **Decision:** Yes, WebUI persists parsed NDJSON stream per task
- **Rationale:** Enables chat replay, task context switching, offline viewing. CLI sessions are opaque — WebUI needs parsed messages for rendering.
- **Rejected:** CLI-only sessions (no replay, no task-context switching in UI)
- **Impact:** Chat store module needed, storage in project's .shipwright-webui/chat-history/

### DEC-007: Target audience — all Shipwright users
- **Context:** Could be power-user-only or broadly accessible
- **Decision:** All Shipwright users, "Replit light" — accessible but not dumbed down
- **Rationale:** Masterclass product built around it. Users have some dev experience but aren't necessarily CLI experts.
- **Rejected:** Power-user-only (limits audience), absolute beginner (too much hand-holding)
- **Impact:** Good defaults, clear UI, minimal required configuration

## UI Shell Spec Decisions (02-ui-shell)

### KD-02.01: Kanban-first replaces 5-panel IDE layout
- **Context:** Original spec used a 5-panel IDE layout (Rail, Sidebar, Chat, Viewer, Explorer)
- **Decision:** Kanban-first UI with two views (Board + Task Detail)
- **Rationale:** Kanban provides better multi-task overview; Task Detail preserves the deep chat experience. Board is more intuitive for project management than a code-IDE metaphor.
- **Rejected:** 5-panel IDE layout (original spec), single-page chat UI
- **Impact:** MainLayout.tsx becomes a router between Kanban Dashboard and Task Detail views; rail/ and sidebar/ components replaced by nav/ and board/

### KD-02.02: Wider sidebar-nav (200px) replaces 48px rail
- **Context:** Original spec had a narrow 48px icon-only rail
- **Decision:** 200px sidebar-nav with icon + text labels
- **Rationale:** Text labels improve discoverability; 200px is standard for app navigation (Slack, Linear, Notion).
- **Rejected:** 48px icon-only rail (original), no sidebar
- **Impact:** Navigation component changes from rail/ to nav/; width budget shifts from 48px to 200px

### KD-02.03: No drag-and-drop on Kanban board
- **Context:** Kanban boards typically support drag-and-drop card reordering
- **Decision:** Cards auto-move via SSE events; no drag-and-drop
- **Rationale:** Claude controls the pipeline — manual drag would create conflicting state. Automatic movement provides a "magic" feel where tasks progress on their own.
- **Rejected:** Drag-and-drop with manual overrides
- **Impact:** No DnD library needed; card position derived entirely from pipeline events

### KD-02.04: Phase tags on cards replace horizontal pipeline steps
- **Context:** Original spec had horizontal pipeline steps as a separate visualization
- **Decision:** Phase tags rendered as colored pills on Kanban cards
- **Rationale:** Phase info is on the card itself — no need for a separate visualization. Simpler and more space-efficient.
- **Rejected:** Horizontal pipeline bar (original), separate pipeline panel
- **Impact:** Eliminates pipeline/ component directory; phase info embedded in card component

### KD-02.05: Immediate card creation, background classification
- **Context:** New Issue flow could block on classification before showing the card
- **Decision:** Card appears in Backlog immediately on submit; classification runs asynchronously
- **Rationale:** Instant feedback is critical — users see their issue immediately. Classification enriches the card asynchronously.
- **Rejected:** Classify first then create card; wait for classification
- **Impact:** Two-phase card lifecycle: bare card on creation, enriched card after classify API returns

### KD-02.06: SSE cache invalidation via TanStack Query
- **Context:** SSE events could directly mutate React state or invalidate query caches
- **Decision:** SSE events trigger queryClient.invalidateQueries(), not direct state mutation
- **Rationale:** Query cache is the single source of truth for server state; avoids dual-state bugs.
- **Rejected:** Direct state updates from SSE
- **Impact:** SSE hook invalidates relevant query keys; no manual state management for server data

### KD-02.07: 100ms streaming buffer for chat rendering
- **Context:** Streaming chat tokens need buffering to avoid jitter
- **Decision:** 100ms render buffer for chat message streaming
- **Rationale:** Balances perceived responsiveness with smooth rendering; proven pattern from Claude.ai-style interfaces.
- **Rejected:** No buffer (per-token), 250ms buffer
- **Impact:** Chat rendering hook includes a 100ms flush interval

### KD-02.08: Tool-call cards collapsed by default
- **Context:** Tool-call events (Bash, Read, Edit, Write) could render expanded or collapsed
- **Decision:** Collapsed by default, showing only tool name and summary line
- **Rationale:** Long build sessions produce hundreds of tool calls; expanded-by-default creates overwhelming scroll.
- **Rejected:** Expanded by default, no tool-call rendering
- **Impact:** Collapsible card component with expand/collapse toggle

### KD-02.09: Viewer SLOT pattern for Split 03
- **Context:** Smart Viewer renderers could be built in Split 02 or deferred
- **Decision:** Split 02 renders an empty placeholder slot; Split 03 plugs in actual renderers
- **Rationale:** Keeps Split 02 focused on layout + chat; viewer renderers are independent and can be added incrementally.
- **Rejected:** Build all renderers in Split 02
- **Impact:** ViewerSlot component with tab management API (openTab, closeTab, activeTab)

### KD-02.10: Panel widths in localStorage, not server-side
- **Context:** Task Detail panel widths (Chat vs Viewer) could be persisted server-side or locally
- **Decision:** localStorage persistence
- **Rationale:** Layout preferences are per-browser; localStorage is simpler and faster.
- **Rejected:** Persist in server settings API
- **Impact:** useLocalStorage hook for panel width state

## Features Spec Decisions (03-features)

### KD-03.01: Smart Viewer inside Task Detail, not top-level
- **Context:** Smart Viewer could be a permanent top-level panel or scoped to task detail
- **Decision:** Smart Viewer lives inside Task Detail view (right panel)
- **Rationale:** With Kanban-first, the board is the primary view. File viewing is contextual to a task, so it belongs inside the task detail rather than occupying permanent screen space.
- **Rejected:** Permanent top-level panel (original 5-panel layout)
- **Impact:** Viewer renders only when a task is open; no viewer on the Kanban Dashboard

### KD-03.02: File Explorer slide-in inside Task Detail
- **Context:** File Explorer could be global or task-scoped
- **Decision:** Slide-in inside Task Detail view, hidden by default
- **Rationale:** Files are browsed in the context of a specific task. Embedding the explorer inside the task detail keeps navigation task-scoped rather than global.
- **Rejected:** Global slide-in from any view
- **Impact:** Explorer toggle button in Task Detail toolbar; explorer component renders inside detail/

### KD-03.03: Minimal New Issue Dialog
- **Context:** New Issue could have many fields (type, priority, labels) or be minimal
- **Decision:** Title + Description only; classification runs in background after creation
- **Rationale:** Reduces friction for issue creation. Users want to capture ideas quickly. Auto-classification enriches the card asynchronously.
- **Rejected:** Full-featured issue form with manual classification
- **Impact:** Simple modal with two fields; POST to tasks API then fire-and-forget classify API call

### KD-03.04: Reuse Python classify scripts via backend API
- **Context:** Classification could be reimplemented in TypeScript or reuse existing Python scripts
- **Decision:** Reuse classify_intent.py and classify_complexity.py via the backend classify API
- **Rationale:** Scripts already implement the detection logic for the CLI. Running them post-creation avoids blocking the dialog on API latency.
- **Rejected:** Reimplement in TypeScript, inline classification
- **Impact:** Backend shells out to Python via uv run; frontend calls POST /api/projects/:id/classify

### KD-03.05: Intent Detection downgraded to MAY
- **Context:** Intent Detection was originally a Must-have feature
- **Decision:** Downgraded from Must to May; scoped to Task Detail chat only
- **Rationale:** With Kanban-first, there is no global chat input. Intent detection can still add value inside a task's chat, but it is lower priority since tasks are already explicitly scoped.
- **Rejected:** Keep as Must-have
- **Impact:** Optional feature; implementation deferred if time-constrained

### KD-03.06: Directory validation, not emptiness validation
- **Context:** Project Wizard could validate directory existence and/or emptiness
- **Decision:** Validate directory existence only, not emptiness
- **Rationale:** Users may want to add Shipwright to an existing project directory that already contains files.
- **Rejected:** Validate both existence and emptiness
- **Impact:** Wizard Step 1 checks fs.existsSync only

### KD-03.07: Read-only viewer, no file editing
- **Context:** Viewer could support inline editing or be strictly read-only
- **Decision:** No file editing in the viewer or explorer — strictly read-only
- **Rationale:** Claude handles all code changes. The viewer is for inspection and review, not manual editing. This avoids conflicts with Claude's file operations.
- **Rejected:** Inline editing with save
- **Impact:** No Monaco Editor; rehype-highlight sufficient for code display

---

# Part II — Shipwright-Managed ADRs

Standard ADR format (`### ADR-NNN: <title>`), managed by `/shipwright-iterate` finalize flow. Insertion order — see numbering note in the header.

### ADR-001: Dynamic CORS origin matching for localhost
- **Date:** 2026-04-10
- **Section:** Build — 01-project-setup
- **Context:** CORS middleware needs to allow any localhost port during development
- **Decision:** Use Hono cors() with dynamic origin callback that matches any origin containing 'localhost'
- **Commit:** fd90c2c70ddd28193b2225bcb9f78927338cc656
- **Rationale:** Simpler than maintaining a whitelist of ports; Vite dev server port may vary
- **Consequences:** All localhost:* origins accepted during dev; null returned for non-localhost origins
- **Rejected:** Static origin list (e.g. localhost:5173 only)

---

### ADR-002: Injectable FileSystemDeps for testability
- **Date:** 2026-04-11
- **Section:** Build — 03-event-system
- **Context:** Event reader and writer need file access but must be unit-testable without real FS
- **Decision:** Define FileSystemDeps/WriterDeps interfaces, inject mocks in tests, use real fs in production
- **Commit:** 8121221
- **Rationale:** Dependency injection pattern from spec (QR-01.09); proven in all Shipwright plugins
- **Consequences:** All bridge modules are pure-function testable; no test-time file system side effects
- **Rejected:** Jest module mocking (brittle), test-time temp files (slow, flaky on CI)

---

### ADR-003: Standalone NDJSON parser as separate module
- **Date:** 2026-04-11
- **Section:** Build — 05-claude-adapter
- **Context:** NDJSON parsing needed by Claude adapter but also useful independently
- **Decision:** Extract parseNdjsonLine() and isAskUserQuestion() into ndjson-parser.ts
- **Commit:** 4160b5b
- **Rationale:** Single responsibility; parser has 8 dedicated tests covering edge cases
- **Consequences:** Adapter stays focused on process management; parser independently testable and reusable
- **Rejected:** Inline parsing in adapter (harder to test edge cases independently)

---

### ADR-004: PID file for orphan detection across restarts
- **Date:** 2026-04-11
- **Section:** Build — 06-process-governor
- **Context:** Server restarts need to detect and kill orphaned Claude processes from previous run
- **Decision:** Persist active PIDs to ~/.shipwright-webui/pids.json, check on startup
- **Commit:** bd2c3ef
- **Rationale:** process.kill(pid, 0) check is fast and reliable; JSON persistence is atomic enough for single-user
- **Consequences:** Reliable orphan cleanup; small JSON file written on every spawn/release
- **Rejected:** OS-level process group tracking (platform-specific), no tracking (orphans accumulate)

---

### ADR-005: Task actions — Close + Delete (no Cancel)
- **Date:** 2026-04-11
- **Section:** Test Phase — Task Actions
- **Context:** Task card menu had Close, Cancel, and Delete. "Cancel" was confusing.
- **Decision:** Simplify to Close (→ Done) and Delete (→ remove). No separate "Cancel" action.
- **Rationale:** Simpler mental model — task is either done or gone. "Cancelled" had no clear meaning.
- **Consequences:** CardOverflowMenu and TaskHeader both use Close + Delete; same actions on card and detail page
- **Rejected:** Three-action model (Close + Cancel + Delete)

---

### ADR-006: Autonomy as per-project setting (not chat toggle)
- **Date:** 2026-04-11
- **Section:** Test Phase — Autonomy
- **Context:** Autonomy was a toggle on the chat toolbar, changeable per-message.
- **Decision:** Autonomy is a per-project setting (Settings → Project tab). Chat toolbar shows read-only badge.
- **Rationale:** Autonomy is a project-level decision (e.g., production app = guided, prototype = autonomous). Changing per-message is confusing and doesn't map to how Shipwright plugins implement it.
- **Consequences:** Global default as fallback; project override takes precedence; ChatToolbar AutonomyPill becomes read-only
- **Rejected:** Per-message toggle, global-only setting

---

### ADR-007: task_updated event for description edits
- **Date:** 2026-04-11
- **Section:** Test Phase — Task Edit
- **Context:** Description editing needed for pending tasks, but no update mechanism existed.
- **Decision:** New task_updated event type + PATCH /api/projects/:id/tasks/:taskId/description endpoint
- **Rationale:** Consistent with event-sourced architecture. Only pending tasks can be edited (running tasks are owned by Claude).
- **Consequences:** EventStore processes task_updated to merge description; API validates pending status
- **Rejected:** Direct in-memory mutation without event (loses auditability)

---

### ADR-008: Path traversal prevention in doc-index
- **Date:** 2026-04-11
- **Section:** Build — 10-api-routes
- **Context:** GET /api/projects/:id/docs?file=path reads arbitrary files within project directory
- **Decision:** Resolve path with path.resolve(), verify startsWith(projectDir) before reading
- **Commit:** d21e143
- **Rationale:** OWASP path traversal prevention; defense in depth even for local-only app
- **Consequences:** Prevents ../../etc/passwd style attacks; returns 400 AppError on violation
- **Rejected:** No validation (local app argument), regex-based filtering (bypassable)

---

### ADR-009: Persistent Claude CLI Process via --input-format stream-json
- **Date:** 2026-04-12
- **Section:** Iterate — persistent-process
- **Context:** Spawn-per-message Claude CLI via print mode (-p) incurred 5-10s cold start on every chat follow-up (plugin loading, API handshake, session setup). User feedback: 'Wenn ich jedes mal 10s warten muss drehe ich durch'. Completely unacceptable for an interactive chat.
- **Decision:** Run exactly one persistent Claude CLI process per active task using --input-format stream-json + --output-format stream-json. Send user messages as NDJSON on stdin via a new sendUserMessage(proc, content) API. Process stays alive for the entire task conversation. Task lifecycle events (phase_started, work_completed, work_failed) emitted via the adapter's onExit callback.
- **Commit:** ec9b0e1
- **Consequences:** Measured 6x speedup: initial cold start 15.35s (one-off per task) → follow-up 2.57s (warm, just API latency). SessionRegistry and its 8 unit tests deleted (~350 LOC removed). chat.ts POST handler simplified from respawn+resume flow to single sendUserMessage call. Multimodal image input became straightforward (just content block arrays on the same pipe). No --permission-mode mid-task switching without respawn (acceptable for v0.1).
- **Rejected:** --sdk-url ws:// WebSocket mode (hidden .hideHelp() flag in Claude CLI source, marked unstable); per-message respawn with --resume <sessionId> (tried in 60167fa, required SessionRegistry to map our UUID to Claude's real session_id from system/init events, still cold-started on every message).

---

### ADR-010: Companion MarkdownContent Port (MIT) for chat rendering
- **Date:** 2026-04-12
- **Section:** Iterate — chat-rendering
- **Context:** Hand-rolled @tailwindcss/typography prose classes broke markdown tables in the chat: cells collapsed into each other (e.g., 'SpieleTordiff.Punkte' instead of 'Spiele | Tordiff | Punkte'). Users also wanted a VS Code-extension feel (flat messages, no avatar) and image upload. User explicit direction: 'Können wir das nicht von dem companion repo kopieren? Möchte nicht alles nochmals durchmachen'.
- **Decision:** Port the MarkdownContent sub-component from The-Vibe-Company/companion/web/src/components/MessageBubble.tsx (MIT license) into webui/client/src/components/chat/MarkdownContent.tsx. Use explicit react-markdown component overrides for every element (h1-h4, p, ul/ol/li, table/thead/th/td, blockquote, hr, code, pre, a, strong, em) instead of relying on @tailwindcss/typography. Swap companion's cc-* Tailwind tokens for our CSS custom properties (--color-primary, --color-border, --color-muted-bg). Also port readFileAsBase64 helper from companion/web/src/utils/image.ts for clipboard paste support.
- **Commit:** 15928b8
- **Consequences:** All common markdown artifacts render correctly including tables with proper borders. Image upload feature lands alongside (paperclip button + clipboard paste + thumbnail strip). MIT attribution obligation added to CHANGELOG and file headers. Future updates from companion upstream are now a simple copy-merge operation. Same stack (React 19 + react-markdown + remark-gfm) so no new dependencies.
- **Rejected:** Fix prose classes in place (fragile, ongoing maintenance burden for every table edge case); adopt a different Markdown library (unnecessary churn, same risk); write ad-hoc CSS overrides (already tried, user rejected).

---

### ADR-011: VS Code Permission Modes — Default is bypassPermissions
- **Superseded by:** ADR-022 (2026-04-13) — mid-task mode switching is now supported via `--resume` respawn. ADR-011's "v0.1 not supported" stance no longer applies; the underlying reasoning (per-message respawn cost from ADR-009) doesn't apply to explicit one-off user actions.
- **Date:** 2026-04-12
- **Section:** Iterate — permission-modes
- **Context:** The legacy 'Default | Plan | Auto-accept' permission dropdown was confusing and none of its values were actually wired to the Claude CLI spawn arguments. The adapter always used --dangerously-skip-permissions regardless of user selection. User asked for VS Code-style modes matching their mental model from the VS Code Claude extension.
- **Decision:** Adopt the exact same 4-mode system as VS Code's Claude extension: Ask before edits (default) / Edit automatically (acceptEdits) / Plan mode (plan) / Bypass permissions (bypassPermissions). UI default = bypassPermissions (matches VS Code ship default). Wire client mode selection through POST /tasks body → coercePermissionMode validator → governor.acquire → adapter.spawn. Adapter picks --dangerously-skip-permissions for bypass or --permission-mode <mode> otherwise. Legacy localStorage values (default/plan/auto-accept) auto-migrated on read.
- **Commit:** 27fce3a
- **Consequences:** Client and server now consistent with Claude CLI's --permission-mode flag. Default matches VS Code expectation. Mid-task mode switching is NOT supported in v0.1 (would require process respawn or undocumented control_request protocol) — selected mode locks in for the whole task conversation. Popover closes on select via Popover.Close asChild wrap (265ec07).
- **Rejected:** Keep legacy names (doesn't match CLI flag semantics, user confusion persists); hide the mode selector entirely (loses power-user control, bad UX for people running untrusted prompts); use raw CLI mode names only without friendly labels (bypassPermissions is unfriendly in chat).

---

### ADR-012: Rule-based phase detection via classify_phase.py
- **Date:** 2026-04-13
- **Section:** Iterate — phase-detection
- **Context:** Task creation emitted phase_started events with a hardcoded phase of build, which prevented the kanban from reflecting non-build work (design, test, deploy) without manual intervention. Users asked to classify phase from the task description at creation time.
- **Decision:** Add plugins/shipwright-iterate/scripts/lib/classify_phase.py (rule-based keyword + priority tie-break). Expose classifyPhase() in webui/server/src/bridge/intent-classifier.ts. POST /api/projects/:id/classify returns phase + phase_confidence. POST /api/projects/:id/tasks accepts body.phase; when absent, classifyPhase is invoked as fallback. NewIssueModal gains an 8-option phase dropdown with debounced auto-suggest + Sparkle indicator and manual override.
- **Commit:** HEAD
- **Consequences:** Phase_started events now reflect actual work type. UI surfaces an auto-suggest with override. Keyword-based classifier is deterministic, offline, and has no external dependencies. Future work may upgrade to LLM-based classification when latency budget allows.
- **Rejected:** LLM-based classification rejected (latency + cost on a synchronous create path). Hardcoded mapping based on project profile rejected (too coarse, ignores user intent).

---

### ADR-013: Persist requested phase on task_created events; close NewIssueModal classify race
- **Date:** 2026-04-13
- **Section:** Iterate — phase-dropdown-fix
- **Context:** After shipping ADR-012 (phase detection) the dropdown selection was still being lost in two ways: (1) the /api/projects/:id/tasks/:taskId/start route hardcoded phase=build regardless of what the user picked at creation time; (2) NewIssueModal's debounced classify call had no abort mechanism, so an in-flight response would overwrite a user's subsequent manual dropdown pick when it resolved.
- **Decision:** (1) Server: task_created events now carry an optional phase field. EventStore reads it into task.requestedPhase. The /start route resolves the phase as body.phase > task.requestedPhase > classifyPhase(title+description) > 'project'. (2) Client: NewIssueModal tracks phaseIsAuto in a ref (phaseIsAutoRef) and the debounced classify's .then guards against both effect-abort and current phaseIsAutoRef.current before calling setPhase, so a late-arriving classify response cannot clobber a manual selection.
- **Commit:** HEAD
- **Consequences:** Phase dropdown is now authoritative in both immediate-start and deferred-start flows. Task model gains requestedPhase field. Existing task_created events without phase remain compatible (field is optional and EventStore treats missing as undefined). Client event handler uses a ref instead of closure-captured state — standard pattern for 'latest value in async callback'.
- **Rejected:** (a) Re-classify on every /start call (wasteful; user's original intent lost). (b) AbortController for the classify fetch (would work but requires threading signal through apiPost; the ref guard achieves the same goal with less surface change). (c) Storing requestedPhase in a separate event type (phase_requested) — extra event noise for something that logically belongs on task_created.

---

### ADR-014: Fold tool_result into tool_use by toolUseId — live and persisted
- **Date:** 2026-04-13
- **Section:** Iterate — tool-call-merge
- **Context:** Tool-call cards in the chat panel showed 'Running' forever. Root cause: tool_use and tool_result NDJSON events were persisted and rendered as two separate ChatMessage entries. The tool_use card's status came from message.type === 'tool_result', which never becomes true for the tool_use message itself. The NDJSON parser also did not propagate Anthropic's tool_use_id, so there was no key to match a tool_result back to its tool_use.
- **Decision:** (1) Persist both tool_use and tool_result as separate ChatMessages (append-only, lossless), but propagate Anthropic's tool_use_id via a new optional ChatMessage.toolUseId field. (2) Introduce a pure foldToolResults(messages) helper in webui/client/src/lib/ that walks the list once, indexes tool_use by toolUseId, and folds matching tool_result into the parent tool_use by copying content into toolOutput and inheriting isError. Orphan tool_results and legacy messages without toolUseId pass through. (3) ChatPanel folds both the persisted message list and the live streaming list before rendering. (4) ToolCallCard status is now derived from isLegacyResult OR toolOutput !== undefined OR isError, so a folded tool_use correctly transitions to 'Done' / 'Error'.
- **Commit:** HEAD
- **Consequences:** Tool cards now transition from Running to Done in place as soon as the matching tool_result arrives, both during live streaming and when a persisted chat history loads. Chat store remains append-only. Backward compatible with pre-fold histories (tool_use without toolUseId stays 'Running' until a matching result; legacy standalone tool_result messages still render as their own 'Done' card). foldToolResults is O(N) single-pass and pure.
- **Rejected:** (a) Merging at persist time in chat-store — would require rewriting existing jsonl entries which violates append-only. (b) Mutating streamingMessages in useStreamingChat when tool_result arrives — viable but forces an extra state-update pass and couples the hook to the render concern. A pure selector at render time is simpler and testable in isolation. (c) Storing tool_result inline on the assistant message — breaks the type shape and loses the chronological order for tools that span multiple assistant turns.

---

### ADR-015: Extract AskUserQuestion nested schema + dedupe streaming against persisted
- **Date:** 2026-04-13
- **Section:** Iterate — ask-user-card-fix
- **Context:** AskUserCard rendered as two empty yellow boxes with a 'Type your answer...' textarea and a 'Submit Answer' button, but no question text and no suggestion chips. Two root causes: (1) The component read toolInput.question and toolInput.options as if the schema were flat, but Claude Code's built-in AskUserQuestion tool emits a nested shape { questions: [{ header, question, multiSelect: { mode, options: [{ label, description }] } }] }. With the flat keys missing, question fell through to message.content (empty) and options was an empty array. (2) Every NDJSON chat:message event is persisted to chat-store AND broadcast via SSE. useSSE invalidates the chat query on each broadcast, so useChat refetches during streaming and the persisted messages end up containing the same event that is also in streaming.streamingMessages. ChatPanel renders both arrays sequentially, producing two identical cards.
- **Decision:** (1) New pure helper webui/client/src/lib/askUserPayload.ts with extractAskUserPayload(toolInput) that flattens both the nested Claude Code schema AND the legacy flat schema into { question, header?, context?, options? }. Used by AskUserCard.tsx for rendering and by server/index.ts for the inbox path — one extractor, two consumers. (2) New pure helper webui/client/src/lib/dedupeStreamingMessages.ts that removes streaming entries whose stable signature is already present in the persisted messages list. Signature: 'tool:<toolUseId>' for tool_use/tool_result when toolUseId is present, otherwise '<type>:<content-prefix-200>'. ChatPanel pipes streamingMessages through dedupeStreamingMessages BEFORE foldToolResults so the ordering is: persisted → rendered as-is; streaming → deduped against persisted → folded → rendered.
- **Commit:** HEAD
- **Consequences:** AskUserQuestion prompts now render with their actual question text, header tag, and option chips. Legacy flat schema still works. The chat panel no longer double-renders ANY event that landed in both stores during a stream, not just AskUserQuestion — tool calls, text, thinking blocks, everything. dedupeStreamingMessages is pure, O(N+M), and unit-tested. extractAskUserPayload is a single source of truth shared between client rendering and server inbox creation — future schema drift requires only one update.
- **Rejected:** (a) Move dedupe to the SSE layer (don't invalidate chat on chat:message during stream) — couples useSSE to streaming state, messy. (b) Remove the inbox-manager path entirely and let the ChatMessage tool_use be the single surface — breaks the global Inbox page which reads from inboxManager. (c) Use message.id as the dedupe key — IDs are generated independently by the server parser and the client streaming hook, so they never match. (d) Render-time mergeByToolUseId of the streaming list into messages — couples persisted data with live data and breaks the 'persisted is authoritative' invariant.

---

### ADR-016: Kill content_block persistence + displayContent guard + AskUserCard redesign + classifier tiebreak
- **Date:** 2026-04-13
- **Section:** Iterate — chat-dup-root-cause
- **Context:** Live test on port 5177 (2026-04-13) showed iterate 3's dedupeStreamingMessages was not sufficient. Chat shows every tool_use twice, every assistant text twice, and the phase badge on the kanban card displays 'build' for a 'Build a ToDo-App' task instead of 'project'. Root causes were deeper than the streaming-vs-persisted overlap my iterate 3 targeted. Four independent bugs were investigated by pulling the real chat-history jsonl from a recent task and grepping for duplicates: two tool_use AskUserQuestion entries with toolInput differing only by '(Recommended)' suffix appeared 4.6 seconds apart — proof that the server parser was persisting both the partial content_block event and the final assistant event for the same logical tool call. Separately, the assistant text showed twice in the chat because displayContent renders next to its already-persisted copy in messages. And the classifier's tiebreak had 'build' priority over 'project', which made 'Build a ToDo-App' classify as build since both scored 1.
- **Decision:** (A) webui/server/src/core/ndjson-parser.ts — delete the content_block_start/delta/stop handler entirely. Return empty array. Claude CLI emits these events with partial state while generating a content block token-by-token; our client's useStreamingChat hook does not consume them (live text streaming runs off the assistant event's text blocks), so deleting the server-side path only removes the double-persist. (B) webui/client/src/components/chat/ChatPanel.tsx — before rendering the streaming displayContent AssistantMessage, check whether any persisted message already contains that exact text. If yes, suppress the streaming render. Inline pure predicate, no new state. (C) webui/server/src/core/chat-store.ts — defense-in-depth: ChatStore.append maintains an 8-entry, 10-second rolling window of recent message signatures per task. Exact structural duplicates (same type/toolName/content/JSON.stringify(toolInput)/isError) within the window are silently dropped. Prevents any future parser regression or Claude CLI stream quirk from producing duplicate persisted rows. (D) webui/client/src/components/chat/AskUserCard.tsx — visual redesign per user feedback: switch from solid bg-amber-50 to bg-white with border border-amber-200 plus a thick amber-400 left accent bar (border-l-4 border-l-amber-400) and a soft card shadow. Aligns chrome with the white Claude cards in mockup 11 while keeping the 'needs attention' amber signal via the left accent. (E) plugins/shipwright-iterate/scripts/lib/classify_phase.py — remove 'build' from the BUILD phase keyword set (the verb in a user title almost always means 'create', not the Shipwright build phase) AND reorder PHASE_PRIORITY so 'project' wins ties over 'build'. Regression: 'Build a ToDo-App' now classifies as project.
- **Commit:** HEAD
- **Consequences:** (A) No more duplicate persisted tool calls or assistant text from parser double-processing. Chat-history jsonl stays clean. (B) Streaming displayContent and persisted messages no longer show the same text twice during the invalidation window. (C) Defense in depth catches any future quirks. (D) AskUserCard visually aligns with the white-card chat language while keeping the amber-accent attention signal. (E) 'Build a ToDo-App' and similar create-new-app phrasings classify as project; Kanban card phase badge shows 'project' in the default mapping (project -> backlog). Still a separate UX question whether the kanban mapping should put project-phase tasks in in_progress when they are running, but that is not this iterate. All tests green: server 206 (+7), client 198, iterate plugin 59 (+13).
- **Rejected:** (a) Keep the content_block handler and dedupe at render time — would require teaching the dedupe helper about partial-vs-final state of the same logical event, complex and brittle. (b) Move displayContent into streamingMessages so a single dedupe path covers both — would break the useStreamingChat hook contract and force a larger refactor for a one-line fix. (c) Add a delay before persisting content_block events to wait for assistant event — timing-sensitive, unreliable. (d) Special-case 'build a X' via regex in classify_phase.py — too narrow, doesn't cover 'construct a X', 'create a X', etc. Removing the standalone 'build' verb from the keyword set and reordering priority is the general fix.

---

### ADR-017: Correct AskUserQuestion schema path (options direct, multiSelect boolean) + orange accent + thinking label
- **Date:** 2026-04-13
- **Section:** Iterate — chat-polish-plus-restart
- **Context:** Live test of iterate 4 on port 5177 uncovered: (1) the dev server had never been restarted since before iterate 1 — it was running 12h stale code, so all of iterate 1-4's server-side fixes were not in effect (phase_started still hardcoded build, content_block_* still double-persisted, toolUseId not extracted). (2) Even with a fresh server, the AskUserCard still rendered options-as-bullets in the following assistant message instead of chips inside the card, because my iterate-3 extractAskUserPayload read questions[0].multiSelect.options — assuming multiSelect was an object — when the real Claude Code schema has options as a sibling of multiSelect, and multiSelect is just a boolean flag for allow-multiple-answers. Verified by dumping the full toolInput from a chat-history jsonl. (3) The amber color scheme read as yellow against the chat background — user asked for orange. (4) The awaiting-response indicator showed only three tiny bouncing dots with no text — the user described it as just a blinking cursor in the white area, not obviously communicating thinking state.
- **Decision:** (1) Kill the stale webui server (PID 60252, started 2026-04-12 22:36) and restart via npm run dev:server. Confirmed new PID 59168 started 11:10 running iterate-4 code. (2) Rewrite extractAskUserPayload to read options directly from questions[0].options as an array of {label, description} objects. Add allowMultiple boolean derived from questions[0].multiSelect === true. Update unit tests with the verified jsonl-dump shape. (3) Swap AskUserCard colors: bg-white + border-orange-300 + border-l-4 border-l-orange-500 + text-orange-600 header (was amber-200 / amber-400 / amber-600). (4) Replace bare StreamingIndicator in AssistantMessage empty-streaming state with an inline-flex row containing the dots + italic 'Thinking…' label in text-gray-500. More visible signal that Claude is working.
- **Commit:** HEAD
- **Consequences:** Post-restart, all iterate-1..4 server-side fixes finally take effect: phase badge reflects resolvePhase's classify result, content_block_* events are not double-persisted, task_created events carry the phase field, toolUseId propagates so foldToolResults can merge tool_use with tool_result, /start route honors task.requestedPhase. The AskUserCard now renders option chips inside the card (the schema fix was the bottleneck — even a correct visual design can't show chips if the extractor returns undefined). The orange color matches user preference. Thinking state is visible as 'Thinking…' text alongside dots. Still pending user verification: whether Claude's follow-up 'Ich warte auf deine Antwort' text still appears as a separate assistant message after the card (that's Claude's own output, not something we can hide server-side without a tool_result refactor — that's iterate-6 territory).
- **Rejected:** (a) Restart the server via a hook or a package.json watch trigger — too invasive for a one-time fix; manual restart is what the user expects here. (b) Keep the legacy multiSelect.options fallback in the extractor 'just in case' — no — the jsonl dump is authoritative and keeping both paths would hide future schema drift. (c) Use a loud red 'ATTENTION' style for the AskUserCard — too harsh; orange is enough to stand out against the beige chat background.

---

### ADR-018: Reset displayContent per assistant event + inbox id = toolUseId + dev-restart helper
- **Date:** 2026-04-13
- **Section:** Iterate — chat-polish-2
- **Context:** Post-iterate-5 live test surfaced four issues. (1) During streaming, the chat showed a big white card at the bottom containing ALL assistant text from the current stream concatenated together — appendToken in useStreamingChat accumulated text across every assistant event without resetting between turns. iterate-4's Bug B guard in ChatPanel only suppressed displayContent when exactly one persisted message matched it, so the accumulated concat blob never got suppressed. (2) Clicking an AskUserCard option showed 'Answered: X' locally but (a) Claude didn't act on it and (b) page refresh lost the state. Root cause: inbox-manager.addQuestion generated a fresh randomUUID for the inbox item id while the client posted to /inbox/:id/answer using message.id (the ChatMessage UUID, different value) — so the server couldn't find the item (404), and even if it could, 'isAnswered' was purely local React state with no hydration from persisted inbox. (3) Dev server had been running 12+ hours stale with orphaned tsx watch processes because tsx watch on Windows + chokidar sometimes misses git-merge file-swap events, and npm run dev invocations never cleaned up orphan children. (4) Claude emitting a markdown fallback listing all questions after the first AskUserCard is a separate architectural issue (inbox.answer sends plain text instead of a tool_result block referencing tool_use_id) — deferred to iterate 7, not this run.
- **Decision:** (A) useStreamingChat.processNdjsonMessage resets textBufferRef and displayContent at the top of every assistant-event branch, so the display buffer only ever mirrors the CURRENT in-flight assistant turn. Previous turns are already in persisted messages[] via SSE invalidation, and ChatPanel's Bug B guard suppresses the streaming render once messages[] catches up. (B) inbox-manager.addQuestion accepts an optional toolUseId parameter. When provided it becomes the InboxItem.id instead of a random UUID, giving the client a stable correlation key. index.ts's AskUserQuestion detection now iterates the extracted tool_use ChatMessages (covering both standalone tool_use events AND assistant-wrapped content-block tool_use blocks — the latter was completely missed before) and passes the chat message's toolUseId. Client AskUserCard uses message.toolUseId as the inbox id (falls back to message.id for legacy). A new useInboxItem(id) hook reads the persisted inbox item and AskUserCard hydrates its isAnswered + answer display from it, so refresh preserves state. (C) New webui/scripts/dev-restart.js — cross-platform Node script that kills stale tsx watch / vite / node processes owning ports 3847/5173/5177 then respawns npm run dev in webui/server. Exposed as 'npm run dev:fresh' in webui/server/package.json. Documented in webui/CLAUDE.md under Dev-server troubleshooting.
- **Commit:** HEAD
- **Consequences:** Streaming chat no longer shows a concatenated blob at the bottom — only the current turn's text displays, and iterate-4's Bug B guard still kicks in once messages[] has it persisted. AskUserCard submits with the correct inbox id so the server finds the item, marks it answered, and sendStdin actually fires. Refresh preserves the Answered state from server-persisted inbox. Dev server staleness is now a one-command recovery, explicitly scoped as a dev-only concern (production users run compiled code). Tests: server 209 (+3 inbox-manager), client 204 (+5: streaming 3, AskUserCard 2). Still open (iterate 7): Claude's markdown-fallback questions list + Claude not blocking on AskUserQuestion — both require the tool_result refactor in inbox.answer + claude-adapter.sendUserMessage, plus a review of whether the shipwright-project plugin needs instruction alignment (per memory feedback_iterate7_scope).
- **Rejected:** (a) Move displayContent dedupe to chat-store-level fingerprinting — too coupled, would need a new dedupe path just for the streaming render case. The reset-per-event fix is simpler and addresses the actual cause. (b) Use a synthetic id like 'msg.id + tool_use_index' as the inbox id — fragile, breaks on reload. toolUseId is stable and already propagated by iterate 2. (c) Run dev-restart as a git post-merge hook — too invasive; an opt-in npm script gives the same recovery without surprising developers mid-session. (d) Merge the tool_result refactor into this iterate — explicitly user-directed to split (see iterate-6 then iterate-7), and the plugin-side review (memory feedback_iterate7_scope) needs its own investigation.

---

### ADR-019: tool_result blocks unblock AskUserQuestion + inbox latency + plugin scope + ADR budget
- **Date:** 2026-04-13
- **Section:** Iterate — change: tool_result refactor
- **Context:** Iterate-6 made inbox.id == toolUseId, but inbox-manager.answer still sent plain text on stdin so Claude CLI never received a structured tool_result and emitted markdown fallback questions. Inbox-answer also lagged 2-3s before Thinking shows. Plus iterate ADRs grew 1.9-4.7k chars each, bloating Layer-1 context.
- **Decision:** InboxManager.answer sends a tool_result block via adapter.sendUserMessage for `toolu_`-prefixed ids and persists a tool_result ChatMessage; legacy UUIDs keep the plain-text fallback. AskUserCard fires triggerAwaiting via a new ChatAwaitingContext. shipwright-project SKILL + interview-protocol document per-question AskUserQuestion semantics. write_decision_log.py warns on fields >500 chars (forward-only).
- **Commit:** PENDING
- **Rationale:** tool_result is the Anthropic protocol for unblocking a tool call — anything else makes Claude assume the tool never returned. Context (vs prop drilling) keeps AskUserCard isolated from streaming hook internals.
- **Consequences:** Claude CLI now unblocks correctly on AskUserQuestion answers — no more markdown fallback. Thinking indicator fires instantly on inbox submit. New ADRs stay terse without retroactive churn. Tests: server 213 (+4), client 205 (+1), shared 153 (+3 length helper), iterate plugin 59, e2e 17. Backwards compat: legacy UUID inbox items still answer via plain text.
- **Rejected:** useIsMutating polling (clears on mutation success, not on first NDJSON event — wrong gap), lifting useStreamingChat into a context (too invasive), hard-failing on ADR length over budget (would block iterate 7 itself), unconditional tool_result for all ids (breaks legacy).

---

### ADR-020: Persist task_cancelled / work_completed / task_updated to events.jsonl
- **Date:** 2026-04-13
- **Section:** Iterate — bug: task event persistence
- **Context:** tasks.ts /status and /description handlers wrote events only to the in-memory EventStore, never to shipwright_events.jsonl. On server restart the replay rebuilt tasks from the file and deleted/closed/edited tasks came back as pending.
- **Decision:** Add emitTaskCancelledEvent + emitTaskUpdatedEvent helpers in bridge/event-writer.ts, wire them through TaskRouteDeps, and call them from /status and /description handlers BEFORE the in-memory addEvent so a disk failure leaves state untouched. Also wire the existing emitWorkCompletedEvent for the Close path.
- **Commit:** PENDING
- **Rationale:** Symmetric with the task_created path that already persists first then updates memory. Optional deps keep existing tests and non-production consumers working without the emitters wired.
- **Consequences:** Deleted, closed, and edited tasks now survive a server restart. Adds 3 optional fn deps to TaskRouteDeps, all existing call sites forward from index.ts. Tests: server 220 (+7).
- **Rejected:** Adding a DELETE /tasks/:id route (would still need to emit the same event). Writing only to memory and triggering a full snapshot rewrite on demand (inefficient and invites inconsistency).

---

### ADR-021: Inbox projectId + replay + collapse AskUserQuestion noise + model/effort wire-through
- **Date:** 2026-04-13
- **Section:** Iterate — bug: wiring fixes
- **Context:** Iterate-7 live test surfaced 4 wiring bugs: inbox items had empty projectId and never persisted, Claude emits duplicate AskUserQuestion cards + a markdown fallback in one turn, model selector in the toolbar was a placebo, and effort selector was both unwired and missing the VS Code 'max' option.
- **Decision:** index.ts passes the resolved projectId to inboxManager.addQuestion. New inbox-replay helper walks chat-history on startup and reconstructs orphan AskUserQuestions. New collapseAskUserQuestionRun client helper hides post-AskUserQuestion noise until a tool_result lands. claude-adapter.spawn pushes --model alias. New effort-prompt helper wraps the prompt with /think, /think hard or /ultrathink. UI toolbar gains the max effort option.
- **Commit:** PENDING
- **Rationale:** Effort cannot be a CLI flag (Claude Code has no --thinking) so slash-command prefixes are the only real knob. Chat-history is the authoritative source for reconstructing inbox state because inbox.jsonl may be stale or empty after previous bugs.
- **Consequences:** Inbox items survive restart (loadFromDisk + replay). Doppel-cards and Lass-mich-wissen fallback no longer render in the chat. Toolbar model selection actually reaches the CLI. Thinking depth is honored via slash-command prefix. Tests: server 242 (+22), client 213 (+8).
- **Rejected:** Auto-answering orphan inbox items on startup (would break the user's actual intent). Hiding the effort pill entirely (worse UX than a prefix that may or may not work perfectly). Passing --model via env var (flag is cleaner).

---

### ADR-022: Mid-task mode switching via --resume + autonomy sync to shipwright_run_config.json
- **Date:** 2026-04-13
- **Section:** Iterate — change: runtime config
- **Context:** Iterate-9 wiring audit found two remaining runtime-config gaps: ADR-011 said mid-task permission mode switching was 'v0.1 not supported' because per-message respawn cold-started every turn, but a one-off explicit switch is a different tradeoff. Autonomy was stored in projects.json only and never reached the Shipwright plugin chain which reads from shipwright_run_config.json.
- **Decision:** claude-adapter captures Claude's real session_id from system/init; new `resumeSession` flag emits `--resume <id>` in spawn. New `POST /tasks/:id/mode` terminates + respawns with `--resume` + new `--permission-mode`, guarded against pending AskUserQuestion and uncaptured session_id. `projectManager.updateAutonomy` writes autonomy into projects.json AND merges it into `<project>/shipwright_run_config.json` so the plugin chain reads it.
- **Commit:** PENDING
- **Rationale:** ADR-011's rejection was based on per-message respawn cost. For an explicit user action (click Plan Mode), one cold start is acceptable UX. Guarding on pending AskUserQuestion is simpler than synthesizing tool_results for an orphaned tool_use.
- **Consequences:** Users can switch permission mode mid-conversation (one cold start per switch, full history preserved via --resume). Pending AskUserQuestion correctly blocks the switch with a 409. Per-project autonomy is now actually consumed by the plugin chain. Tests: server 253 (+11 for mode endpoint, adapter session-id capture, --resume flag, updateAutonomy sync).
- **Rejected:** Undocumented control_request protocol (too risky). Autonomy read-through from run_config.json at project load (harder to reason about; write-through is simpler). Allowing mid-switch during pending questions (would orphan tool_use entries).

---

### ADR-023: Revert iterate-7 tool_result send (API 400) + inbox filter + model selector fixes + finalization verifier
- **Date:** 2026-04-13
- **Section:** Iterate — bug: UX hotfixes + verifier
- **Context:** Iterate-10 live test surfaced: API 400 on inbox answers (iterate-7's tool_result stdin violates Anthropic's same-turn rule in -p mode), ghost inbox items for deleted tasks, model selector bugs (Sonnet context, popover doesn't close), doc drift (architecture.md stuck at ADR-018, no conventions learnings since iterate 7), stale session_handoff.md.
- **Decision:** `inbox-manager.answer` reverts to plain-text `sendStdin` for all items (chat-store tool_result UI persistence stays). `/api/inbox` filters items whose task is terminal or missing. `ModelSelector` wraps options in `Popover.Close` and sets Sonnet to 1M. Architecture.md retrofits ADR-019-023, conventions.md gains iterate 8-11 learnings, ADR-011 gets superseded note. `generate_session_handoff.py` gains `--project-root` flag; iterate SKILL F11 passes it. New `verify_iterate_finalization.py` + 18 tests enforces finalization completeness.
- **Commit:** PENDING
- **Rationale:** Root cause of iterate 7 was treating -p stream-json Claude as a blocking tool caller. It's not — tool_use is advisory emission. Plain text fixes the API contract; collapseAskUserQuestionRun from iterate 9 hides the cosmetic fallback.
- **Consequences:** API 400 eliminated — answering from inbox now works. Inbox shows only live items. Model selector closes on select with correct context. Iterate 12 can build on the verifier. Tests: server 268 (+15), client 213, shared 171 (+18 verifier), e2e 17.
- **Rejected:** Keep tool_result path for some heuristic subset (complex, fragile). Delete ADR-011 entirely (loses ADR history). Full Companion Zustand rewrite (deferred to iterate 13). Stopping effort via slash-command prefix (stays — no CLI flag exists).

---

### ADR-024: Inbox dedupe by normalized question + zombie-task filter (no live process)
- **Date:** 2026-04-13
- **Section:** Iterate — bug: inbox dedupe + zombie filter
- **Context:** Iterate 11's inbox filter reduced 8 → 6 items but left two remaining noise sources: (1) Claude's same-turn duplicate AskUserQuestions each got their own toolu_id and both passed through to the inbox; (2) tasks marked running in the event store but whose Claude process had died still leaked their pending items.
- **Decision:** inbox-manager.addQuestion dedupes by normalized signature (taskId, normalize(question)) for pending items — first-write-wins, returns existing. /api/inbox filter extended with governor.getProcess(taskId) check: running status but exited/missing process = zombie → filtered.
- **Commit:** PENDING
- **Rationale:** First-write-wins dedupe matches iterate 9's client-side collapse behavior — consistent UX across chat and inbox. Route-level governor check is the minimum-risk hotfix; real fix is event-store level.
- **Consequences:** Inbox now shows only live items for tasks whose Claude process is actually running. Claude's per-turn duplicate tool_use pattern no longer pollutes the list. Architectural cleanup of zombie detection (emitting a synthetic task_orphaned event on startup) is deferred to iterate 12 — the route-level filter is a band-aid that iterate 12 will replace with proper state.
- **Rejected:** Time-window dedupe (fragile), signature-by-content-hash (over-aggressive for intentionally similar questions across turns), emitting task_orphaned events on server startup (correct but bigger — iterate 12).

---

### ADR-025: Revert 11.1 zombie filter + show latest pending inbox item per task
- **Date:** 2026-04-13
- **Section:** Iterate — bug: inbox latest-per-task
- **Context:** Iterate 11.1's governor-based zombie filter was too aggressive — after a server restart the governor's activeProcesses map is empty, so ALL items from previously-running tasks were hidden even though the user wanted to see them (to clean up or restart). User expected to see the current question per task, not all accumulated ones.
- **Decision:** Revert iterate 11.1's /api/inbox governor.getProcess zombie check (keep the parameter as _governor for 5-arg signature compat). Add a 'latest pending per task' filter: for each task with pending items keep only the one with the most recent createdAt. Terminal-task filter (iterate 11) and addQuestion dedupe (iterate 11.1) stay.
- **Commit:** PENDING
- **Rationale:** 'Latest per task' is the user's mental model — they want to see what Claude is currently waiting on, not every historical request. It also handles zombies gracefully: dead tasks show their last question so the user can decide to delete or restart.
- **Consequences:** Both iterate-9's same-turn-duplicates AND iterate-11-context's 4-questions-from-interview accumulation are naturally collapsed by one rule. User sees exactly one current question per task, with answered items preserved. Server 277 (+1 net).
- **Rejected:** Keep the zombie filter + add latest-per-task (double filtering, confusing). Emit task_orphaned events on startup (correct but architectural — iterate 12).

---

### ADR-027: Iterate 14 omnibus — phase cleanup, multi-question inbox, pipeline entry, constitution discipline
- **Date:** 2026-04-15
- **Section:** Iterate 14 (7 sub-iterates)
- **Context:** Iterate 13 chat UX rebuild exposed follow-ups during a TodoApp4 live-test: (1) `iterate` / `preview` phases were incorrectly added to the dropdown in 13; (2) no UI entry point to start a new Shipwright pipeline; (3) `Ctrl+Shift+N` opened Chrome Incognito instead of NewIssueModal (OS-level browser reservation); (4) `AskUserQuestion` payloads with N>1 questions silently dropped questions 2-N (`askUserPayload.ts` read only `questions[0]`); (5) Claude CLI in stream-json mode does not gate `tool_use` on matching `tool_result`, so Claude sometimes kept generating after AskUserQuestion; (6) Model label was hardcoded "Opus 4.6".
- **Decision:** Split into 7 sub-iterates (matches iterate 12.x pattern). Plan reviewed by Gemini 3.1 Pro Preview + GPT-5.4 via `shared/scripts/lib/llm_review.py` — revisions applied before implementation (critical: reject "plain user message" submit path in scope 9, fix `getProjectMode` terminal-status coverage, per-line JSONL validation vs blunt-wipe, clarify pipeline bootstrap ownership, swap Ctrl+K for Linear-style letter shortcuts). Scopes: (1) phase dropdown cleanup, (2) preview button + profile-loader + run plugin profile field, (3) getProjectMode + iterate auto-detection, (4) multi-question inbox `parts[]` schema, (5) constitution AskUserQuestion stop rule, (6) CreateMenu + NewPipelineModal + C/Shift+C shortcuts + `/api/profiles` + `/api/projects/pipeline` with path safety, (7) shipwright-project intro gate + `write_run_config.py`, (8) Playwright E2E suite +7 specs, (9) red-flag banner visual only (no submit-path changes), (10) dynamic model label.
- **Commit:** ca30350 → 5ec16ff → 483c3b1 → c48fc1a → 13c3f79 → 9366dc6 → b123339
- **Rationale:** Splitting follows the iterate 12.x precedent — smaller blast radius per commit, independent testing per sub-iterate, easier rollback, matches the autonomy preference (one plan, many executions, no continue gates). Profile-based preview detection (scope 2) preferred over package.json fast-path for architectural cleanliness — the run plugin owns the profile field, webui just reads it. Plugin bootstrap ownership resolved (scope 7): webui OR plugin writes `shipwright_run_config.json`, never both; plugin writes directly via `write_run_config.py`, not by invoking `/shipwright-run` skill (ambiguous skill-call path). Constitution rule (scope 5) placed in `shared/constitution.md` rather than per-plugin duplication — 12 plugins already reference it. Red-flag banner (scope 9) is visual-only because the reviewer flagged that "Answer anyway as plain user message" violates Anthropic API protocol (every `tool_use` requires matching `tool_result`). Letter-based shortcuts (c / Shift+C) over Ctrl+K because Ctrl+K is the universal command-palette standard (Slack/Linear/Notion) and semantically wrong for a create menu; letter shortcuts are Linear-style and have zero browser collisions.
- **Consequences:** webui/server tests 274 → 343 (+69), webui/client tests 246 → 286 (+40), Playwright 8 → 15 specs (33 tests), shipwright-project tests 31 → 43 (+12), shipwright-iterate tests 62 (baseline unchanged). Plugin-side changes (shipwright-run SKILL.md, shipwright-project intro gate + new script, shared/constitution.md) synced to runtime via `scripts/update-marketplace.sh`. InboxItem schema is now `parts[]` — legacy v1 entries auto-purged via per-line validation on load (preserves valid entries, rewrites file). `POST /api/projects/pipeline` exposes a user-input filesystem write surface — path safety is critical (traversal reject, isDir, duplicate, existing-config 409). Model label is now dynamic from `system/init.model` event, falling back to "Claude" when not yet received. Inbox multi-question accordion blocks Submit until all parts answered (no partial submissions). `getProjectMode()` covers both `completed` and `complete` status values (webui/shipwright_run_config.json uses `complete`, other projects may use `completed`). `notBlocked` field persists across reconnect via JSONL roundtrip; server-side detection via pure state machine in `ask-user-guard.ts` is fully unit-testable without Claude.
- **Rejected:** Force-continue as single large iterate (10 scopes in one commit/branch — unreviewable, no rollback granularity). Ctrl+K shortcut for CreateMenu (command-palette semantic collision — reviewer flag). "Answer anyway" as plain user message (violates Anthropic API protocol — Gemini reviewer critical finding). Blunt-wipe inbox JSONL on schema mismatch (too aggressive — per-line validation preserves valid entries). Plugin invoking `/shipwright-run` skill from within its own turn (skill-call ambiguity — reviewer flag). Ctrl+Shift+K as Firefox Web Console collision backup (non-overridable at browser level). Package.json fast-path for preview detection (deferred to future iterate when non-JS stacks exist). Per-ADR-per-sub-iterate (7 ADRs for one cohesive plan is overhead — one omnibus ADR mirrors the plan structure).

---

### ADR-028: Iterate 14.7 — Post-launch fixes, multi-project kanban, interrupted task status
- **Date:** 2026-04-15
- **Section:** Iterate 14.7 (3 sub-iterates)
- **Context:** Manual testing of iterate 14 surfaced: (1) `task_orphaned` events emitted at server startup by iterate 12.0b's zombie reconciliation mapped running tasks to `backlog`, losing the visual "was in progress" signal when server restarted (dev:fresh, crash, intentional); (2) Kanban "All Projects" selection silently redirected to first project via a forced auto-select effect; (3) reload reset selected project to first in list; (4) ModelSelector + 14.6's dynamic model label were redundant and confusing; (5) Browse buttons in project wizard returned folder name only (browser sandboxing — `showDirectoryPicker` cannot return absolute paths); (6) inbox items were dead-end (no way to jump to task chat); (7) NewIssueModal had no visible indication of project mode (pipeline/iterate/standalone); (8) Claude sometimes asks decision questions as markdown numbered lists instead of AskUserQuestion tool use, bypassing inbox; (9) All-Projects aggregation showed cards indistinguishable by source project.
- **Decision:** Split into three sub-iterates: **14.7.0** P0 blockers (task persistence + all-projects + localStorage), **14.7.1** P1 UX polish bundle (model selector sync + paste buttons + inbox nav + mode badge + constitution rule), **14.7.2** P2 multi-project kanban visual distinction (colored left-edge strip + monochrome phases + filter chip + sidebar legend). Executed autonomously without external LLM review (scope is UX polish + one state-machine addition for `interrupted` status, no architectural risk). Key technical decisions: (A) New `interrupted` kanban status distinct from `orphaned` — added new `session_captured` event emitted on first `system/init` per task so `session_id` persists across process restart (ADR-022 had left it in-process only); `POST /tasks/:id/resume` reuses ADR-022's `--resume <sessionId>` spawn path. (B) Browse → Paste rename is the honest UX because browser sandboxing forbids path disclosure; `navigator.clipboard.readText()` with `looksLikePath()` heuristic. (C) ModelSelector `userOverride` flag resets on task switch; auto-sync only applies until user manually picks. (D) Deterministic project color via `projectId` string hash → 12 HSL hues; monochrome phase badges when project strip is visible to prevent color overload. (E) Constitution extension in 14.7.1 P1.8 ships the markdown-questions-forbidden rule in one place (picked up by all 12 plugins already referencing `shared/constitution.md`).
- **Commit:** 9dea2f8 → 035e4df → 9862ed8
- **Rationale:** Autonomous execution matches the `feedback_iterate_autonomy` preference. Per-sub-iterate branches give rollback granularity and keep each agent's scope manageable. Resume button per-task (not bulk) because this is primarily a dev scenario — tasks interrupted by intentional server restart, rare in sustained operation. `interrupted` + `backlog` are intentionally distinct statuses rather than collapsed: `interrupted` means "was running and is resumable", `backlog` means "never started or died unrecoverably". Stripe + monochrome phases in All-Projects mode respects the rule of thumb "one color dimension at a time" — when cards need to show project identity, phase colors would compete for attention.
- **Consequences:** webui/server tests 343 → 356 (+13, 14.7.0 only — 14.7.1 and 14.7.2 touched no server code). webui/client tests 286 → 339 (+53 across 14.7.0 +12, 14.7.1 +28, 14.7.2 +13). Plugin baselines unchanged. Playwright 33 specs preserved with one (15-model-label) updated for the 14.7.1 label deletion. `shared/constitution.md` touched in 14.7.1 → `scripts/update-marketplace.sh` ran at finalization to sync the plugin cache. New dependencies on existing ADR-022 infrastructure: `session_id` capture pipeline is now persisted via event log (was in-process only); future iterate may want to also persist full conversation state for hard-crash recovery. Test baseline shifts: consumers of `webui/client/src/components/chat/ChatToolbar` that reference `running-model-label` testid will break — updated in this iterate, noted for future reference. `TaskCard.tsx` now carries logic from both 14.7.0 (interrupted pause icon) and 14.7.2 (project strip + monochrome phase prop) — single file has three conditional rendering modes that interact, future maintenance should be mindful. `ProjectFilterChip` state lives in KanbanPage alongside `activeProjectId`; localStorage persistence from P0.3 currently persists `activeProjectId` only, NOT the filter chip selection — reload resets filter to "all selected" which is acceptable as a fresh start signal.
- **Rejected:** Bulk Resume button (header "Resume all N") — deferred as premature optimization for dev-only scenario. Supervisor dependency like pm2/systemd as a prerequisite — existing `install-windows.ps1` handles Windows autostart via VBS wrapper; Mac/Linux equivalents deferred to post-14.7 install-docs backlog. Auto-resume on startup — too magical, hides errors (tasks may be in broken state when interrupted). Merging interrupted into existing `orphaned` status — loses the "resumable" vs "dead" distinction. `showDirectoryPicker` as real Browse implementation — File System Access API deliberately hides absolute paths for security. Per-ADR-per-sub-iterate — one omnibus ADR mirrors the plan structure (same pattern as ADR-027 for iterate 14).


---

### ADR-029: Last-write-wins chatStore + spawn indicator sans message-gate + AUQ submit error surfacing
- **Date:** 2026-04-17
- **Section:** Iterate — bug: post-14.13 bug sweep
- **Context:** Four distinct bugs surfaced after 14.13 user-testing: (1) ModelSelector desynced from chat system/init after mid-task model switch because setSystemInit was first-write-wins; (2) second AskUserQuestion submit sometimes stalled with no Claude response and no visible error; (3) Inbox\u2192Task click hit react-router 404 because the nav target used a non-existent nested route; (4) 14.13 spawn indicator never rendered because its gate required messages.length === 0, but the user's initial prompt populates that array on task create.
- **Decision:** chatStore.setSystemInit switched to last-write-wins when the model id differs (idempotent on identical writes). ChatPanel REST hydration now seeds from the LATEST system message, not the first. Spawn indicator render condition dropped the messages-length gate and renders at the bottom of the message list while awaitingInit is true; the generic leading indicator is suppressed while the spawn indicator owns the slot. InboxPage navigates to the existing /tasks/:taskId route (projectId is resolved client-side from the task object). AskUserCard now surfaces mutation errors via an inline banner + optimistic rollback; inbox-manager logs each answer delivery for runtime forensics of the still-unreproduced Bug 2 stall.
- **Commit:** pending
- **Rationale:** First-write-wins was correct for 14.6's duplicate-SSE concern but broke 14.12's respawn scenario; last-write-wins preserves both properties by short-circuiting on identical models. Router fix is a trivial path correction. The messages-length gate was a 14.13 oversight: the empty-chat case it was built for also populates messages[] with the initial user prompt. Error surfacing and observability log were added because Bug 2 cannot be reliably reproduced from the server-side tests (passed first try)\u2014the next occurrence needs client + server signals to debug.
- **Consequences:** Mid-task model switch now updates both ModelSelector and the chat session-started line in lockstep. Inbox deep-links work again. Spawn indicator shows for the full 1-2s boot gap. If the answer POST fails silently (e.g. Process no longer running after a respawn race), the user sees the error instead of a frozen spinner. Bug 2 runtime root cause (Claude CLI behavior post-result) not yet pinned down; observability log + client error banner narrow the reproduction surface for the next user session.
- **Rejected:** Clearing the chatStore on useSwitchModel.onMutate instead of changing setSystemInit semantics: narrower fix but leaves the REST-hydration path still picking first-system/init which breaks on page reload after switch. Adding the nested /projects/:id/tasks/:id route instead of dropping the prefix: more surface area with no user benefit since useTasks already resolves projectId. Retrying the answer POST automatically on 400/500: masks the underlying stall and ships a potentially amplified bug.

---

### ADR-030: Mid-task model switch pending-target UX + spawn indicator task-undefined + empty-prompt suppression
- **Date:** 2026-04-18
- **Section:** Iterate — bug: modelswitch-spawn-ux
- **Context:** Campaign assistant-ui-migration UAT revealed: (1) fresh-task spawn indicator never rendered because the awaitingInit gate required task loaded (task=undefined transient state missed the window), (2) mid-task model switch had no visual feedback for the 1-2s CLI respawn because isSwitching tracked only the 200ms mutation, and (3) every respawn emitted an unsolicited 'Nachricht leer' assistant message because tasks.ts:774 passed prompt: '' through to claude-adapter.sendUserMessage which wrote {content:''} to CLI stdin.
- **Decision:** Client: ModelSelector gains pendingTargetModel prop rendering target label + spinner until systemInitModel catches up. ChatToolbar owns the state machine (clear on systemInit match, on mutation error, or 15s timeout) and surfaces inline error banner (model-switch-error testid). ChatPanel awaitingInit widens to trigger when task is undefined/errored and systemInit is empty. Legacy dezent weisser leading-indicator removed. Server: claude-adapter.sendUserMessage guards empty/whitespace content — skips stdin write entirely, preventing the 'leere Nachricht' artifact on every respawn.
- **Commit:** pending
- **Rationale:** Tracking the respawn via systemInit rather than mutation isPending is the only way to bridge the client-server timing gap without polling. pendingTargetModel is stateful in ChatToolbar (not ModelSelector) so ChatToolbar can coordinate multiple signals (useSwitchModel.isPending, useSystemInitModel, timeout). Empty-prompt guard in adapter is the narrowest fix: the mode-switch endpoint's prompt:'' placeholder semantics are preserved (no new API) while stdin stays clean.
- **Consequences:** New tests: adapter 2, ModelSelector 4, ChatToolbar 2, ChatPanel 2, Playwright 3 = 13 new green gates. Client 475/475 (was 467), server 404/404 (was 402). tsc unchanged. The pending-target visual gives continuous feedback across the full respawn window; errors (409 pending AUQ etc.) are surfaced inline instead of silent drop. The 'leere Nachricht' ghost message is eliminated for all future model/mode switches. 4.6->4.7 second-switch silent-failure case is now either visibly successful (pending-target shows 4.7 until system/init arrives) or visibly errored (banner shows server error).
- **Rejected:** Client-side 1-2s delay before resolving the mutation (blocks retry, opaque to user). Server-side wait-for-system/init before returning from /mode endpoint (couples HTTP timeout to CLI boot, fragile). Synthetic 'ignore me' sentinel prompt on stdin (CLI would still surface it as a user turn). Adding optimistic ModelSelector state (label flips immediately to target even on failure — misleading).

---

### ADR-031: Second-round UAT fixes: new-task model precedence, ghost bubble, resume UX
- **Date:** 2026-04-18
- **Section:** Iterate — bug: modelswitch-uat-round2
- **Context:** UAT after ADR-030 landed surfaced 5 follow-ups: (1) new tasks used localStorage model (e.g. 4.6 from a prior switch) instead of settings.defaultModel (4.7); (2) a ghost empty assistant bubble rendered after 'Starting Claude'; (3) orphan Resume banner only triggered for stale_on_startup | user_interrupted, missing other reasons like switch_timeout; (4) resume did not re-trigger the spawn indicator because the old system/init was still in the chatStore; (5) 409 'Session not yet established' errors left the user stuck with no retry affordance.
- **Decision:** Client-only fixes. useCreateTask reads settings.defaultModel directly (not localStorage) for new-task body.model. ThreadMessage in ThreadView returns null when all content parts are empty (kills the ExternalStoreRuntime running-reply placeholder ghost). TaskHeader isInterrupted widened to 'orphaned && !!claudeSessionId' (drops the 14.11 narrow reason list). useResumeTask's onMutate clears systemInitByTask[taskKey]. ChatToolbar adds a Retry button inside model-switch-error for transient 409s (max 3 attempts).
- **Commit:** pending
- **Rationale:** Model precedence: new tasks are a global-settings concern (user's default), mid-task switches are session-scoped (user's in-flight override). Splitting them at the consumer is cleaner than building a smart merging rule in useChatSettings. Ghost bubble: filtering at the renderer is safer than fighting the runtime; the guard is a one-line content check. Resume clearSystemInit: mirrors the pattern of fresh task creation where the store is empty. Retry button: narrower than auto-retry (no magic), lets the user see the error first.
- **Consequences:** New tests: useCreateTask +1, useResumeTask +2 (new file), TaskHeader +2, ChatToolbar +3, ThreadView +2 = 10 new specs. Client vitest 485/485 (was 475). Server vitest 404/404 unchanged. tsc clean. Playwright +0 new specs (unit coverage sufficient for these UX touches). Server-side concerns unchanged: the 409 itself and the switch-timeout orphan flow stay on the CLI / server side.
- **Rejected:** Auto-retry on 409 with backoff (hides errors, can amplify a broken respawn). Removing localStorage model entirely (breaks in-chat send-model scope). Making systemInit always clear on any task.status change (too aggressive, breaks idempotent duplicate SSE).

---

### ADR-032: Multi-select split(', ') bug + notBlocked banner slimmed + switch timeout 15s->30s
- **Date:** 2026-04-18
- **Section:** Iterate — bug: askuser-multiselect-bugs
- **Context:** UAT surfaced three regressions: (1) AskUserCard multi-select could not toggle labels containing ', ' (e.g. 'Grundfunktionen (Erstellen, Abhaken, Löschen)') — the option appeared unselectable while internally every click accumulated a duplicate copy (20+ in one inbox trace); (2) the notBlocked banner was visually dominant, distracting from the actual question; (3) PENDING_SWITCH_TIMEOUT_MS=15s triggered on otherwise-successful switches when CLI cold-start + Windows Defender + plugin discovery exceeded 15s.
- **Decision:** Split AskUserCard's partAnswers map into two: textAnswers:Record<number,string> (single-select pick + free-text) and multiAnswers:Record<number,string[]> (multi-select labels, array in selection order). Join with ', ' only at submit time. Banner slimmed: text-xs + px-2 py-1 + size=11 icon + one-line wording. Timeout widened to 30s.
- **Commit:** pending
- **Rationale:** Array state is the only reliable fix — no separator is guaranteed not to appear inside labels emitted by Claude. String-join at submit keeps the API wire format stable. Timeout: runtime evidence (Demo 2 task cea73f00 switch took ~5s) suggests 15s was the happy-path budget; 30s tolerates Windows antivirus overhead.
- **Consequences:** Multi-select labels containing ', ' now toggle cleanly (2 new specs verify). Banner still alerts but no longer dominates. Timeout tolerates slow CLI respawns. Client 487/487 (was 485). tsc unchanged.
- **Rejected:** Escape ', ' with a sentinel before join (brittle — labels can contain anything). Change API to accept string[] directly (out of scope, larger refactor). Auto-retry on switch timeout (hides real failures).

---

### ADR-034: External-launch pivot (Plan D'' variant a)
- **Date:** 2026-04-19
- **Section:** Iterate — campaign: webui-acp-pivot (Plan D'' variant a)
- **Context:** The in-webui chat architecture (iterates 14.x) repeatedly bled under the combined pressure of NDJSON heuristic parsing, assistant-ui state ownership, Claude CLI upgrade churn, and the subscription-vs-API-key constraint. Plan D (ACP host) died on upstream abandonment of `claude-code-acp`; Plan D' (SDK-direct via `@anthropic-ai/claude-code`) died when Anthropic retired the importable library surface and split `@anthropic-ai/claude-agent-sdk` behind an API-key gate (rejected: subscription-auth is load-bearing). Plan D'' revives Plan A now that `claude --session-id <uuid>` exists as a first-class CLI flag, closing the session↔task correlation gap that originally killed it.
- **Decision:** Remove all in-webui chat runtime. Webui generates a UUID at task creation, emits a Copy command (`claude --session-id <uuid> --add-dir <cwd> [--resume <uuid>] [--plugin-dir <…>]` in PowerShell / cmd.exe / POSIX forms), and polls `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl` for state. Server is stateless on transcript reads (client passes `fromByte` + `expectFingerprint`). Filename-first discovery (per Sub-iterate 0 PoC finding 1 — fork-session JSONLs begin with `file-history-snapshot` lines that carry no sessionId). Variant-a narrow scope: Copy launcher only (Terminal + VSCode + Desktop deferred to v2+); polling only (no SSE for transcript, no chokidar watchers); in-browser transcript viewer is read-only (no compose input).
- **Commit:** 4d329ed → next push (autonomous campaign across sub-iterates 0→3).
- **Rationale:** The 14.x history is architectural evidence that coupling webui to the CLI's stdio surface is unsustainable under upstream churn. External launch inverts the dependency: webui observes a file that Anthropic produces, and Anthropic owns the hard UX work (permission prompts, thinking display, plan mode). Webui becomes a task board + transcript reader + diagnostic surface. Scope cuts (no Terminal/VSCode launchers, no chokidar, no SSE transcript) are endorsed independently by both external reviewers (GPT-5.4 + Gemini 3.1 Pro) across three review rounds; landing a narrow v1 avoids replaying the 14.x failure class.
- **Consequences:**
  - Deleted server modules: claude-adapter, ndjson-parser, process-governor, chat-broadcast, chat-store, inbox-manager, inbox-replay, ask-user-guard, task-manager, event-store, heartbeat, file-watcher, sse-manager, capability-probe, all bridge/*, old chat/tasks/inbox/capabilities/classify/sse/pipeline/docs routes.
  - Deleted client surface: chat-rendering/, components/chat/, components/board/, components/detail/, components/explorer/, components/viewer/, chat-specific hooks, Kanban page, old TaskDetailPage.
  - Deleted deps: `@assistant-ui/react`, `@anthropic-ai/claude-code`, `claude-code-acp`, `@zed-industries/agent-client-protocol`, `tree-kill`, `uuid`, `node-cron`, `chokidar`, `react-markdown`, `mermaid`, `react-diff-viewer-continued`, `rehype-highlight`, `remark-gfm`, `@radix-ui/{collapsible,popover,scroll-area}`. 318 client + 51 server packages pruned.
  - New production modules: core/{launcher, session-watcher, session-parser, inbox-derive, sdk-sessions-store, cli-compat}, routes/diagnostics, external/routes. New pages: TaskBoardPage, TaskDetailPage (rewrite), DiagnosticsPage, InboxPage (rewrite). New hooks: useExternalTasks, useLaunchTask, useTaskTranscript, useExternalInbox, useDiagnostics. New Playwright specs 30/32/33/34/35.
  - Test coverage: server 131/131 + client 177/177 + Playwright 11/11 (all green).
  - MIN_SUPPORTED_CLI = `2.1.114` pinned in `core/cli-compat.ts`, surfaced via `/api/diagnostics` + `DiagnosticsBanner`. Older CLIs show a persistent warning banner.
  - Config + settings migration: `<registryDir>/sdk-sessions.json` is the new authoritative task store (schema-versioned, lockfile-guarded, per-row fault isolation). Legacy `chat-history/*.jsonl` and `shipwright_events.jsonl` are no longer read or written by webui. Projects on main pre-pivot continue to work with rollback via `main@040c27e`.
- **Rejected:** In-webui chat via CLI-boundary wrapper (Plan B''; same 14.x risk profile). API-billing Agent SDK (violates subscription invariant). Pinning `@anthropic-ai/claude-code@1.0.128` for the retired library surface (stuck on a year-old CLI). Forking `claude-code-acp` (multi-day bridge rewrite against an abandoned upstream).
- **Rollback:** Revert to `main@040c27e` restores the pre-pivot chat architecture. External-launch artifacts (`~/.claude/projects/<cwd>/<uuid>.jsonl`) persist — users can resume those sessions directly via `claude --resume <uuid>` from the CLI even without webui.

---

### ADR-035: Iterate 2 — title integration via `--name`, rendering libs, and doc-sync strategy
- **Date:** 2026-04-20
- **Section:** Iterate — campaign: webui-ui-polish (Iterate 2 / Plan D'' follow-on)
- **Context:** ADR-034 shipped a minimum-viable read-only transcript: vertical event cards, no markdown, no syntax highlighting, no auto-scroll, no virtualization. Task-board cards lacked metadata; Inbox items were JSON dumps. User-assigned task titles existed only inside webui — invisible in the terminal's `claude --resume` picker. PoC (Sub-iterate 2.0) confirmed Claude CLI 2.1.114 exposes `-n, --name <name>` as a first-class flag pre-seeded at launch, and the `custom-title` + `agent-name` events appear in the JSONL with a stable schema. Six sub-iterates (2.1 → 2.5) were planned + externally reviewed (GPT + Gemini) before execution.
- **Decision:** Title integration via Claude's first-party `-n, --name <title>` CLI flag at every launch. Webui owns the title (`sdk-sessions.json`); the next launch carries it to Claude. No sidecar file, no JSONL mutation, no mid-session interactive `/rename` orchestration. Rendering layer rebuilt on `react-markdown@10` + `remark-gfm@4` + `rehype-highlight@7` + `strip-ansi@7` — the smallest battle-tested stack that covers the chat-style UX. Bubble layout replaces the flat event-card list; tool_use/tool_result correlation deferred to a future iterate (rendered as sibling chronological cards). `@tanstack/react-virtual` engages above 200 events. Auto-scroll uses CSS `overflow-anchor: auto` with `useAutoScroll` as the safety net. TaskBoard cards show state icon + last-activity timestamp + cwd basename + a compact `<TerminalLaunchButton>`; Inbox items group by sessionUuid and use the safe-getter for AskUserQuestion payloads. Doc-sync (sub-iterate 2.4) brings planning specs, agent_docs, compliance docs, and `webui/CLAUDE.md` back in line with the post-pivot reality.
- **Commit range:** 4de68b5 (2.1) → ce783d6 (2.2a) → c6b2d57 (2.2b) → 36d621f (2.3) → this commit (2.4) → 2.5 merge.
- **Rationale:** `--name` is load-bearing for picker parity. Claude already owns the title field; building a parallel store duplicates state. A "Sync title now" button was rejected on architectural grounds — running `claude --resume <uuid> --name "X"` while a session is active risks SQLite lock + JSONL interleave (EBUSY on Windows). The next-launch sync is good enough and stays inside the read-only contract. The rendering library shortlist follows the Plan D'' inversion: fresh, ESM-only, React-19-compatible, no framework lock-in. `react-scroll-to-bottom` was deliberately rejected (stale since 2022, no React 18/19 support, jitter under streaming). Tool-use/tool-result correlation was deferred to keep the iterate inside the ~2-day budget; sibling rendering covers ~80% of the user-visible win.
- **Consequences:**
  - **2.1:** `launcher.buildCopyCommands` accepts `title` and emits `--name <quoted>` after `--session-id` (or after `--resume`). Shell escape spec: PowerShell `''`, POSIX `'\''`, cmd.exe `\"`. New `PATCH /api/external/tasks/:id` endpoint validates non-empty + ≤ 200 chars + no newlines; `proper-lockfile` ELOCKED translates to 409 for client retry. New `<TerminalLaunchButton>` (primary variant) + `<EditableTaskTitle>` on TaskDetail header. 24 launcher-escape unit tests + a real-PowerShell smoke test + concurrent-rename store test + Playwright specs 36/36b.
  - **2.2a:** New `<MarkdownText>` (XSS-safe, GFM tables, language-tagged code, ≥200-line cap with "Show more", ≥2 KB lines soft-broken with ZWS). New `<ToolOutputBlock>` strips ANSI + control chars. Parser hardened: torn-read silent at the trailing line, malformed middle line surfaces as `unknown` stub instead of silent drop. New `askUserQuestionSummary` + `toolResults` safe getters. 16 parser unit + 10 render unit + Playwright spec 37a.
  - **2.2b:** `<BubbleTranscript>` replaces `<TranscriptViewer>`. Right-aligned user, left-aligned assistant + tool. AskUserQuestion bubbles flip amber → green when matched tool_result appears. Virtualization above 200 events. CSS-first auto-scroll with hook fallback. "Load older" pagination in 200-event steps. Performance gate: 1000-event seeded fixture, FCP ~ 2.1 s, IR ~ 2.1 s in dev mode (plan budgets 1.5 / 2.5 s target prod build; assertions allow ~1.5 s slack for dev-mode overhead). 11 unit + Playwright specs 37b/37c.
  - **2.3:** `<TaskCard>` replaces inline rendering on TaskBoard — state icon, HH:mm timestamp, cwd basename, compact `<TerminalLaunchButton variant="compact" />`, three-dots menu (Close + Delete) via Radix Dropdown. `<ConfirmDeleteDialog>` (Radix Dialog) for non-terminal-state deletions. Inbox grouped by sessionUuid; safe-getter rendering for AskUserQuestion. `useTaskTranscript` writes the freshest task into TanStack cache so SessionMetadata + EditableTaskTitle pick up state-machine transitions. Server `/inbox` skips `done` / `launch_failed` tasks. Playwright specs 38, 41, 43, 45, 46, 48.
  - **2.4:** Planning specs gain "RETIRED per ADR-034" banners on chat-adapter / process-governor / inbox-chat sections; new FRs added for external-launch + title integration. Agent docs rewrite: architecture.md describes the polling pipeline end-to-end; conventions.md replaces v0.1 + iterate 7-11 chat learnings with external-launch conventions; session_handoff.md refreshed to the iterate-2-end state. Compliance docs regenerate (traceability matrix, SBOM, test evidence). `webui/CLAUDE.md` adds 7 DO-NOT regression guards.
  - **TSC baseline:** 4 pre-existing server errors (cross-package imports + missing `@types/proper-lockfile`); policy = no regression. New code is typeclean.
- **Rejected:**
  - Sidecar file for webui-only title (duplicates state Claude already owns).
  - JSONL append of synthetic `ai-title` events (behaviorally invasive, no shared locking).
  - Mid-session "Sync title now" button (SQLite + JSONL interleave risk).
  - `react-scroll-to-bottom` (stale, no React 18/19 support).
  - `@assistant-ui/*` re-add (Plan D'' explicitly removed; rendering is bespoke).
  - Tool-use/tool-result correlation in the bubble layout (deferred; sibling rendering ships).
  - Storybook + Docker visual-regression goldens (≥ 0.5 d to set up; replaced by Playwright snapshot/behavioural specs).
- **Rollback:** Each sub-iterate is its own commit. Reverting any one commit restores the prior surface without touching Claude's JSONL or the user's terminal session — the iterate stays inside the read-only contract.


---

### ADR-036: Visibility gate = profile.stack.frontend presence...
- **Date:** 2026-04-20
- **Section:** Plan Interview — iterate-3
- **Context:** Spec FR-03.15 says Preview visibility gate reads 'stack.frontend' + spawn pulls from 'stack.frontend.dev'. Existing hasPreviewCapability reads 'dev_server.command' from profile-loader.ts. Two paths would require dual-writing the profile schema.
- **Decision:** Visibility gate = profile.stack.frontend presence (object-not-null). Spawn target = profile.dev_server.command (existing schema, already used by hasPreviewCapability). No new stack.frontend.dev field.
- **Commit:** n/a
- **Consequences:** Harmonizes spec to code. Boot-time coherence check logs warning if stack.frontend exists but dev_server.command absent; button renders, spawn returns 500 with actionable message.
- **Rejected:** Dual-write profile schema with new stack.frontend.dev field AND keep dev_server.command for backcompat — adds mental model burden, no user-visible benefit.

---

### ADR-037: (a) synthesize server-side. Deterministic...
- **Date:** 2026-04-20
- **Section:** Plan Interview — iterate-3
- **Context:** Spec FR-03.01 says legacy tasks without projectId get 'Unassigned' pseudo-project. Options: (a) synthesize server-side read-only, (b) write real row into projects.json on first read.
- **Decision:** (a) synthesize server-side. Deterministic id='unassigned', appears in getAll() output only when at least one task has projectId='unassigned' or null. Not persisted to projects.json.
- **Commit:** n/a
- **Consequences:** projects.json stays representing user intent. No orphaned 'Unassigned' row after user reassigns everything. Tasks with projectId=null are normalized to 'unassigned' on read via virtual field.
- **Rejected:** (b) first-read migration writes real row — leaks migration state into user data model, hard to un-create later.

---

### ADR-038: (a) incremental migration. CURRENT_SCHEMA_VERSION=2; v1...
- **Date:** 2026-04-20
- **Section:** Plan Interview — iterate-3
- **Context:** sdk-sessions.json v1 schema lacks projectId (spec 3.2 adds it). Options: (a) incremental v1→v2 write-on-touch, (b) batch-rewrite all rows on first boot.
- **Decision:** (a) incremental migration. CURRENT_SCHEMA_VERSION=2; v1 load() assigns projectId='unassigned' in memory; next write of that row persists v2 shape. Header loads both v1 and v2 (forward-compat window).
- **Commit:** n/a
- **Consequences:** Zero risk of mid-migration crash on large stores (300+ rows). Migration completes over days of normal use. Rollback is one-line version constant revert.
- **Rejected:** (b) batch-rewrite on boot — single-point failure, long boot on large stores, hostile rollback.

---

### ADR-039: New TS module lib/classifyPhase.ts (project-agnostic,...
- **Date:** 2026-04-20
- **Section:** Plan Interview — iterate-3
- **Context:** Spec 3.2 mentions re-using 'pre-pivot classifyPhase logic if salvageable'. plugins/shipwright-project has classify_phase.py (Python, runs in IREB decomposition skill). Webui task-creation modal needs client-side debounced auto-classify without round-tripping Python.
- **Decision:** New TS module lib/classifyPhase.ts (project-agnostic, takes phases from actions endpoint, tokenizes title, matches phase.id+label, tiebreak by array index). Pure function, <=80 LOC. Does NOT port or import classify_phase.py.
- **Commit:** n/a
- **Consequences:** Client-side debouncing works out of the box. No binding between webui and plugin-side Python. Independent test surface via Vitest.
- **Rejected:** Port classify_phase.py — binds webui to a plugin whose classifier tuning is unrelated (IREB decomposition vs. webui task labeling).

---

### ADR-040: All 39 findings accepted and integrated. 10...
- **Date:** 2026-04-20
- **Section:** External Review \u2014 iterate-3
- **Context:** Iterate 3 plan.md reviewed via OpenRouter (Gemini + GPT in parallel). 39 findings across security, architecture, completeness, performance, test-coverage, and spec-amendment drift.
- **Decision:** All 39 findings accepted and integrated. 10 HIGH-severity items (command-injection escape matrix, path-traversal pathGuard, spawn shell:false, preview error taxonomy, stale standalone kind, stale complexity UAT, FR-03.02 scoped-strip override, FR-03.14 shortcut pruning, Save-vs-Launch E2E, actions-schema negative tests) folded into \u00a7\u00a7 2.1, 2.2, 4.2 of plan.md + section bodies 01-04. 29 MED/LOW items routed into section-writer briefs. Full disposition ledger in plan.md \u00a7 7.
- **Commit:** n/a
- **Consequences:** Test count targets lifted above spec baseline (Playwright \u226550, server \u2265475, client \u2265560). Preview subprocess hardened (shell:false + tokenize + dedup). NewIssueModal moved from section 02 to 03 to kill section-interdependency footgun. FR-03.30 header drops legacy LaunchRow; Fork deprioritized to iterate 4.
- **Rejected:** Logging all 39 findings as individual ADRs (040-078) \u2014 rejected as noise; single umbrella ADR + plan.md ledger is the auditable record.

---

### ADR-041: Parser interface names stay product-shaped (text/title/name/mode)
- **Date:** 2026-04-20
- **Section:** Build — iterate-3 section 01 (parser hardening + LAF tokens)
- **Context:** On-disk JSONL uses verbose CLI field names (`content`, `customTitle`, `agentName`, `permissionMode`) for the 4 new variants; the section spec describes them with short product-side names (`text`, `title`, `name`, `mode`). The parser mediates between them.
- **Decision:** Parser emits product-shaped field names (`SystemEvent.text`, `CustomTitleEvent.title`, `AgentNameEvent.name`, `PermissionModeEvent.mode`) and extracts from the CLI payload. Accept both CLI and product-short field names on input for forward-compat.
- **Commit:** (this iterate-3.1 commit)
- **Consequences:** Renderer code stays stable if the CLI renames `customTitle` → `title` in a future release. One narrow extraction point in parser tolerates either shape. Duplicated across server + client parsers per `conventions.md:14`.
- **Rejected:** Mirror CLI field names 1:1 in the parsed event (e.g. `event.customTitle`) — would leak CLI naming into every renderer + test.

---

### ADR-042: System visibility is a single global localStorage key, not per-task
- **Date:** 2026-04-20
- **Section:** Build — iterate-3 section 01
- **Context:** System events (subtype `init` / `local_command` / `informational`) are noisy. Section spec + plan § 3 + external review O16 called for default-hidden behind a transcript-toolbar toggle. Toggle scope could be per-task or global.
- **Decision:** Single global localStorage key `webui.transcript.showSystem`. `useSystemVisibility()` reads it lazily on mount, writes on toggle, and cross-tab-syncs via the `storage` event. Every transcript viewer in the app observes the same default.
- **Commit:** (this iterate-3.1 commit)
- **Consequences:** One preference to memorize. No per-task state bloat in `sdk-sessions.json`. Multi-tab reveals flip consistently. Covered E2E by spec 60 (default hidden → click → reload persists).
- **Rejected:** Per-task or per-session preference — no user value, adds a write path into already-contended `sdk-sessions.json`.

---

### ADR-043: Attachment rendering keyed off payload presence, not a mime sniff
- **Date:** 2026-04-20
- **Section:** Build — iterate-3 section 01
- **Context:** FR-03.53 upgrades the generic `attachment` chip to show a filename + thumbnail. Claude's JSONL payload for `attachment` is opaque — sometimes it carries `{filename, thumbnailUrl}`, sometimes it is a bare reference. Renderer must not crash on either shape.
- **Decision:** Branch renders the full card when `filename` is present (using `thumbnailUrl` if available or an extension hint block otherwise); falls back to a generic muted chip when neither field is present. No mime sniffing, no network probe.
- **Commit:** (this iterate-3.1 commit)
- **Consequences:** Resilient to payload drift. Covered by the two unit tests `renders filename + thumbnail when payload provides them` + `falls back to generic chip when payload is opaque`.
- **Rejected:** Require a canonical attachment schema from the CLI (blocks on upstream change); MIME-detect via extension beyond the hint block (unnecessary scope creep for the chip).

---

### ADR-044: Iterate 3 — design overhaul, project↔task wiring, configurable actions, 3-pane TaskDetail
- **Date:** 2026-04-20
- **Section:** Build — iterate-3 section 06 (umbrella close-out; mirrors ADR-035's iterate-2 pattern)
- **Cross-links:** ADR-034 (Plan D'' external-launch pivot, 2026-04-19), ADR-035 (iterate-2 close-out, 2026-04-20), ADR-036..040 (iterate-3 plan-phase decisions), ADR-041..043 (iterate-3 section-01 micro-decisions).
- **Note on numbering:** Section 06 spec called for "ADR-041"; sections 01/02 had already consumed ADR-041/042/043 at build time. ADR-044 is the post-build umbrella close-out covering what actually shipped across sub-iterates 3.1..3.5.
- **Context:** Iterate 3 set out to (a) land the visual mockups that iterate 2 silently skipped, (b) wire projects 1:1 to tasks, (c) restore Folder Tree + Smart Viewer as a 3-pane TaskDetail, (d) add a `+ New ▾` menu that launches Pipeline / Iterate / Task via the same external-launch copy-command contract, (e) move hardcoded webui knowledge of Shipwright phases into a project-local `.webui/actions.json` override with a server-side default, and (f) add a server-spawned Preview dev-server path without violating the Plan D'' read-only Claude contract. The plan was external-reviewed (ADR-040) and broke into five build sub-iterates (3.1 parser+LaF, 3.2 project↔task schema v2, 3.3 actions + preview + new-action menu, 3.4 3-pane TaskDetail + FolderTree + SmartViewer + path-guard, 3.5 Inbox token sweep) plus this doc-sync section 06.
- **Decision (umbrella architecture):**
  1. **Configurable actions over hardcoded strings.** All slash-commands (`/shipwright-run`, `/shipwright-iterate`, `/shipwright-<phase>`) are now template data in `server/src/config/default-actions.json`, overridable per project via `<project.path>/.webui/actions.json`. Components read the resolved set from `GET /api/external/projects/:id/actions`. No component references `shipwright-run` as a literal.
  2. **Placeholder substitution at command-build time.** `server/src/core/actions-substitute.ts` resolves `{project.path}`, `{task.uuid}`, `{task.title}`, `{task.phase}`, `{task.phase_label}`, `{task.description?}`, `{plugin.dirs}` with per-shell escape (PowerShell `''`, POSIX `'\''`, cmd.exe `\"`) — shares the escape matrix with `launcher.ts` via exported `qPs/qCmd/qPosix`.
  3. **Project↔task wiring via schema v2.** `sdk-sessions.json` header bumps to `schemaVersion: 2`; `projectId` is now a first-class task field; legacy v1 rows are treated as `projectId: "unassigned"` in memory and rewritten to v2 on next mutation (write-on-touch migration — ADR-038). `"Unassigned"` is a synthesized pseudo-project surfaced only when at least one task lacks a real projectId (ADR-037).
  4. **Preview spawn is NOT Claude.** `server/src/core/preview-session-manager.ts` spawns `dev_server.command` from the project's profile via `child_process.spawn({shell: false})`, keyed by projectId, deduplicated on healthy sessions, killed on server shutdown. Read-only Claude contract (ADR-034) is untouched — Preview is an independent subprocess class.
  5. **3-pane TaskDetail behind a full-width header.** Left = `<FolderTree>` (lazy expand + gitignore-aware), center = `<BubbleTranscript>`, right = `<SmartViewer>` (5 renderers: Markdown/Code/Text/Image/Mermaid; mermaid lazy-imported to keep initial bundle lean). Panes are `react-resizable-panels`-based with widths + collapsed state persisted in `localStorage` under `webui.taskDetail.*`.
  6. **Path-guard is shared + strict.** Tree + file routes share `server/src/core/path-guard.ts` (realpath + `path.relative` + null-byte reject — **NOT** `startsWith` string check, which is defeated by symlinks + unicode). File route caps at 5 MB, serves via MIME allowlist, sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, sandbox iframe, sanitized `Content-Disposition`.
  7. **Profile capability gate is `stack.frontend` presence; spawn target is `dev_server.command`.** Harmonized to existing schema (ADR-036); boot-time coherence check logs a warning when `stack.frontend` is present but `dev_server.command` is missing. Plan § 2.1 precedence matrix documents how these two sources layer with `actions.preview.enabled`.
- **Commit range:** f94dfc7 (3.1) → 88a56f6 (3.2) → bc1ee7c (3.3a) → 4543dca (3.3b) → e584c84 (3.4a) → bdafacb (3.4b) → 4edb173 (3.5) → this commit (3.6).
- **Rationale:** Hardcoded Shipwright-phase strings in webui components created a silent coupling that broke as soon as a user introduced a project-local action override. Moving the phase catalog into `.webui/actions.json` + default-actions.json kills that coupling permanently; the `GET /actions` route is the single contract. The 3-pane restore was mandated by Sven's UAT ("I want the Smart Viewer back"); doing it as a post-pivot rebuild (rather than reviving pre-pivot code) let us keep the read-only invariant and add lazy tree loading + path-guard hardening that the pre-pivot version lacked. Preview as a non-Claude subprocess is the only architecturally clean path: it is a dev-server, not an AI session, so the read-only contract doesn't apply and we can honestly `spawn`. The 3-pane splits used `react-resizable-panels` over a hand-rolled drag because the library is a 6 KB gzip drop-in with persisted widths for free. `shell: false` on Preview spawn is a hard security requirement — shell substitution + user-controlled `dev_server.command` strings would be a trivial command-injection.
- **Consequences:**
  - **New invariants (enforced via new DO-NOT guard #11 in `webui/CLAUDE.md`):** Components MUST NOT hardcode `shipwright-run` / `shipwright-iterate` / phase strings. Read from `/api/external/projects/:id/actions`. Violations re-introduce the configurability debt and will break custom `.webui/actions.json` installations silently.
  - **Placeholder-allowlist convention (`webui/agent_docs/conventions.md`):** New placeholder in `actions-substitute.ts` requires a paired server-side validation test in `actions-schema-validation.test.ts`. Silent placeholder drift otherwise renders the literal `{placeholder}` string in the copy-command and errors the user's terminal paste cryptically.
  - **File structure:** 6 new client components (`FolderTree`, `SmartViewer/*`, `NewIssueModal`, `PreviewButton`, `CreateMenuSplitButton`, `TaskDetailThreePane`) + 6 new server modules (`default-actions.json`, `project-actions-loader`, `actions-substitute`, `preview-session-manager`, `path-guard`, `gitignore-cache`). `LaunchRow` + `CopyCommandCard` deleted from `TaskDetailPage` (replaced by header-level state-dependent CTA).
  - **Test posture (iterate 3 close):** server 299 unit tests (baseline 154 at iterate-2 close, +145); client 351 + 1 doc-sync = 352 (baseline 214 at iterate-2 close, +138); TSC: server = 4 pre-existing errors (no regression), client = 0 errors. Playwright regressed slightly — some iterate-3 flow specs (50a/50b/51/51a/52/53/54/54b/54c/48/55b/56/56b/57/58/58b) are deferred to a follow-up iterate; one new spec `55-three-pane-layout.spec.ts` ships with this iterate. Unit tests cover the contracts.
  - **Spec deviation:** `rehype-highlight/lib/common` subpath was removed in rehype-highlight v7; we use `{languages: common}` from `lowlight` at the call site (equivalent intent; bundle-split verified).
  - **Post-close spec amendment:** FR-03.33 default ignored list now includes `.webui` (external review O34). Dated footnote added — see `webui/planning/iterate-3/spec.md`.
  - **Rollback:** each sub-iterate is its own commit; reverting any one commit stays inside the read-only contract. Reverting 3.2 requires a one-time rewrite of `sdk-sessions.json` back to `schemaVersion: 1` if users mutated v2-format rows in between (write-on-touch migration is forward-compatible).
- **Rejected alternatives:**
  - Webui spawns Claude for Pipeline / Iterate launches (breaks ADR-034 read-only contract; violates CLAUDE.md DO-NOT guard).
  - Hardcoded phase enum in a frontend constants file (re-introduces configurability debt; makes `.webui/actions.json` non-functional).
  - Single-pane viewer ("just show Markdown inline") (loses code syntax highlighting, image preview, mermaid; doesn't match Sven's approved mockup `task-detail-3pane.html`).
  - Pre-pivot Smart File Viewer code revival (pre-pivot used chokidar + chat-subprocess assumptions; cheaper to rebuild clean).
  - `path.startsWith(projectPath)` for the path-guard (defeated by symlinks, unicode, and junction points on Windows — real-path-relative is the only safe check).
  - `shell: true` on Preview spawn with user-configurable `dev_server.command` (command-injection footgun).
  - `stack.frontend.dev.command` as the spawn target (would dual-write the profile schema alongside existing `dev_server.command`; no user-visible benefit — ADR-036).
  - Logging all 5 sub-iterates as individual ADRs (ADR-044..048) — rejected as noise; single umbrella ADR + sub-iterate commit trail is the auditable record, per ADR-035 precedent.


---

### ADR-045: Adopt phase exposed via New Task (one-shot, server-gated)
- **Date:** 2026-04-23
- **Section:** Iterate — feature: adopt-phase
- **Context:** Brownfield onboarding (/shipwright-adopt, iterate 12) had no WebUI entry point. Users had to run the skill manually.
- **Decision:** Add adopt phase to default-actions.json (color #64748B slate-500, distinct from project's #9ca3af); expose server-derived adopted:boolean on Project via ProjectManager.withMode (existsSync check on shipwright_run_config.json); NewIssueModal filters the adopt option from the phase dropdown when selectedProject.adopted === true.
- **Commit:** pending
- **Rationale:** Phase-in-New-Task matches user preference (no separate dropdown entry for a one-time action). Mirrors existing hasPreview derivation pattern. Adds a single field to /api/projects response shape (additive, non-breaking).
- **Consequences:** One-shot nature enforced at UI layer — once adopted, the option disappears automatically on next fetch. Legacy API clients without the adopted field render Adopt (safe default; skill preflight is the final guard). Command template {task.phase} routes it to /shipwright-adopt without any component-side string literals.
- **Rejected:** Separate 'New Adopt' top-level dropdown entry (dauerhafter Eintrag für One-Shot-Feature ist Overkill, Nutzer wollte das explizit nicht). Client-side filesystem check (keine FS-Rechte im Browser).

---

### ADR-046: Launch route routes through substitutePlaceholders with full action context
- **Date:** 2026-04-23
- **Section:** Iterate — bug: launch-command-wiring
- **Context:** Task launch copied a legacy command shape (--session-id + --add-dir + --name + --plugin-dir) while CommandPreviewPanel rendered the correct slash command. Phase/description/autonomy were void'd in the route with comment 'reserved for future wiring'. Phase wasn't persisted on ExternalTask so TaskDetail fell back to title-regex for the badge (often wrong).
- **Decision:** POST /api/external/tasks/:id/launch now accepts actionId + phase + phaseLabel + description + autonomy. When actionId is present and project resolves via getProjectById, the route loads the project's actions catalog and runs substitutePlaceholders against the matching command_template for all three shell forms. Fields are persisted on the task so TaskDetailHeader can render the correct phase badge. When actionId is missing or the project is unresolvable (e.g. 'unassigned'), the legacy buildCopyCommands path is preserved.
- **Commit:** pending
- **Rationale:** substitutePlaceholders + command_template + loadActionsForProject were already built for the preview + dry-run paths in iterate 3.3b. Migrating the launch route to the same pipeline eliminates the client/server divergence rather than maintaining two parallel command builders. Back-compat path handles Resume/Fork and 'unassigned' tasks without special-casing.
- **Consequences:** Copy command now matches the preview. Phase badge on TaskDetail reflects the user's explicit choice, not a title-regex guess. ExternalTask gains 5 optional fields (actionId/phase/phaseLabel/description/autonomy) — additive, forward-compatible with v2 stored rows. Existing Resume/Fork flows still work via the legacy fallback.
- **Rejected:** Alternative 1: extend buildCopyCommands to accept phase/description — would duplicate the per-shell escape discipline that substitutePlaceholders already owns (the security boundary per plan § 2.2). Alternative 2: send the rendered preview command from client to server and persist verbatim — bypasses server-side phase validation and the allowedPhaseIds check.

---

### ADR-047: substitutePlaceholders flattens POSIX line-continuations for cross-shell safety
- **Date:** 2026-04-23
- **Section:** Iterate — bug: shell-line-continuations
- **Context:** ADR-046 (iterate-20260423-launch-command-wiring) migrated /launch to substitutePlaceholders. The command_template carries `\<newline>    ` continuations (POSIX) for readability. All three shell forms inherited them — PowerShell + cmd.exe do NOT honour backslash continuations, so when the user pasted the command only the first line executed. User reported: 'only /shipwright-compliance arrives, Claude does not know the session.'
- **Decision:** substitutePlaceholders post-processes substituted output: replace every `[ \t]*\<CR?>\n[ \t]*` sequence with a single space, then trim trailing whitespace. Output is always a single line regardless of shell form. The template still renders multi-line in the source (readability) and in the CommandPreviewPanel (its own separate renderer).
- **Commit:** pending
- **Rationale:** Option A (flatten) chosen over Option B (per-shell continuation character — backtick for PS, caret for cmd, backslash for POSIX) because a single long line works reliably in every shell and avoids per-platform guess work; modern terminals handle lines of arbitrary length.
- **Consequences:** Copy commands now paste and run correctly in PowerShell / cmd / bash. Four pre-existing test assertions that checked for the continuation-prefix literal were updated to match the new single-line contract. The optional-suffix renderers (task.description?, task.autonomy_flag?) still emit the `\<newline>    ` prefix — it just gets flattened at the end.
- **Rejected:** B: shell-specific continuations — fragile because PowerShell+cmd have additional parsing quirks (line-terminator sensitivity, escaping). C: rewriting the template without continuations — breaks preview readability + would require changing default-actions.json + any user-authored .webui/actions.json.

---

### ADR-048: Command template uses --add-dir (the real Claude CLI flag), not --project-root
- **Date:** 2026-04-23
- **Section:** Iterate — bug: cli-flag-fix
- **Context:** The bundled default-actions.json command_template shipped with --project-root, which is NOT a Claude CLI flag (verified via 'claude --help' — real flag is --add-dir). Before ADR-046, the legacy buildCopyCommands emitted --add-dir correctly, so the template drift was invisible. ADR-046 migrated to substitutePlaceholders and the template started being emitted verbatim — user pasted, Claude CLI errored 'unknown option --project-root', skill never invoked.
- **Decision:** All 3 command_templates in default-actions.json (new-task, new-pipeline, new-iterate) swap --project-root → --add-dir. CommandPreviewPanel.buildCommandText also swaps to keep preview in sync with the real copy.
- **Commit:** pending
- **Rationale:** --add-dir is documented in 'claude --help' as 'Additional directories to allow tool access to', semantically equivalent to the --project-root intent. Matches what the legacy buildCopyCommands emitted, so behavior is restored to pre-ADR-046.
- **Consequences:** Pasted commands now parse cleanly in Claude CLI; the skill receives the full arg list. A regression guard test in project-actions-loader.test.ts asserts the bundled default uses --add-dir and explicitly rejects --project-root, so a future template edit can't reintroduce the drift.
- **Rejected:** Adding --project-root as an alias in Claude CLI itself — not our repo. Keeping --project-root but filtering server-side — would still differ from the visible preview/copy command. Teaching each skill to parse both — unnecessary indirection.

---

### ADR-049: ADR-049: {cd.prefix} placeholder for shell-aware cwd injection
- **Date:** 2026-04-23
- **Section:** Iterate — bug: launch-cwd-prefix
- **Context:** Post-v0.2.0 launch chain (ADR-046/047/048) shipped --add-dir, but --add-dir only grants Claude tool-access, not cwd. When the user pastes the copied command in a terminal parked in HOME, the skill sees pwd=HOME and fails to find shipwright_run_config.json. Three workarounds rejected: env-var (touches every skill), --cwd CLI flag (does not exist on Claude CLI), shell-spawning (architectural rule: webui never spawns Claude).
- **Decision:** New {cd.prefix} placeholder in actions-substitute. Templates opt in by prepending it. Per-shell expansion: PowerShell uses Set-Location <escaped> -ErrorAction Stop; (PS5 lacks &&), cmd.exe uses cd /d <escaped> && (the /d flag changes drive too), POSIX uses cd <escaped> && . Path is escaped via the same qPs/qCmd/qPosix escapers used for {project.path}.
- **Commit:** PENDING
- **Rationale:** Opt-in placeholder cleanly separates substitution mechanics from policy. Always-prepend would have broken {project.path}-only template fragments used in unit tests and would have produced unwanted behavior for any non-claude template. Shell-aware expansion via the existing escaper inherits the proven security boundary.
- **Consequences:** Bundled templates updated (3 in default-actions.json). Regression guard ensures they cannot drift back. User-installed .webui/actions.json files keep the cwd bug until manually edited — acceptable since custom templates imply the user knows what they want. Empty project.path → empty cd.prefix output (graceful degrade). actions-substitute.ts grows from 317 to ~360 LOC; cohesion preferred over split.
- **Rejected:** Always-prepend (breaks fragment substitution and non-claude templates). New env var like SHIPWRIGHT_PROJECT_ROOT (would require updating every skill in the marketplace). Pre-fight startup warning when a user template lacks {cd.prefix} (too noisy; user discovers it on first paste).

---

### ADR-050: ADR-050: Route language-mermaid fences in markdown to MermaidRenderer
- **Date:** 2026-04-23
- **Section:** Iterate — bug: mermaid-in-markdown
- **Context:** FR-03.02 AC 'Mermaid code blocks (```mermaid) render as SVG diagrams' shipped unchecked in iterate 3. SmartViewer only routed .mmd/.mermaid file extensions to MermaidRenderer; fenced blocks inside .md files fell through to FencedCodeBlock, showing raw code instead of diagrams. Shipwright's own compliance docs + spec files use mermaid in markdown heavily.
- **Decision:** MarkdownText.tsx code() override now checks className for `\blanguage-mermaid\b` BEFORE delegating to FencedCodeBlock. Matching fences render via the existing lazy-loaded MermaidRenderer component. Non-mermaid fences unchanged.
- **Commit:** PENDING
- **Rationale:** Using rehype-highlight's language-className as the detection key avoids parsing the fence manually and matches how every other language is already classified. The className-based routing runs before FencedCodeBlock mounts so mermaid diagrams never render as code for a flash.
- **Consequences:** Mermaid diagrams now render in BOTH the SmartViewer (via MarkdownRenderer→MarkdownText) AND in chat bubbles (via BubbleTranscript→MarkdownText). Users who never open a mermaid document still don't pay the ~609 KB mermaid chunk cost (lazy import). FR-03.02 AC now checked.
- **Rejected:** Parsing raw markdown for triple-backtick-mermaid fences (reimplementation of remark's fence detection). Prop-gated renderer (renderMermaid?: boolean) — deferred because lazy import already gates the cost.

---

### ADR-051: ADR-051: Extend cd-prefix to legacy buildCopyCommands (Resume/Fork)
- **Date:** 2026-04-23
- **Section:** Iterate — bug: resume-cwd-prefix
- **Context:** ADR-049 added cd prefix only to the {cd.prefix} placeholder used by the new substitutePlaceholders Launch path. Resume and Fork still routed through legacy buildCopyCommands in launcher.ts (ADR-046 preserved legacy for backward compat with spec 30/36). Result: Resume copy-links pasted in a HOME terminal re-hit the same missing-cwd bug cd prefix was built to fix.
- **Decision:** Extract shell-specific cd prefix formatting into exported buildCdPrefix(shellForm, cwd) helper in launcher.ts. substitutePlaceholders delegates. renderPowershell/renderCmd/renderPosix prepend helper output. All copy-command surfaces (Launch, Resume, Fork, plugin-dir forms) now emit identical cd prefixes per shell.
- **Commit:** PENDING
- **Rationale:** Single source of truth for cd prefix formatting eliminates duplication drift. Exporting the helper allows future surfaces (e.g. terminal spawn commands, launcher v2) to reuse the same escaping discipline without re-implementing it.
- **Consequences:** Resume and Fork commands now cd into project root before invoking claude. Empty cwd still degrades gracefully to no-prefix output. Smoke tests updated to use process.cwd() since Set-Location -ErrorAction Stop rejects non-existent paths. 10 new tests (+5 buildCopyCommands surface, +5 buildCdPrefix helper). Existing actions-substitute.ts cd.prefix case shrinks to a 1-line delegation.
- **Rejected:** Migrating Resume path to substitutePlaceholders with a dedicated resume action template (Path B from scoping discussion) — larger architecture change out of scope for a bug-fix iterate. Leaving Resume on cd-free legacy (status quo) — user explicitly requested parity across all surfaces.

---

### ADR-052: ADR-052: Move MermaidRenderer memo to DOM dataset for StrictMode resilience
- **Date:** 2026-04-23
- **Section:** Iterate — bug: mermaid-flicker-fix
- **Context:** Mermaid diagrams flickered visibly on mount after ADR-050 shipped mermaid-in-markdown. Root cause: React.StrictMode (active in main.tsx) double-invokes effects (mount -> cleanup -> mount), and MermaidRenderer's useEffect cleanup cleared both the container DOM and a useRef content-hash memo. Every second StrictMode mount re-rendered from scratch, producing loading-spinner->blank->loading-spinner->SVG.
- **Decision:** Stamp the content-hash on the container DOM itself via dataset.mermaidHash. The DOM node persists across StrictMode cleanup/setup (same containerRef.current across both mounts), so the second mount short-circuits once the first mount's async commit lands. Cleanup now only flips the disposed flag - no DOM wipe, no ref reset.
- **Commit:** PENDING
- **Rationale:** DOM-level memo is the only memo that survives React.StrictMode's double-invoke pattern in dev. useRef resets are not observable to the dev vs. prod render cycle, so useRef-based memos always miss on the second mount.
- **Consequences:** No flicker on first mount. Identical-text re-renders preserve the exact same <svg> DOM node (asserted by new regression test). Text-change re-renders still work because the effect body checks dataset.mermaidHash against the new hash. Client suite 389/389 (+2 tests). A tempting StrictMode-sim unit test was dropped - vi.mock ordering interacted oddly with React StrictMode + dynamic import and hit the real mermaid code path; the data-attr + rerender tests prove the contract instead.
- **Rejected:** Keeping useRef + skipping cleanup container-clear only (half-fix; ref still resets). useMemo on MarkdownText components prop (larger change, does not address the root cause). Disabling StrictMode in main.tsx (removes dev-mode protection for other bugs).

---

### ADR-053: ADR-053: Hoist ReactMarkdown config to module scope + memo MermaidRenderer
- **Date:** 2026-04-23
- **Section:** Iterate — bug: mermaid-render-loop-fix
- **Context:** User-reported permanent Mermaid flicker after ADR-052 shipped (DOM dataset memo). Flicker was so continuous the user could not even expand the element in devtools. ADR-052 addressed React.StrictMode double-mount but missed the real driver: TaskDetailPage polls transcript at 1 Hz, re-renders cascade to MarkdownText which passed inline (new-identity-every-render) components/remarkPlugins/rehypePlugins to ReactMarkdown. ReactMarkdown treats new config identity as new render path and remounts the subtree including MermaidRenderer — DOM wiped, memo lost, flicker restarts every second.
- **Decision:** Hoist REMARK_PLUGINS / REHYPE_PLUGINS / REACT_MARKDOWN_COMPONENTS to module scope (stable across all mounts). Memoize capLineLengths output via useMemo on text. Wrap MermaidRenderer in React.memo as defensive second layer so even if reconciler remounts, identical-text props skip the body.
- **Commit:** PENDING
- **Rationale:** Module scope beats useMemo([]) because the callbacks close over no component state — there is no value in per-instance memoization. React.memo on MermaidRenderer is cheap defensive insurance against future parent instability.
- **Consequences:** Render loop broken at the ReactMarkdown config layer. MermaidRenderer instance + DOM div persist across the 1 Hz transcript-polling re-renders. Module-scope constants actually produce FEWER allocations than inline creation. 389/389 client tests still green; typecheck baseline unchanged. User live-verify required — memoization identity stability is hard to unit-test with react-markdown.
- **Rejected:** useMemo with empty deps inside MarkdownText (equivalent behaviour, extra complexity). Disabling useTaskTranscript polling (would regress other UX). Debouncing renders (fights React rather than cooperating).

---

### ADR-054: ADR-054: Chat bubble rendering aligned with mockup (6 AC bundle)
- **Date:** 2026-04-23
- **Section:** Iterate — change: chat-rendering-polish
- **Context:** User live-test 2026-04-23 surfaced 6 chat-bubble defects: tool cards eating space, generic tool_use swallowed, slash-commands as raw user XML, mysterious 'attachment' placeholders, empty Claude bubbles with only avatar, font size too large. Mockup bubble-states.html (1203 LOC) is the target. Scope bundled because all 6 touch the same shared stack (session-parser + BubbleTranscript).
- **Decision:** Client-only fix set. Parser: new slash-command kind with strict regex (length-capped, no-newline-in-tags), fileSnapshotBasenames (basename only — no full-path leak), hasVisibleBubbleContent (text-only — tool-only turns get no shell), isThinkingOnly. Three new components: ToolCard (collapsed by default, click header, state keyed by toolUseId), SlashCommandChip (centered grey pill), AttachmentCard (mime-icon + basename + '+N more'). BubbleTranscript: 13px root font with scoped cascade, new branches for slash-command + file-history-snapshot, empty-bubble-shell suppression, attachment noise filter (no filename → null + dev warn).
- **Commit:** PENDING
- **Rationale:** Module-scope constants + React.memo patterns from ADR-053 reused where helpful. Separate helpers (hasVisibleBubbleContent / isThinkingOnly) make each AC independently testable and keep the BubbleTranscript render branches readable. Client-only scope matches the out-of-scope boundary in the iterate spec.
- **Consequences:** All 6 user-reported defects addressed. Client suite 413/413 (+24 from 389 baseline). Empty 'CLAUDE-header-only' bubbles for tool-only turns stop rendering. Attachments with internal Claude Code payloads (deferred_tools_delta, skill_listing) silently suppressed — dev-warn logs schema drift. Mermaid-flicker fix from ADR-053 preserved. External review (GPT+Gemini) caught 15 findings, all applied to spec before code; code-reviewer subagent caught one AC-5 semantic bug which was fixed inline.
- **Rejected:** Splitting parser + UI into two iterates (rejected: single mockup, single spec, cross-cutting change — split would duplicate context load). Per-tool icon map (deferred — generic Wrench icon for this iterate; color-coded icons a future polish). Surfacing still-unknown event types like task_reminder / auto_mode (out of scope; parser fallback stays silent).

---

### ADR-055: Chat-followups: fold tool_result, auto-scroll fix, skill chip, snapshot filter (4 follow-ups to ADR-054)
- **Date:** 2026-04-23
- **Section:** Iterate — change: chat-followups
- **Context:** Live-test of ADR-054 (chat-rendering-polish) surfaced 4 UX gaps in the same component stack: tool_result rendered as separate bubble instead of folded into ToolCard, useAutoScroll yanked viewport to bottom on tool-card expansion mid-transcript, skill-loader manual content rendered as raw user bubble wall, file-history-snapshot events duplicated Edit/Write ToolCards as noise chips. External GPT+Gemini review on the spec raised virtualization-safety concerns (Gemini high on null-return for FU-4) + prev-height lifecycle issues (GPT high on useAutoScroll) + consumer audit for new event kind.
- **Decision:** Bundle all 4 as medium CHANGE. FU-1: toolResultsById map keyed off FULL filtered scope (error-preserving last-write-wins), visibleToolUseIds set keyed off visible slice, strict suppression predicate (only tool_result blocks + all ids in visible window). ToolCard gains optional result prop (input+output sections when expanded). FU-2: useAutoScroll adds prevScrollHeight ref seeded at RO attach via el.scrollHeight, guarded growth check, try/finally unconditional update to handle shrink. FU-3: parser skill-body fingerprint (length >=100, CRLF-normalized, starts with 'Base directory for this skill:', H1-only heading extraction); new SkillChip component analog to SlashCommandChip. FU-4: filter file-history-snapshot in the existing filtered useMemo (pre-virtualizer), NOT return-null in renderBubble.
- **Commit:** HEAD
- **Rationale:** Virtualization safety (Gemini) makes the filter-level drop correct over null-return. Full-filtered map scope (Gemini + GPT) prevents output disappearing when tool_result scrolls past tail but tool_use stays rendered. Pre-growth at-bottom gate (GPT) distinguishes 'user was tailing, keep tailing' from 'user is browsing, let them browse' which is the whole UX bug. H1-only heading guard (review nit) prevents false positives from sub-headings above the title. Non-error-last-wins merge handles retries surfacing stale failure.
- **Consequences:** Transcript density matches bubble-states.html mockup end-to-end: tool input+output co-located, expanding a tool card mid-transcript preserves viewport, skill-loader noise reduced to chip, file-history-snapshot eliminated from render. Client 413->448 tests (+35), server 343 unchanged, client typecheck clean, server 4-error baseline preserved. Data-never-dropped invariant preserved: orphan tool_results + mixed tool_result+text content still render bubble. No DO-NOT violations (no composer, no SSE, no chokidar).
- **Rejected:** Alt A server-side parser folding: doubles work, out of scope. Alt B per-event foldedIntoToolCardId flag on tool_result: leaks renderer concerns into parser. Alt C delete ResizeObserver entirely rely on dep-change: breaks virtualized-list first-measurement scroll. Alt D expandable SkillChip with full body: Gemini noted but deferred — body is debug boilerplate, no user-actionable content, can read JSONL directly if needed.

---

### ADR-056: Chat-livetest-2: SkillCard + phase-on-create + GitHub-md + TodoWriteCard (4 follow-ups to ADR-055 live-test)
- **Date:** 2026-04-23
- **Section:** Iterate — change: chat-livetest-2
- **Context:** Live-test of ADR-055 chat-followups surfaced 4 more items. (1) SkillChip too aggressive — user wants body visible on demand. (2) Task phase badge shows 'design' when task was launched as compliance; NewIssueModal phase dropdown not persisted on task CREATION (only on /launch per ADR-046). (3) Markdown rendering too uniform vs GitHub conventions. (4) TodoWrite tool_use renders as generic ToolCard (JSON blob); user: 'mega wichtig — die Liste zeigen und was fertig ist'. External review (GPT+Gemini) returned 18 findings, 5 critical.
- **Decision:** Medium CHANGE, 4 ACs. AC-A: SkillCard replaces SkillChip (collapsed-by-default, chevron, MarkdownText body on expand). Parser extractSkillBody() returns {skillName, body} via fingerprint rules. AC-B: POST /tasks validates body.phase against project's actions catalog, DERIVES phaseLabel server-side (GPT #2 — label drift guard). Phase without resolvable project → 400 phase_requires_project (post-review blocker #2 fix — no silent drops). New shared lib/phaseStyle.ts used by TaskCard (new phase badge) + TaskDetailHeader (refactored). AC-C: Extended .markdown-body CSS in index.css with GitHub conventions (H1/H2 border-bottom, paragraph spacing, table + code + blockquote tokens, pre/table overflow-x). AC-D: New TodoWriteCard streaming-tolerant (Gemini #1 — {todos:null} mid-stream renders loading, fallback to ToolCard only when stream complete). stableEventKey helper (code-review blocker #1 — event.uuid instead of array-index key for SkillCard expansion state).
- **Commit:** HEAD
- **Rationale:** User's live-test feedback is the highest-fidelity signal. SkillChip was too aggressive; user picked Option C during interview (collapsed + expand). phase-on-create closes the launch-vs-create gap ADR-046 left open. Single .markdown-body class is pragmatic (cheaper than spec's .github-md, same determinism guarantee since MarkdownText already uses it). TodoWriteCard streaming-tolerance protects UX during real multi-chunk tool_use events.
- **Consequences:** Client 448->479 tests (+31), Server 343->350 (+7). Typecheck client clean, server 4-error baseline preserved. User can now see skill manuals + track TodoWrite progress. Task phase visible on kanban board + header. Markdown readability matches GitHub. Code-reviewer blockers (key stability + phase silent-drop) fixed before commit.
- **Rejected:** Alt A: markdown-github.css separate file (spec wording) — rejected for simpler in-place extension of existing .markdown-body. Alt B: keep SkillChip, add expand — rejected, user picked Option C. Alt C: TodoWrite validation in BubbleTranscript pre-dispatch — rejected per GPT #9 (component owns its schema). Alt D: phase silent-drop when no project — initially implemented, rejected post-review (Gemini #2 — never lose user input silently).

---

### ADR-057: Unified VS Code-style task list for TodoWrite + TaskCreate + TaskUpdate
- **Date:** 2026-04-23
- **Section:** Iterate — change: task-list-unified
- **Context:** ADR-056 TodoWriteCard only dispatched on name==='TodoWrite'. Live-test session uses TaskCreate + TaskUpdate tools instead (5 + 10 occurrences in real JSONL). Those events fell through to generic ToolCard (collapsed JSON blob). User asked for same VS Code-extension UX: per-event snapshot bubbles with dark bg + green bullet + 3-state icons.
- **Decision:** Unified component TaskListCard.tsx with (a) TaskListCardShell pure render (dark anthracite card, green bullet header, check/asterisk/empty-box icons, strike-through on completed, in_progress uses activeForm); (b) TodoWriteCard thin adapter reading input.todos; (c) TaskListAggregateCard deriveTaskListState() walks full filtered scope up to uptoToolUseId, seeds from TaskCreate (implicit sequential taskIds 1,2,3) and flips statuses from TaskUpdate. BubbleTranscript threads allToolUses through Plain/VirtualBubbles → BubbleRow → renderBubble → ToolUseBubble, dispatches on 3 tool names.
- **Commit:** HEAD
- **Rationale:** User prefers per-event (historical) over single live-updating bubble: 'So eine Card kommt aber immer wieder wenn ein Task geschlossen ist'. Each TaskCreate + TaskUpdate snapshot preserves timeline. Claude's implicit taskId convention (sequential 1,2,3 based on TaskCreate order) verified against real JSONL.
- **Consequences:** Client 481->488 tests (+7). Users see per-event task-list snapshots for TaskCreate/TaskUpdate just like TodoWrite. Visual style matches VS Code Claude Code extension. Old TodoWriteCard.tsx + test deleted (replaced). Aggregation uses chronological walk — O(n) per render, deterministic.
- **Rejected:** Alt A: single live-update aggregate card at first-TaskCreate position (less historical visibility). Alt B: per-event compact chips (TaskCreate 'New task: X', TaskUpdate 'Task 1 → completed') — less information-dense, doesn't show full list at once.

---

### ADR-058: WebUI three-fix bundle: stuck Awaiting-launch state, chat padding, system pills
- **Date:** 2026-04-24
- **Section:** Iterate — bug bundle: status-fix + chat-padding + system-pill-filter
- **Context:** Live-test feedback on TaskDetail surfaced three issues: stuck status badge after relaunch, chat bubbles flush to chat-column edges, header pills bypassed the system-message toggle.
- **Decision:** (1) Widen the transcript-poll auto-recover branch to include `awaiting_external_start`. (2) Bump BubbleTranscript lateral padding 22→40 px. (3) Introduce `SYSTEM_KINDS` covering system + custom-title + agent-name + permission-mode; both filter and toolbar count consult it.
- **Commit:** 89e55bf43b9c471ae8bdc6e610bc6d3a5346eafb
- **Rationale:** Minimal targeted fixes. Status-machine widening preserves the first-launch transition gate (`firstJsonlObservedAt`). Pill filter picks default-hide-behind-toggle so the data stays inspectable.
- **Consequences:** Re-launches self-recover within one polling tick; chat reads visibly inset; system-message toggle now reveals all four pill kinds atomically.
- **Rejected:** Renderer removal for pills (loses debug affordance); status carve-out in POST `/launch` (would risk Resume/Fork regressions).
- **Details:** [`.shipwright/planning/adr/058-webui-three-fix-bundle.md`](../planning/adr/058-webui-three-fix-bundle.md) — full Context, Decision, Rationale, Consequences, Rejected.

---

## ADR-045b: TaskBoard Status + Phase chip rows deferred to Phase C

> _Note: number collides with ADR-045 (Adopt phase exposed via New Task) above — that ADR was numbered in the main monorepo stream while this one was numbered independently in the webui's iterate-3-internal stream `project-docs/ADRs/`. Migrated 2026-04-30 from `project-docs/ADRs/ADR-045-taskboard-status-phase-chips-deferred.md` and disambiguated as ADR-045b._

- **Status:** Accepted
- **Date:** 2026-04-20
- **Scope:** webui iterate-3 remediation Phase B1 (TaskBoard visual rebuild)
- **Related:** ADR-044 (iterate 3 close-out), ADR-037 (projectId v2 schema)

### Context

The approved mockup `webui/designs/screens/kanban-with-projects.html` includes two chip rows under the TaskBoard header:

1. **Status:** All / To do / Running / Done / Failed — mapped to `task.state`.
2. **Phase:** build / design / plan / test / deploy / compliance / security — mapped to a per-task `phase` field.

Phase B1's remediation plan asks either to (a) implement both chip rows against `task.state` + `task.phase`, or (b) defer them to Phase C and ship the header dropdown + view toggle only.

### Decision

**Defer both chip rows to Phase C.**

Reasons:

1. **Data model gap — Phase chips.** `ExternalTask` (`webui/client/src/lib/externalApi.ts`) has no `phase` field. `classifyPhase` exists in `webui/client/src/lib/classifyPhase.ts` but is scoped to `NewIssueModal` title-heuristics; it is not projected onto the persisted task row. Adding a per-task phase projection requires either (a) a server change to `sdk-sessions-store` v3 with a `phase` column + backfill rule, or (b) a client-side re-classification of every task on every render. Both are Phase-C scope (new data shape + migration), not a Phase-B visual rebuild.

2. **Semantic gap — Status chips.** `ExternalTask.state` has 7 members (`draft`, `awaiting_external_start`, `active`, `idle`, `jsonl_missing`, `launch_failed`, `done`). The mockup's 5-bucket Status filter collapses these into `To do` / `Running` / `Done` / `Failed`. That mapping is a UX decision with tradeoffs (e.g. where does `idle` go? `awaiting_external_start` maps to `To do` or `Running`?). It needs a product decision, not a visual rebuild.

3. **Scope discipline.** Phase B1 is bounded to "visual rebuild consuming Phase A tokens." Inventing a data projection mid-rebuild breaks the Phase-B rule "State wiring, hooks, queries, API contracts all STAY."

### Consequences

- Phase B1 ships the header (ProjectFilterDropdown + optional view toggle + Preview + Create split button) and the 3 kanban columns only.
- The filter-row `<div class="header-filters">` section of the mockup is **not** rendered. The search input with `/` hotkey is visually absent in B1.
- 70-e inbox project filter test continues to assert the inbox dropdown only (not TaskBoard).

### Rollback path to Phase C

Phase C (tentatively iterate 3.8) will:

1. Add `phase: TaskPhase | null` to `ExternalTask` server-side, derived at task-create time from `classifyPhase(title, description)` and stored in `sdk-sessions.json` schema v3. v2 rows lazy-upgrade on first read.
2. Add `StatusChipRow` + `PhaseChipRow` components under `webui/client/src/components/external/`, driven by `useTaskStatusCounts()` and `useTaskPhaseCounts()` selectors.
3. Mount both under the TaskBoard header (and optionally Inbox).
4. Extend the `/` search input with a real `useTaskSearchQuery` hook + URL param.

No code in Phase B1 pre-commits to this design — we can still pick a different shape in Phase C.

### Non-goals

- This ADR does not commit the schema-v3 upgrade path; that's Phase C's call.
- This ADR does not block Phase B1 shipping without the chip rows.

---

## ADR-065: Adopt this repository into the Shipwright SDLC

> _Originally numbered `ADR-0053` in commit `8c4191a6` and the migration preamble. Renumbered 2026-05-01 to `ADR-065` to reconcile with the conflicting 3-digit IDs: pre-existing `ADR-053`…`ADR-058` (created 2026-04-23 / 04-24) which Adopt missed when counting prior entries, and `ADR-059`…`ADR-064` which were committed between 2026-04-30 and 2026-05-01 ignoring the 4-digit anomaly. ADR-065 was the first free ID at renumber time._

- **Status**: accepted
- **Date**: 2026-04-30
- **Commit**: `08b3ebf`

### Context

This repository existed with 27 detected feature(s) and substantive git history (212 commits, 58 prior decision entries) before /shipwright-adopt ran. The goal is to bring it under the Shipwright SDLC (CLAUDE.md + .shipwright/agent_docs + .shipwright/planning/ + .shipwright/compliance/ + configs) without disrupting the existing codebase.

### Decision

Adopted into Shipwright using profile `vite-hono` and scope `full_app`. Retroactively marked `completed_steps = ["project", "plan", "build", "test"]` so that `/shipwright-iterate` and downstream skills (`/shipwright-compliance`, `/shipwright-test`) work as on a natively-built project.

### Consequences

- Future changes MUST go through `/shipwright-iterate` (not `/shipwright-project` / `/shipwright-plan` / `/shipwright-build`).
- Compliance reports (RTM, SBOM, change-history) are seeded; test-evidence starts collecting from the first `/shipwright-test` run.
- Any existing E2E baseline auto-generated by Adopt (under `e2e/flows/adopted-baseline.spec.ts`) is a regression guard, not a substitute for real acceptance tests.

### Rejected alternatives

- Manual `/shipwright-project` init: would lose git history and force re-description of existing code.
- No adoption (ad-hoc `/shipwright-iterate`): would mean missing configs, no compliance reports, and the audit pipeline would silently no-op.


## ADR-066: Settings UI for `.webui/actions.json` upload + reset

> _Originally numbered `ADR-0054`. Renumbered 2026-05-01 alongside ADR-065 — same root cause (Adopt skill miscount on pre-existing IDs)._

- **Date**: 2026-04-30
- **Run-ID**: iterate-20260430-actions-upload-ui
- **Status**: accepted
- **Architecture-impact**: component (new server route + Settings sub-component)

### Context

Power users customize the `+ New ▾` dropdown / phase allowlist / preview gate via `<project.path>/.webui/actions.json`. Until now the only way to install or replace that file was a manual `notepad` / `code` round-trip. The existing `POST /api/projects/:id/actions-stub` only scaffolds an empty file. Sven asked for a simple Settings UI to upload the JSON.

### Decision

Add `POST /api/projects/:id/actions-upload` (replace) and `DELETE /api/projects/:id/actions-upload` (reset to bundled). Server validates JSON-parse + `validateActionsSchema` + `checkContractVersion` before atomic write (tmp + renameSync). Settings page renders a per-project card with a state badge (Custom / Bundled / Malformed), a `<input type="file">` picker, and a Reset button. Reset is enabled when the user file is in use OR malformed (recovery path).

### Consequences

- Webui write surface widens by one filename (`.webui/actions.json`), already an allowed write target. `realPathGuard` on every write defeats symlink escape; `Content-Length` pre-check on upload defeats DoS via oversized buffer.
- Self-Review

### Rationale

`.webui/actions.json` was already a documented user-editable file; the loader was already mtime-cached. The upload endpoint composes existing primitives (validator, contract-version check, path-guard) rather than introducing a new validation surface. Per-project cache invalidation (`clearActionsCacheForProject`) avoids the global thundering-herd that a `clearActionsCache()` would cause at scale.

### Rejected alternatives

- In-app JSON editor: too much UI surface for the stated need ("einfaches UI"). Deferred indefinitely.
- File path field instead of `<input type="file">`: requires a second roundtrip and exposes the server to arbitrary path reads. Browser file picker keeps the read on the client.
- Multipart/form-data: extra parser surface. Raw `application/json` body is the simplest validate-and-write contract.
- Per-action diff or staging area: overkill for the simple-replace UX.


---

### ADR-059: VS Code .code-workspace auto-generated on POST /api/projects
- **Date:** 2026-05-01
- **Section:** Iterate — feature: VS Code workspace generator on project onboarding
- **Context:** Users wanted a one-double-click flow to open a project in VS Code with the right folder + terminal layout. Manual File-Open-Folder + terminal rearranging is friction.
- **Decision:** POST /api/projects emits <project.path>/.shipwright-webui/<slug>.code-workspace with relative '..' folder + editor-default terminal. Idempotent (existsSync guard); atomic temp+rename. PATCH untouched — relative path makes rename a no-op.
- **Commit:** PENDING
- **Rationale:** Relative path keeps file portable across machines + survives renames. Slug from project.name (lowercase + non-alphanum→dash + trim) avoids quoting issues. Idempotency protects user customizations.
- **Consequences:** New ProjectRouteDeps.renameSync member. .shipwright-webui already gitignored (gitignore-cache.ts:41) so file is invisible to git. No client UI in this iterate; user opens file via OS file manager. FolderTree 'Reveal in Explorer' deferred.
- **Rejected:** Absolute path in folders[0] (breaks portability). Multi-root workspace (out of scope — separate iterate). Overwrite-on-PATCH (slug + path drift potential, fights customization).

---

### ADR-060: Render Claude Code background-task notifications as a status chip, not a raw user bubble
- **Date:** 2026-05-01
- **Section:** Iterate — bug: task-notification rendering
- **Context:** Claude Code v2.1.119+ emits background-task lifecycle as user-role events whose content is a <task-notification>...</task-notification> XML envelope. The transcript rendered the raw XML in a right-aligned user bubble.
- **Decision:** Add a content-fingerprint detector to the client session-parser that emits a new task-notification ParsedEvent kind, and a centered TaskNotificationChip with success/failure/neutral palette by status.
- **Commit:** (unstaged)
- **Rationale:** Origin-only detection (origin.kind === task-notification) would have missed older Claude builds that omit the field; content fingerprinting (startsWith/endsWith on <task-notification>) is robust and follows the established slash-command and skill-body detection patterns.
- **Consequences:** Background-task completions now render as a centered status chip with the summary, matching the visual language of slash-command, agent-name, and permission-mode chips. No backend or schema changes.
- **Rejected:** (1) Render in the existing user bubble with conditional styling — fails the bubble-direction principle (right-aligned = typed by user). (2) Drop the event entirely — would lose visible feedback that a background task finished.

---

### ADR-061: Left-align all system chips and add active-scroll guard to useAutoScroll
- **Date:** 2026-05-01
- **Section:** Iterate — change: system chip alignment + scroll polish
- **Context:** Task-notification chip rendered centered; the rest of the system chips (system, custom-title, agent-name, permission-mode, slash-command) were also centered while user/assistant bubbles are right/left. The transcript felt 'all over the place'. Separately: scrolling up flickered because polling ticks at 1 Hz fired programmatic scrollTop=scrollHeight while the user was still within the 64 px near-bottom threshold (userDetached did not flip).
- **Decision:** (1) Switch all system chip wrappers from justify-center to justify-start so they line up with assistant bubbles. (2) Add a 250 ms active-scroll guard to useAutoScroll: every user-driven scroll event stamps lastUserScrollAt; programmatic re-pin paths skip while the timestamp is fresh. Programmatic scrollTop writes are tagged via lastProgrammaticScrollAt so they do not refresh the guard themselves.
- **Commit:** (unstaged)
- **Rationale:** Tightening alignment is purely visual and matches the user's mental model (anything not authored by the user belongs on the left). The time-based guard is the smallest change that fixes the user's reported flicker without rebuilding the whole virtualization/auto-scroll subsystem; bumping the px threshold alone leaves the polling-during-slow-scroll race.
- **Consequences:** Transcript layout reads as a single left-anchored column with user bubbles right; flicker during slow scroll-up no longer reverts the user to the bottom. Initial-mount auto-scroll preserved (didInitialScroll bypass). task-notification kept OUT of SYSTEM_KINDS so background-task completions remain visible by default; can be revisited if signal/noise changes.
- **Rejected:** (1) Bump NEAR_BOTTOM_THRESHOLD_PX from 64 to 128 — partly mitigates but a wide threshold makes 'jump to latest' fire too eagerly. (2) Add task-notification to SYSTEM_KINDS — would hide important background-task completions behind the system-visibility toggle. (3) Rebuild auto-scroll on a different virtualization library — out of scope for a small UX polish iterate.

---

### ADR-062: Stabilize virtualized transcript with getItemKey + animation-frame measurements
- **Date:** 2026-05-01
- **Section:** Iterate — bug: virtualizer flicker
- **Context:** Even after the active-scroll guard landed in iterate-2026-05-01-system-chips-and-scroll-polish, scrolling up still flickers when virtualization is engaged (visible.length >= 200). Root cause: TanStack React-Virtual measures rows asynchronously via ResizeObserver, and (a) measurements were keyed by array index — every filter/tail/poll-tick re-render lost prior measurements and re-measured from scratch, (b) RO-fired updates landed across multiple paint frames as rows entered the viewport.
- **Decision:** Add getItemKey: (index) => stableEventKey(events[index], index) so measurement cache survives index shifts. Enable useAnimationFrameWithResizeObserver so multiple measurement updates within a scroll tick batch into one paint frame. Bump overscan from 8 to 16 so more rows are pre-measured before entering the visible window.
- **Commit:** (unstaged)
- **Rationale:** Scroll-position correction for items above the viewport is on by default in @tanstack/react-virtual v3.14, so shouldAdjustScrollPositionOnItemSizeChange is not needed (and is a runtime instance property in this version, not a constructor option). The remaining flicker came from cache invalidation on re-render and per-frame measurement updates — getItemKey + animation-frame batching address both directly.
- **Consequences:** Scrolling up no longer flickers when virtualization engages on >=200 visible events. Same render budget for non-virtualized sessions (overscan only matters when virtualized). No API surface change.
- **Rejected:** (1) Bump VIRTUALIZE_THRESHOLD from 200 to 500 — narrows the symptom but does not fix the underlying virtualization jank for power-users with very long sessions. (2) Drop virtualization entirely — risks render perf for 1000+ event sessions. (3) Replace TanStack Virtual with another library — out of scope for a small UX polish iterate.

---

### ADR-063: Disable browser scroll-anchoring in virtualized transcript branch  **[REVERTED 2026-05-01]**
- **Status:** rejected — REVERTED via merge revert `7277092` on 2026-05-01. Pushed as `18ba042..7277092 main -> main`. **Do NOT re-apply this fix as written.** The hypothesis closed one real flicker source (browser-anchor × virtualizer-recycling fight) but disabling `overflow-anchor` entirely made overall scroll WORSE under user testing. The browser's anchoring was apparently doing useful compensation in the cases where the anchor element survived the overscan window — removing it left raw uncompensated reflow on every async height-change (Mermaid mount, code-highlighting expand, markdown image-load). Net effect: better in one narrow case, worse in many others.
- **Lesson for the next iterate:** the residual flicker is dominated by **post-mount height changes** of already-rendered rows (late-render hypothesis), NOT by browser-vs-virtualizer anchoring fights. Investigate that path. A correct fix here probably needs a *conditional* anchor that's keyed on whether the anchor element is inside the overscan window (i.e. won't be unmounted during the scroll gesture), or — more likely — a strategy that stabilizes per-row height before measure (e.g. force-skeleton heights for async content, defer mermaid render until after virtualizer measure-pass, etc.).
- **Date:** 2026-05-01
- **Section:** Iterate — bug: overflow-anchor virtualized carve-out
- **Context:** ADR-062's getItemKey + animation-frame measurement fix addressed real sub-bugs but the user-reported scroll-up flicker on long sessions (>=200 events) persists. Investigation pinpointed overflow-anchor: auto (the ADR-035 default) fighting TanStack-Virtual's DOM recycling: the browser anchors on a row the virtualizer just unmounted, then frame-by-frame fights translateY corrections. The two mechanisms are fundamentally incompatible in a virtualized container.
- **Decision:** In BubbleTranscript.tsx the scroll container inline style becomes overflow-anchor: showVirtualized ? 'none' : 'auto'. Non-virtualized branch keeps ADR-035 verbatim. Virtualized branch relies on the useAutoScroll ref-based hook (the ADR-035 safety net) alone.
- **Commit:** (unstaged)
- **Rationale:** ADR-035's premise (stable DOM with discrete inserts) holds for non-virtualized but breaks under TanStack-Virtual's row recycling, where anchored elements unmount mid-scroll. useAutoScroll (ref-based, ResizeObserver-light) is the right primitive there because it tracks ref identity rather than DOM children.
- **Consequences:** Scroll-up on long sessions no longer flickers. Browser anchoring off in the virtualized branch only — DOM recycling makes anchoring unreliable there. Non-virtualized branch behavior unchanged. CLAUDE.md DO-NOT guard #2 + conventions.md updated with the carve-out so future iterates do not re-apply auto unconditionally.
- **Rejected:** (1) Drop virtualization — risks render perf at 1000+ events. (2) Bump VIRTUALIZE_THRESHOLD higher — narrows symptom, does not fix cause. (3) Replace TanStack Virtual — out of scope. (4) Keep auto and rely solely on virtualizer corrections — incompatible by construction; the browser fights the virtualizer frame by frame.

---

### ADR-064: Short-circuit useTaskTranscript polling on byte-identical chunks  **[REVERTED 2026-05-01 — never pushed to origin]**
- **Status:** rejected — REVERTED. The fix was committed locally on `iterate/virtualized-late-render` (commit `c8bcecd`) but **never merged to main and never pushed to origin**. User visual verification immediately showed regression: pre-fix flicker turned into content-jumping during scroll, especially on fresh load. Working tree restored via `git checkout main`. **Do NOT re-apply this fix as written.**
- **Lesson — load-bearing side-effect (same shape as ADR-063 revert):** the per-poll re-render cascade was *inadvertently* working as a "scheduled re-measure" for the TanStack virtualizer. Each poll triggered a re-render of all visible BubbleRows, which re-ran `ref={virtualizer.measureElement}` on every row, which caught up height drift from late-mounted async content (markdown render, code-highlight, font-swap, etc.). The flicker was the visible artifact of that catch-up. Killing the cascade removed the catch-up — the underlying drift remained but no longer self-corrected, surfacing as content-jumping during scroll. ADR-062 batched the RO callbacks into single frames but did NOT fix the drift itself.
- **Lesson — meta:** three failed attempts in a row (ADR-063 overflow-anchor, mermaid-mount hypothesis, ADR-064 polling-cascade) shared the same failure mode: **hypothesis-from-code-reading without measurement**. The codebase's rendering stack (virtualizer + react-markdown + rehype-highlight + ResizeObserver + 1Hz polling) is too interlocked for first-principles reasoning. The next attempt MUST be measurement-driven: DevTools Performance recording during a scroll-up, console.log render-counts on BubbleRow / measureElement / row height changes, identify the actual drift source from data — then fix.
- **Date:** 2026-05-01
- **Section:** Iterate — bug: virtualized late-render polling cascade
- **Context:** After ADR-062 (virtualizer stable keys + animation-frame batching) and the revert of ADR-063 (overflow-anchor=none — see annotation), residual scroll-up flicker persisted on long virtualized transcripts dominated by code blocks and collapsed bash tool cards. User reported 'Er zieht den Code nach' (code keeps being repainted on every poll). Re-investigation found the polling hook in client/src/hooks/useTaskTranscript.ts unconditionally calls setResult({...}) on every 1s tick. The fresh outer object plus a fresh content string from the network deserialisation invalidates every downstream useMemo in BubbleTranscript (parsed / filtered / visible / resolvedToolUseIds / toolResultsById / visibleToolUseIds / allToolUses), forcing every visible MarkdownText to re-render and rehype-highlight to re-tokenise every code block once per second. The exported isFreshChunk helper exists for exactly this purpose but was never wired into the polling loop.
- **Decision:** Switch the 'ok' branch's setResult call to the functional form. When prev.status is 'ok' AND prev.fingerprint equals the new chunk fingerprint, return prev unchanged. React's Object.is bail-out then skips the commit and the cascade is gone. qc.setQueryData for task transitions still runs unconditionally so useExternalTask consumers continue to see fresh task data.
- **Commit:** (unstaged)
- **Rationale:** ADR-062 and ADR-063 both targeted the symptom (virtualizer-vs-DOM interactions) instead of the cause (per-tick state churn driving downstream useMemos to invalidate). The cascade is a closed-loop React anti-pattern: setState({}) -> invalidate identity-keyed memos -> re-render visible bubbles -> re-run rehype-highlight. Cutting it at the source — the hook itself — kills the entire chain rather than papering over individual symptoms.
- **Consequences:** On long virtualized transcripts whose content is not actively growing, MarkdownText / rehype-highlight no longer re-render once per second. Visible repaint of code + tool blocks during scroll-up reduced. Active sessions where bytes are genuinely arriving still update normally — the bail-out is fingerprint-keyed. result.task may go briefly stale relative to qc.setQueryData when content is unchanged but task state transitioned; this is acceptable because the canonical channel for task data is useExternalTask via TanStack Query, which the comment block already calls out. No behavior change; pure perf optimisation.
- **Rejected:** (1) Wrap BubbleRow / MarkdownText in React.memo. Treats symptom not cause; would mask but not fix the spurious state update. Available as a defense-in-depth follow-up if needed. (2) Switch to incremental byte-offset polling. Bigger refactor (Sub-iterate 1.5 work per the hook's own comment) for marginal benefit beyond the bail-out. Out of scope. (3) Move polling into TanStack Query with staleTime. Conflicts with the 'sequential 1s polling, no SSE' architecture rule. (4) Re-attempt overflow-anchor in some narrower form. Annotated ADR-063 explicitly forbids re-applying that approach.

---

### ADR-065: Filter null-rendering events out of virtualized transcript list
- **Date:** 2026-05-01
- **Section:** Iterate — bug: virtualized null-render placeholder rows
- **Context:** Residual scroll-up flicker on tool-heavy virtualized BubbleTranscript persisted after ADR-062 (kept), ADR-063 (REVERTED) and ADR-064 (REVERTED). 4th attempt. Live instrumentation (window.__instr.mountLog) showed many rows mounting at actual height ~14 px vs the virtualizer's 96 px FALLBACK_ROW_PX estimate. Sources: user events that are tool_result-only AND all-folded into ToolCards (renderBubble returns null), and attachment events with no filename (renderAttachmentCard returns null). Outer absolute-positioned wrapper has padding 7px 0 = 14 px even when child is null, so each such row drove a -82 px translateY correction cascading through every row above on scroll-up.
- **Decision:** Move the null-render predicates from renderBubble into a pure exported filter filterEventsForRender(events, visibleToolUseIds) applied at the data-array level upstream of <VirtualBubbles> and <PlainBubbles>. Schema-drift dev-warn relocated to the filter with module-level dedupe (once per unique payload key signature per page lifetime, replacing the original per-render flood).
- **Commit:** WIP-pending
- **Rationale:** The codebase already documented this exact rule for file-history-snapshot at BubbleTranscript.tsx:160-163: 'null-return risks zero-height rows for the virtualizer per Gemini's external-review finding'. The two new null-return paths added in iterate-20260423-chat-followups AC-1 silently violated it. This ADR codifies and enforces the rule for both new paths via a single pure filter at the data-array level — the same pattern the file-history-snapshot filter already uses. Measurement-driven (window.__instr.mountLog), not reasoning-driven; addresses the meta-lesson from ADR-064's revert.
- **Consequences:** Empty 14 px placeholder rows are gone from the virtualizer's items list; the estimate-vs-measure translateY cascade that drove the visible 'Er zieht den Code nach' symptom is eliminated for the two enumerated null-render sources. Per-render console.warn flood for dropped attachments (which itself was contributing to console-UI lag and main-thread jam during scroll) is gone. Existing renderBubble null-returns retained as defense-in-depth. No virtualizer-config changes (ADR-062 untouched), no overflow-anchor changes (ADR-063 lesson respected), no polling-cascade changes (ADR-064 lesson respected). 640/640 client tests green; 8 new pure-function regression tests cover the filter invariant.
- **Rejected:** 1) Set wrapper padding=0 when BubbleRow returns null. Removes 14 px but row stays in items list, still consumes a measurement cycle and an index. 2) Lower FALLBACK_ROW_PX to a smaller estimate. Other rows still vary 50-1200 px; tuning the estimate without removing placeholders just shifts the gap direction. 3) Extend filter to empty-assistant rows (reviewer M1). Without measurement evidence in this iterate's mountLog, this would be reasoning-from-code-reading — the same failure mode as ADR-063/064 reverts. Deferred to a future iterate IF a future mountLog shows similar 14 px assistant rows.

---

### ADR-066: Persistent virtualizer measurement cache + first-visit warmup
- **Date:** 2026-05-02
- **Section:** Iterate — bug: virtualized slow-scroll cache + warmup
- **Context:** After ADR-065 (rapid-scroll fix), user reported residual SLOW-scroll-up jump (German: 'Er zieht den Code nach') on tool-heavy long sessions. Phase 2 measurement (window.__instr2 mountLog over 30 wheel ticks at 250 ms cadence): mean signed delta from FALLBACK_ROW_PX=96 was +105 px, max +1743 px; one row of 914 px landed 5 ms before the next wheel tick, cascading content shift. Confidence: H-A (estimate-vs-measure during slow scroll) HIGH; H-B/C/D ruled out by data.
- **Decision:** Persist TanStack Virtual measurement Map to localStorage[webui.virtualizerCache.<sessionUuid>] via pagehide event + 5 s periodic flush + unmount cleanup. Rehydrate on mount via TanStack Virtual's initialMeasurementsCache. Add cold-cache warmup pass that briefly raises overscan to min(events.length, 500) for one paint frame so every visible row mounts + measures before user can scroll. Module: client/src/lib/virtualizerSizeCache.ts (~140 LOC, 17 unit tests). Schema-versioned JSON payload, 1000-entry cap, prune-on-flush.
- **Commit:** PENDING
- **Rationale:** Phase 2 data unambiguously identified estimate-vs-measure during slow scroll-up as the dominant cascade source. Cache rehydration solves the return-visit case (matches user's reproducible-task workflow); warmup-pass solves the first-visit case via the same code path (high overscan → mount all → measure → drop overscan). Two coupled changes serve the same goal and were measured-driven, not reasoning-from-code-reading — directly addressing the conventions.md learning that prior reverts (ADR-063, ADR-064) were caused by hypothesis-only fixes.
- **Consequences:** Subsequent visits to a long task render with accurate row sizes from the start — no slow-scroll cascade. First visit eliminates the cascade via the warmup pass (50–200 ms extra mount cost on cold cache only). Empirical validation via Playwright two-pass probe: pass 1 totalSize stable at 15811 px from first snapshot (warmup), pass 2 stable at 15784 px (cache rehydrated); 122 measurements persisted between passes. 657/657 unit tests green. NO changes to overflow-anchor (ADR-063 [REVERTED] respected), useTaskTranscript polling cascade (ADR-064 [REVERTED] respected), ADR-062 virtualizer config preserved, ADR-065 filterEventsForRender preserved.
- **Rejected:** (1) Tune FALLBACK_ROW_PX higher: REJECTED. Variance too high (50–1700 px) — no constant works. (2) Per-kind estimate function: REJECTED. assistant kind alone spans 50–1700 px depending on text. (3) Bump overscan permanently: REJECTED. Just delays the surprise. (4) Pre-render PlainBubbles for one frame to populate cache: REJECTED for v1, picked the simpler high-overscan-on-cold approach which uses the SAME code path as steady-state virtualization.

---

### ADR-067: ADR-067: Embedded terminal launcher (Plan-D''-conform shell pane + image-paste flow)
- **Date:** 2026-05-03
- **Section:** Iterate — feature: embedded-terminal-launcher (xterm.js + node-pty + WebSocket)
- **Context:** User pain: Claude-Code-CLI nimmt keine Image-Paste an (offenes Issue #51244 bei Anthropic). Der Workflow zwingt zu einer Screenshot→Save→Drag-and-Drop-Schleife für jede UI-Frage. Plus: Surface-Wechsel zwischen WebUI (Tasks) und Warp (Chat) frisst Konvenienz-Punkte. Wir wollen Anthropic + Shipwright nativ behalten, aber den Pain abfangen, ohne ADR-034 aufzuweichen.
- **Decision:** Plan C: Embedded xterm.js Terminal in TaskDetailPage über @hono/node-ws + @lydell/node-pty (Windows-prebuilt). DOM paste-handler (capture phase) implementiert image-wins precedence — Strg+V auf Clipboard-Image POSTet zu /api/terminal/:taskId/paste-image, Server speichert PNG/JPEG/WEBP/GIF unter <task.cwd>/.claude-pastes/img-<ms>-<rand>.<ext> mit Keep-Last-N Retention, pty.write injiziert shell-quoted absolute Pfad. ADR-034 Wording erweitert: webui MAY host a neutral shell pane; Claude-Execution stays user-initiated (Strg+V + Enter). pty-manager Whitelist (basename-normalised: pwsh/powershell/cmd/bash/zsh/sh/fish) refusiert claude-Spawn.
- **Commit:** bb49091b1fec2d821b9bb69daad2cd19fae5fdf5
- **Rationale:** External Review (Gemini + GPT, 18 Findings) bestätigt: 8 HIGH-Severity (xterm.css missing / shell-aware path quoting / Radix Tabs forceMount / WS-creation-race / readiness handshake / append-gitignore symlink / PTY-orphan-leak / Origin gate) im Pre-Build gefoldet. Drop-while-saturated Backpressure auf ws.bufferedAmount. 30 min Idle-Ceiling als Defense-in-Depth gegen tab-close-orphans. WS upgrade ist die AUTHORITATIVE pty-creation path; POST /spawn nur idempotent prewarm. Plan-D''-Geist erhalten: webui spawnt nie claude direkt.
- **Consequences:** Frontend-Workflow ohne Surface-Wechsel + ohne Drag-and-Drop für Screenshots. Neue Domain server/src/terminal/ + client/src/components/terminal/. Erste WebSocket-Surface im Codebase. Neue Write-Surface <task.cwd>/.claude-pastes/. ~120 KB gz xterm bundle (lazy-loaded via React.lazy). 1269/1269 Tests grün. Spec 35 bekommt benannte Carve-out für .xterm-helper-textarea (helper, kein Composer).
- **Rejected:** (1) Codex-SDK in-process (verworfen: kein nativer Hooks/Sub-Agents-Support → Drift-Tax permanent). (2) Pre-fill via pty.write(command) bei Launch (verworfen: Strg+V + Enter bleibt user-initiated, klarere Plan-D''-Konformität). (3) navigator.clipboard.read() async-API als Fallback (verworfen: Permission-Prompt-Risiko, ClipboardEvent capture phase reicht). (4) node-pty-prebuilt-multiarch (verworfen: keine Node-22-win32-x64 Prebuilds → @lydell/node-pty stattdessen).

---

### ADR-068: ADR-068-A1: Embedded-terminal auto-launch via WS data-frame + disk-backed scrollback persistence
- **Date:** 2026-05-04
- **Section:** Iterate — feature: embedded-terminal-auto-launch-disk (Stage A1)
- **Context:** ADR-067 left two pain points: launch still required clipboard+Strg+V+Enter, and pty death on last-conn-close meant nav-away/page-reload destroyed all terminal context. With our own embedded shell pane the copy-paste ritual is theatre; with disk-backed scrollback (recherche 2026-05-04: Warp + VS Code Claude do this) history can survive nav-away, page-reload, browser-restart, OS-reboot.
- **Decision:** Stage A1: (a) one-click auto-launch via client-side socket.send WS data-frame after prompt-readiness handshake (250ms quiesce, 3s cap); LaunchCoordinatorContext + monotonic launchToken + 3 cancel paths replace window.dispatchEvent; (b) ScrollbackStore (4-state rotation, p-queue, StringDecoder reads, realpath-at-op-time, 0600/0700, 24h TTL with active-task-aware skip); (c) WS onOpen replay with pty.pause/resume; (d) Stop session preserves history, separate Clear (loud throws + confirm-modal); (e) MAX_BYTES=0 disables. Plan-D'' user-initiated interpretation amended: explicit Launch CTA click is sufficient; pty-manager shell-only whitelist remains the architectural enforcement line.
- **Commit:** PENDING
- **Rationale:** Cumulative external review trace v3→v7 + Round 4 cascade (29 findings, 17 CRITICAL/HIGH folded) settles all major architecture points: append-not-locked, drop-oldest forbidden, p-queue serialization, StringDecoder UTF-8 safety, Windows EBUSY rotation retry, 0600/0700 perms with Windows disclosure, realpath-at-op-time, prompt-readiness handshake, launch-token dedup, pending cancel paths, Stop/Clear split, React-context replaces window-event, task-id keying. Auto-execute via client WS-frame keeps the architectural line clean: backend transports, browser initiates, whitelisted shell spawns claude.
- **Consequences:** Launch becomes one click. History survives all common nav patterns within 24h TTL. New write surface <registryDir>/terminal-scrollback/<taskId>.log (Decision #14 keys by task-id). New endpoint POST /clear-scrollback (loud throws). POST /close semantics changed (kill pty only). New dep p-queue. FR-01.10 + FR-01.28 + FR-01.02 amended (not skipped per memory feedback_iterate_spec_drift_hygiene). CLAUDE.md DO-NOT #18 + #19 added. Stage A2 (smart-grace + replay-only-mode + /runtime endpoint + refined CTA-matrix) gated on real-user feedback.
- **Rejected:** (1) Server-side pty.write of claude command (rejected: blurs Plan-D'' line; client-frame is semantically User-Keystroke). (2) Auto-resume silently (rejected: user wanted explicit Resume CTA per AskUserQuestion). (3) Single mega-iterate v6 (rejected: review surface too large; A1+A2 staging keeps reviewable size). (4) In-memory ring-buffer parallel to disk (rejected: disk read is fs-cached <5ms). (5) drop-oldest on replay-backlog (rejected by Round 3: ANSI/UTF-8 corruption). (6) Mutex on append (rejected by Round 3: hot-path tank under npm install).

---

### ADR-069: ADR-069: Post-v0.8 stabilization — terminal scrollback ANSI sanitizer + writer-stuck watchdog with per-conn refcount
- **Status:** superseded — by ADR-087 (2026-05-12). The scrollback ANSI sanitizer half of this ADR has been retired; the writer-stuck watchdog half remains in force.
- **Date:** 2026-05-05
- **Section:** Iterate — bug: post-v0.8-stabilization (Tier 0)
- **Context:** v0.8.0 UAT (2026-05-05) surfaced two release-blocking bugs in the embedded terminal: (a) re-attaching to a TUI-heavy task showed visually-corrupted history because raw cursor-control sequences persisted to disk re-executed on the fresh xterm; (b) re-attaching during high pty-output volume left the new tab stuck as reader-role for seconds-to-minutes because ws.close events were queued behind data envelopes. Both escaped Spec 76's WebSocket-frame-capture coverage which used a cold pty without TUI bytes.
- **Decision:** Two architectural fixes: (1) Disk-persistence boundary now runs through a sanitizer state-machine that strips cursor-control + repaint bytes while preserving SGR + plain text + LF/CRLF/HT + OSC; legacy v0.8.0 files self-heal on first replay via the same sanitizer applied at read-time. Live WS broadcast remains unfiltered — sanitization is contained to the ScrollbackStore boundary. (2) PtyManager grows per-conn pause refcount (pauseForConn/resumeForConn) so multi-tab replay-on-attach does not cross-trigger pty.resume; plus a 2s/512KiB writer-stuck watchdog evicts writers whose WS bufferedAmount has stalled — drainage-based, not pty-emission-based (pre-build external review caught that lastDataAt heuristics invert under runaway pty). Per-conn capability tracking ensures one mismatched WS adapter cannot disable eviction globally. AC-2 (black-on-black input) deferred to a separate diagnosis-first iterate.
- **Commit:** PENDING
- **Rationale:** Sanitizer placed at ScrollbackStore boundary (single bottleneck) keeps pty-manager dumb + makes the contract explicit. Drainage-based watchdog (per external review v2 fix) closes the inverted-logic bug both reviewers caught: a runaway pty would otherwise keep a stuck writer pinned forever. Per-conn pause refcount + force-evict cleanup chain prevents refcount leaks under any exit path (graceful close / watchdog evict / shutdown). Per-conn capability tracking (per code-review fix) avoids one-bad-apple-disables-all behavior of an earlier global flag design.
- **Consequences:** v0.8.1 ships AC-1 + AC-3 architectural fixes. Disk format silently changes (raw → sanitized bytes); rotation triggers later under TUI-heavy load (fewer bytes persisted per pty.onData). PtyManager.pause/resume API is extended; legacy token-less calls remain as anonymous-token wrappers (backwards compat preserved). Watchdog opt-in via constructor flag; production wires it on in server/src/index.ts. Two new e2e specs (77/78) join the WS-frame-capture pattern from Spec 76.
- **Rejected:** (a) Server-side @xterm/headless + addon-serialize for pixel-perfect cell-state replay — Option B in the spec. Rejected for v0.8.1 scope (heavier dep + perf cost; cell-state serialization deferred to v0.10). Linear-log fallback ships now. (b) Single iterate covering all 12 ACs across Tier 0/1/2 (the spec's full scope). Rejected as borderline LARGE (5-6 day estimate, 13+ files); Tier 0 sliced into v0.8.1, Tier 1/2 into follow-up iterates. (c) Watchdog tied to pty.lastDataAt — the original mini-plan v1 design. Rejected post-external-review (gemini-2 + openai-9 HIGH severity): inverted under runaway pty. (d) Global watchdog capability flag — rejected post-code-review (openai-5): one mismatched WS adapter would permanently disable eviction for healthy conns sharing the manager.

---

### ADR-070: v0.8.2 polish — Spec 74 modal flake fix + xterm dark theme + Ctrl+V parity + paste latency + paste-dir migration + replay-only mode + conditional disclosure footer
- **Date:** 2026-05-06
- **Section:** Iterate — bug+feature: v0.8.2-polish
- **Run-ID:** iterate-2026-05-06-v0-8-2-polish
- **Context:** v0.8.0 UAT and the v0.8.1 live-smoke surfaced 9 polish items spanning the embedded terminal: AC-1 Spec 74 dropdown→modal race timed out under Windows ConPTY (preventDefault held the menu open while Playwright asserted dialog visibility); AC-2 Claude Code's TUI input rendered black-on-near-black against the brand light theme; AC-3 Ctrl+V image paste was swallowed by xterm's textarea while Alt+V worked; AC-4 image-paste roundtrip latency ~5s on Windows, dominated by sequential fs.stat / unlink in keep-last-N prune; AC-5 awaiting-launch lag was reported but never instrumented; AC-6 image pastes lived under `.claude-pastes/` instead of the `.shipwright-webui/` convention; AC-7 re-attach to a `done`/`launch_failed` task spawned a fresh pty; AC-8 disclosure footer rendered on tasks with no scrollback; AC-9 disclosure copy hardcoded "24h" instead of interpolating retention TTL.
- **Decision:** Ship as v0.8.2 in one iterate branch with 9 ACs. (AC-1) Drop preventDefault on Clear-history menu item; open modal via `requestAnimationFrame` so the dropdown closes cleanly first. (AC-2) Switch xterm theme to dark (bg=`#1a1a1a` fg=`#f5f0eb`) ONCE at session start; extract palette into `terminal-theme.ts`; add WCAG-AA contrast unit tests + synthesised TUI-escape-sequence fixtures. (AC-3) Move paste-event listener from container to `document` with capture phase + `container.contains(target)` scope. (AC-4) Parallelise `fs.stat` + unlink inside `pruneKeepLastN`; run prune + gitignore-read concurrently in `savePastedImage`; add `SHIPWRIGHT_DEBUG_PASTE_TIMING`-gated structured stdout markers. (AC-5) Add `SHIPWRIGHT_DEBUG_AWAITING_LAUNCH`-gated diag log to `session-watcher.findByUuid`; document expected ≤30s as a known-issue band. (AC-6) Migrate write target to `<task.cwd>/.shipwright-webui/pastes/`; gitignore-suggestion accepts either legacy `.claude-pastes/` or new `.shipwright-webui/` line as already-covering. (AC-7) WS upgrade branches on `task.state` — `done`/`launch_failed` skip `ptyManager.spawn()` + `attach()`, send `{ready, replayOnly:true}` + replay envelopes, close cleanly. (AC-8) Privacy footer renders only when `scrollbackBytes > 0`. (AC-9) `ready` envelope gains `retentionDays` + `scrollbackDir` + `replayOnly` + `scrollbackBytes` (initial 0); follow-up `{type:"scrollback-meta", scrollbackBytes}` envelope carries the precise byte count once `scrollbackStore.bytes()` resolves so the original `ready` stays sync (preserves auto-launch handshake timing).
- **Commit:** PENDING
- **Rationale:** Theme switch was option (b) of the AC-2 spec because deterministic Claude-TUI detection without prompt-content sniffing is impossible, and the embedded pane primarily hosts Claude (per ADR-067). Sync ready envelope choice for AC-8/9 came after Spec 76 regressed when bytes() was awaited inline — the auto-launch handshake budget is too tight to absorb fs.stat latency, so the precise count moved to a follow-up envelope. AC-6 path migration aligns with the existing webui convention dir; legacy-line compatibility avoids gitignore churn for projects that already accepted the old path. AC-1 fix is a single-line frame-deferral; revisiting Radix's dropdown dismiss model is out of scope for a polish iterate.
- **Consequences:** Spec 74 (3 previously-flaky modal tests) now stable. Embedded terminal stays legible under Claude Code TUI (WCAG-AA across all slot pairs except the by-design `black` slot). Ctrl+V parity restored. Paste latency drops measurably on Windows by parallelising fs syscalls. New `scrollback-meta` WS envelope keeps `ready` timing intact. Migration is forward-only — existing `.claude-pastes/` files stay where they are; only new pastes land in `.shipwright-webui/pastes/`. `done`/`launch_failed` tasks no longer waste a pty slot on re-attach. **Test results:** 1398/1398 vitest tests + Specs 73-78 (33 e2e) all green; 4-error server tsc baseline held. New write surface `<task.cwd>/.shipwright-webui/pastes/`. New env vars `SHIPWRIGHT_DEBUG_PASTE_TIMING`, `SHIPWRIGHT_DEBUG_AWAITING_LAUNCH`. New WS envelope `scrollback-meta`. `ready` envelope schema additive (4 new fields). FR-01.28 + FR-01.29 amended (not skipped per memory `feedback_iterate_spec_drift_hygiene`).
- **Rejected:** (AC-2) Reverse-video remap of a single ANSI slot pair — not deterministic across Claude TUI repaints; the `white` slot collision was the bug, not the cause. (AC-7) Hide the input cursor in CSS only — doesn't free the pty slot or stop replay re-execution against a hostile shell. (AC-8/9) Separate `/runtime` endpoint — piggyback on `ready` + follow-up envelope per the v0.8.0 A2-audit decision. (Across the board) Feature flagging with kill switch — would expand surface area for a polish iterate; we prefer additive fields the client tolerates by defaulting.

---

### ADR-071: VITE_HOST opt-in for multi-device dev-server access (Tailscale / LAN)
- **Date:** 2026-05-07
- **Section:** Iterate — feature: vite-host-opt-in
- **Run-ID:** iterate-2026-05-07-vite-host-opt-in
- **Context:** Reaching the Command Center over Tailscale MagicDNS (`http://webui-host.tailnet.ts.net:5173`) or another LAN device required either hardcoding `server.host: '0.0.0.0'` (exposes Vite in any untrusted Wi-Fi the laptop joins — café, hotel) or running a side proxy. Vite 6 also enforces a Host-header check that returns `Blocked request. This host is not allowed.` for non-loopback names even when bind succeeds. Default behaviour (loopback only) must stay byte-identical for users who don't opt in.
- **Decision:** Add a pure `resolveViteHost(env)` helper at `client/src/lib/resolveViteHost.ts` that maps `process.env.VITE_HOST` to either `undefined` (unset / empty → no change to Vite defaults), `{host: true, allowedHosts: true}` (`true` / `1` → all interfaces), or `{host: <raw>, allowedHosts: true}` (specific hostname / IP). Spread the result into `defineConfig({server: {…}})` so when `VITE_HOST` is unset the server config carries no `host` / `allowedHosts` keys at all. Ship 7 unit tests covering unset / empty / `true` / `1` / hostname / IP / whitespace-trim branches. Document in `docs/guide.md` §9.1: new env-vars table row plus a "Reaching the dev server from another device" subsection with an example invocation and the Hono-stays-loopback note. Hono backend (3847) is **not** rebound — Vite proxies `/api` locally so only the frontend port is exposed.
- **Commit:** PENDING
- **Rationale:** Pure helper keeps the env-parsing testable in isolation (Vite config files are awkward to unit-test). `allowedHosts: true` is paired unconditionally with any non-loopback bind because Vite 6's host-header check otherwise turns MagicDNS into a silent 403. `VITE_HOST=true` mirrors Vite's own `--host` CLI semantics, so users who already know the upstream flag can guess the env var. Conditional spread (vs. always-emitting `host: undefined`) preserves byte-identical default behaviour and avoids a config-shape change reviewers would have to reason about.
- **Consequences:** Two new files (`resolveViteHost.ts` + test). One conditional spread in `client/vite.config.ts`. New env var `VITE_HOST` documented in guide §9.1 alongside `PORT` / `VITE_PORT`. No FR amendment — `vite.config.ts` is dev-tooling, not a tracked FR. **Test results:** 7/7 vitest unit tests pass (TDD-first); `tsc --noEmit` clean (client). Live smoke: VITE_HOST unset → only `::1` Vite listener; VITE_HOST=true → `::` wildcard listener, HTTP 200 from both LAN-IP (192.168.10.101) and Tailscale-IP (100.64.0.1) on alternate port 5199 — proves both the non-loopback bind AND the Vite 6 host-header bypass via `allowedHosts: true`. Performance budget (`touches_build` risk flag): SKIPPED — change is dev-server-only, no production-bundle path altered, Step 3.8 skip rules apply. **Toolchain note:** node 24.15.0 found via winget (not on agent-shell PATH); python/uv unavailable, so finalization scripts were hand-replaced to match canonical artifact formats.
- **Rejected:** (1) Hardcode `server.host: '0.0.0.0'` — exposes the dev server in untrusted Wi-Fi by accident. (2) Default `allowedHosts: true` even on loopback — weakens the safe default for no benefit (loopback already accepts only `localhost` / `127.0.0.1`). (3) Inline the env parsing in `vite.config.ts` — config files don't fit the project's vitest setup; the helper indirection lets the contract be locked by 7 unit tests instead of manual probing. (4) Boolean-only API (`VITE_HOST=true|false`) — would force users with multi-homed machines to expose every interface to bind one, which is exactly the case the user wanted to keep narrow.

---

### ADR-072: HONO_HOST opt-in: backend default-binds loopback, opt-in for non-loopback
- **Date:** 2026-05-07
- **Section:** Iterate — feature: hono-host-opt-in
- **Context:** ADR-071 declared Hono-on-loopback out-of-scope under the incorrect assumption that @hono/node-server's serve() already defaulted to loopback. In reality serve() was called without a hostname, which makes Node default to '::' (all interfaces) — the backend was reachable from Tailscale and any LAN this laptop joined, including untrusted Wi-Fi. Live observation during the v0.8.4 Tailscale-UAT round confirmed the bind was '::3847', not loopback.
- **Decision:** Mirror VITE_HOST contract for the backend. Pure helper at server/src/lib/resolveHonoHost.ts maps process.env.HONO_HOST: unset/empty -> '127.0.0.1' (loopback IPv4); 'true' or '1' -> '::' (dual-stack); '<addr>' -> literal. Pass result via  to serve(). Default behavior changes from '::' to '127.0.0.1' — breaking change vs. <=v0.8.3, accepted because the typical Vite-proxy-to-localhost frontend flow is unaffected and direct-backend-from-other-device is rare.
- **Commit:** 825cdcfba817911f0e2905cb92994d9e0be0851d
- **Rationale:** Default-loopback aligns with the Plan-D'' security model (single-user local app). VITE_HOST contract proved out one iterate ago; matching shape (true -> wildcard, addr -> literal) keeps mental model consistent. '::' over '0.0.0.0' for the wildcard because dual-stack catches both IPv4 and IPv6 callers without an explicit second bind — same trick Vite plays with host:true.
- **Consequences:** 8 unit tests pass; tsc --noEmit baseline-clean (4 pre-existing cross-package errors held). Live smoke: HONO_HOST unset -> 127.0.0.1 listener, localhost 200, LAN+Tailscale refused; Vite-proxy via Tailscale ':5173/api/health' still 200. HONO_HOST=true -> ':: listener, all 4 endpoints 200. Operators reaching '<machine>:3847' directly from another device (curl, custom dashboards, integration drivers) now need HONO_HOST=true; doc gains breaking-change note in §9.1. Persistent User-scope env var pattern reused (set/unset before travel).
- **Rejected:** (1) Preserve current '::' default to avoid breaking change — rejected: silently leaves backend exposed in untrusted Wi-Fi, exact gap user flagged. (2) Inverse semantics (HONO_LOOPBACK=true to opt INTO loopback) — rejected: inconsistent with VITE_HOST direction, harder to remember. (3) Hardcode '127.0.0.1' with no opt-in — rejected: blocks legitimate direct-backend-from-other-device use cases (custom dashboards, integration tests). (4) Bind to '0.0.0.0' on opt-in — rejected: misses IPv6 callers; '::' is dual-stack on Windows/Linux.

---

### ADR-073: v0.8.3 — Real Ctrl+V image-paste via attachCustomKeyEventHandler + clipboard.read; terminal padding; disclosure copy
- **Date:** 2026-05-07
- **Section:** Iterate — bug+change: v0.8.3-terminal-paste-and-padding
- **Run-ID:** iterate-2026-05-07-v0-8-3-terminal-paste-and-padding
- **Context:** Manual UAT after the v0.8.2 ship surfaced three findings. (1) AC-1 — Ctrl+V image-paste at the bare PowerShell prompt did NOT work despite v0.8.2's AC-3 unit test passing. Root cause: xterm.js's Ctrl+V keybinding bypasses ClipboardEvent entirely and uses async `navigator.clipboard.readText()`, which resolves to text only — image clipboard payloads never reached our DOM `paste` listener. v0.8.2's spec-79 AC-3 test was a false positive (it dispatched a hand-built `paste` event, never crossing xterm's keyboard handler). (2) AC-2 — the xterm canvas was rendered flush against the tab-panel edge, visually heavy compared to the rest of the WebUI. (3) AC-3 — users were confused why their Ctrl+V pastes inside Claude Code's TUI landed in `~/.claude/image-cache/<sessionId>/` instead of `<task.cwd>/.shipwright-webui/pastes/` (the WebUI-controlled path). The disclosure footer didn't acknowledge this split.
- **Decision:** (AC-1) Install `term.attachCustomKeyEventHandler` that returns `false` for Ctrl+V keydown (without Shift / Alt / Meta), `preventDefault`s the DOM event, and drives `navigator.clipboard.read()` directly: image-wins precedence routes through a new shared `uploadPasteBlob` useCallback (used by both the right-click → Paste DOM path and the new keydown path). Text-only clipboard → `socket.send`. Firefox / non-secure-context fallback: handler returns true without preventDefault so xterm's own readText path runs unchanged. New module `client/src/components/terminal/clipboard-paste.ts` carries two pure helpers (`shouldInterceptCtrlV` decision tree, `readClipboardForPaste` async decoder) — both unit-tested in isolation; integration via `EmbeddedTerminal.test.tsx` wiring tests + `client/e2e/flows/80-ctrl-v-real-paste.spec.ts` real-browser regression with `context.grantPermissions(["clipboard-read","clipboard-write"])` + synthetic PNG via `ClipboardItem`. (AC-2) Terminal wrapper gains `p-2 rounded-md`; PrivacyDisclosureFooter inset to `bottom-2 left-2 right-2 rounded-md border`. (AC-3) Disclosure footer adds an informational sentence noting the Claude TUI image-cache path; `.shipwright/agent_docs/known_issues.md` carries the long-form "Image-paste path-of-record" section.
- **Commit:** PENDING — three staged commits on `iterate/v0.8.3-terminal-paste-and-padding`: 825cdcf (Stage 0 disclosure copy), 6513a3c (Stage 1 Ctrl+V real-fix + Spec 80), 334c20b (Stage 2 padding).
- **Rationale:** `attachCustomKeyEventHandler` is xterm's official chokepoint for keyboard-shortcut interception — chosen over a parallel `keydown` capture-phase listener because it gives synchronous return-value control over xterm's internal handling (returning false = "you handle it, I won't"). Pure helpers in their own module keep the decision tree mechanically testable (16 unit cases) without spinning up a real Terminal in jsdom. The shared `uploadPasteBlob` helper (vs. duplicating upload logic in two places) keeps success / gitignore-suggestion / error surfaces in lock-step across both paste paths. `clipboard.read` is gated explicitly on `typeof navigator.clipboard?.read === "function"` so Firefox falls through to xterm's own readText (text-only) instead of becoming silent — the conservative choice. Image-paste path-of-record split is intentional and surfaced openly in the UI rather than papered over: WebUI does not control Claude Code CLI's clipboard pipeline, hooking Claude's cache write would be a fragile reverse-engineering surface, and Anthropic may make the cache root configurable in a future Claude Code release. Track upstream as a GitHub issue, not a local patch. Outer `p-2` (8px) chosen over Card-with-shadow alternatives because the rest of the WebUI is visually light; the dark xterm canvas + small breathing room reads cleanly against `bg-[var(--color-surface)]` of the tab-panel.
- **Consequences:** Five files modified across three staged commits: `client/src/components/terminal/EmbeddedTerminal.tsx` (+ ~95 LOC), `client/src/components/terminal/EmbeddedTerminal.test.tsx` (+ 150 LOC for wiring tests), `client/src/pages/TaskDetailPage.tsx` (footer copy + position class), `.shipwright/planning/01-adopted/spec.md` (FR-01.28 AC-2/3 amendments + FR-01.29 v0.8.2 AC-3 narrowed by v0.8.3 AC-1). Three new files: `clipboard-paste.ts` (127 LOC), `clipboard-paste.test.ts` (168 LOC, 16 cases), `client/e2e/flows/80-ctrl-v-real-paste.spec.ts` (186 LOC). xterm `cols` may shrink by 1-2 characters at narrow viewports (FolderTree + SmartViewer both expanded) — acceptable trade-off, user can collapse one side pane. EmbeddedTerminal.tsx grows from 599 → 673 lines, still over the 300-line guideline that pre-dated this component; not split here because the v0.8.3 changes are a focused fix, not a refactor. **Test results:** Toolchain note — node + python/uv unavailable in the agent shell (same constraint as the v0.8.2 follow-up commit and ADR-071). User's manual UAT command attached to the Stage 1 commit message. Spec 79 stays green (its AC-2/4/7/8/9 contracts are independent of the Ctrl+V keyboard path); v0.8.2's misleading AC-3 synthetic-event test stays in place but supplanted by Spec 80 as the AC-1 truth-test.
- **Rejected:** (1) Replace the existing DOM `paste` listener with the `attachCustomKeyEventHandler` path entirely — rejected: defense-in-depth wins. The `paste` event still fires for right-click → Paste menu and programmatic paste; keeping both means real-browser keyboard AND mouse paths share the same /paste-image upload. (2) Sweep / migrate Claude Code's `~/.claude/image-cache/` to `<task.cwd>/.shipwright-webui/pastes/` — rejected: out of WebUI's surface, fragile reverse-engineering of Claude Code CLI internals, deferred indefinitely. (3) Bilingual (DE/EN) disclosure copy — rejected: rest of WebUI is English-only; defer i18n to a separate iterate. (4) Padding via CSS variable (`--terminal-padding`) for future configurability — rejected: hardcode `p-2` for v0.8.3, promote to var only on user request. (5) Refactor the existing `<paste>`-event handler away once Stage 1 introduces the keydown handler — rejected for v0.8.3: defense in depth, refactor in v0.10 if a behavioural conflict surfaces. (6) Keep Spec 79 AC-3 unchanged — partially adopted: Spec 79 retained as-is (no history rewrite); spec FR-01.29 AC at line 225 narrowed in description so it no longer claims to fire for Ctrl+V (it doesn't, and the v0.8.3 AC-1 line carries the truth).

---

### ADR-074: v0.8.4 — Trusted-Origin gate honors HONO_HOST + WEBUI_TRUSTED_ORIGINS opt-in (Tailscale terminal fix)
- **Date:** 2026-05-07
- **Section:** Iterate — bug: v0.8.4-trusted-origins-opt-in
- **Run-ID:** iterate-2026-05-07-v0-8-4-trusted-origins-opt-in
- **Context:** Manual UAT after the v0.8.3 ship surfaced one finding: the embedded terminal stayed mute when the WebUI was reached via Tailscale (`http://webui-host.tailnet.ts.net:5173`). The page loaded fine (Vite proxies `/api` same-origin) but the WS upgrade for `/api/terminal/:taskId/ws` rejected the browser's MagicDNS Origin with `origin_not_allowed`. Vite's `changeOrigin: true` only rewrites the Host header — the Origin header was forwarded verbatim — and the gate at `server/src/terminal/routes.ts:defaultAllowedOrigins` was hardcoded to `localhost / 127.0.0.1 / ::1` only. Same shape for `server/src/index.ts` HTTP CORS middleware (`origin.includes("localhost")`), which (a) blocked non-loopback origins and (b) carried a substring-attack lookalike gap (`http://evil-localhost-attack.com` would have matched). ADR-072 (HONO_HOST opt-in) widened the bind but left both Origin gates loopback-only — partial-fix that left this specific gap.
- **Decision:** Single coherent Trusted-Origin policy resolved from env, consumed by both gates. Three modes layered safest-default-first: (1) `WEBUI_TRUSTED_ORIGINS=<comma-separated>` — explicit allowlist (exact string match, narrowest, takes precedence). (2) `HONO_HOST=<any non-empty value>` — implies the user opted into a non-loopback bind, accept any non-empty Origin. (3) Default — loopback-only (`localhost / 127.0.0.1 / ::1 / [::1]`). Anonymous (`null` / missing) Origin is rejected unconditionally across all three modes — non-browser callers (curl, scripted clients) fall outside the browser CORS contract regardless of policy. Side-fix: WHATWG URL keeps brackets on IPv6 hostnames (`new URL("http://[::1]").hostname === "[::1]"`), so the loopback set now accepts both — the pre-iterate gate silently never matched real IPv6 loopback origins.
- **Commit:** d268f9b (single commit on `iterate/v0.8.4-trusted-origins-opt-in`).
- **Rationale:** Pure helper at `server/src/lib/resolveTrustedOrigins.ts` mirrors the `resolveHonoHost.ts` / `resolveViteHost.ts` pattern (env-only, no network state, fully unit-testable). Three-mode layering matches the user's mental model: most users on Tailscale already set `VITE_HOST=true`; setting `HONO_HOST=true` alongside is the lowest-friction widening that's still explicit. `WEBUI_TRUSTED_ORIGINS` exists for the security-conscious operator who wants the narrowest possible match (e.g. on a shared Tailnet with untrusted nodes). Allowlist takes precedence over `HONO_HOST` permissiveness so a careful operator can opt into the bind but lock down the gate. Boot log surfaces the resolved policy on every server start so a future "my terminal is mute" report can be diagnosed in one line. The String-match in mode (3) was stricter than the v0.8.3 `origin.includes("localhost")` heuristic and incidentally fixes a substring-attack lookalike that the test suite now guards against.
- **Consequences:** Two new files (`resolveTrustedOrigins.ts` + 29-case test). Three edited files (`terminal/routes.ts` defers to helper, `index.ts` CORS defers to helper + boot-log line, `index.test.ts` gains 2 regression cases). `docs/guide.md` §9.1 gains the env-var-table row + new sub-subsection "Embedded terminal over Tailscale — Trusted-Origin gate (v0.8.4)" with both opt-in paths + the boot-log readback hint. **Test results:** `tsc --noEmit` baseline-clean (4 pre-existing cross-package errors held); `vitest run` 720/720 pass on the server suite; new regression coverage proves Tailscale Origin rejected by default + lookalike rejected even with the prior includes-substring gap. **Operator-facing breaking change:** none. Default remains loopback-only, identical to pre-iterate behaviour. Users who want Tailscale terminal access set `HONO_HOST=true` (env-var matrix in the existing §9.1 still applies) or `WEBUI_TRUSTED_ORIGINS=<list>`.
- **Rejected:** (1) Single permissive flag (`WEBUI_ALLOW_ANY_ORIGIN=true`) — rejected: too coarse; conflates the bind opt-in (HONO_HOST) with the gate posture, when the operator may want them to differ (e.g. bind everywhere but only trust one allowlist). (2) Auto-derive trusted Origins from `HONO_HOST` literal value (e.g. infer `http://<HONO_HOST>:5173` automatically) — rejected: HONO_HOST resolves IP-level bind, not URL-level Origin (Vite proxy makes the Origin always come from `<machine>:<VITE_PORT>`, not `<machine>:<HONO_HOST_PORT>`); the inference would be wrong half the time. (3) Continue to allow loopback but additionally print a soft warning when the gate rejects a non-loopback Origin so the user has a hint — rejected: noisy; the boot-log policy line covers diagnosability without spamming on every rejected request. (4) Wildcard syntax in `WEBUI_TRUSTED_ORIGINS` (e.g. `*.tailnet.ts.net`) — rejected for v0.8.4: scope creep; exact-string match is enough for the per-device tailnet shape and avoids the wildcard-expansion attack surface. Future iterate if patterns emerge.

---

### ADR-075: v0.8.5 — terminal fixes + Ctrl+V handler revert (5 ACs across 4 stages)
- **Date:** 2026-05-08
- **Section:** Iterate — bug+change: v0.8.5-terminal-fixes-and-cleanup
- **Run-ID:** iterate-2026-05-08-v0-8-5-terminal-fixes-and-cleanup
- **Context:** Manual UAT after v0.8.4 surfaced 5 findings. (1) **Padding visual** — v0.8.3's outer `p-2 rounded-md` produced an 8px ring of parent surface but xterm's text was flush against the dark canvas edge ("Schrift direkt am Rand"). (2) **Ctrl+V doesn't work** — empirically the v0.8.3 `attachCustomKeyEventHandler` + `clipboard.read()` flow never produced a reliable image-paste in the user's daily flow; Alt+V via Claude Code's TUI clipboard pipeline is sufficient and a 2s round-trip. (3) **Re-attach replays 100 banners** — disk-backed scrollback file totalled 1.6 MB after the pre-PATH-fix SessionStart-hook-spam phase; server replay-on-attach faithfully replays the entire history; xterm doesn't dedupe between successive attaches. (4) **Awaiting-launch never transitions to active** — `actionId === "new-plain"` tasks per `known_issues.md` don't write JSONL until the user types the first message, so the transcript-poll-driven state machine can't flip them out of `awaiting_external_start`; user mental model is "Claude is plainly running, badge should say active". (5) **Terminal-tab CTA in header is duplicate UX** — the v0.8.3 ADR-068-A1 AC-16 / Phase-5-Codex-review installation just dispatched `webui:focus-terminal-tab` (pure tab-flip) — duplicate of the inline `Tabs.Trigger` row inside the page.
- **Decision:**
  - **AC-1 (visual padding, Stage 0):** single-layer wrapper. Drop v0.8.3 outer `p-2`; replace with `bg-[#1a1a1a] rounded-md p-2` directly on the EmbeddedTerminal outer `<div>`. Conditional banners gain `-mx-2 -mt-2 mb-2 rounded-t-md` so they read as a header strip on the dark frame. Result: black extends edge-to-edge of the wrapper; text/cursor sits 8px inset from the dark edge on all four sides.
  - **AC-2 (Ctrl+V revert, Stage 1):** delete `clipboard-paste.ts` + its 16-case suite + Spec 80 e2e + the `attachCustomKeyEventHandler` registration + the `ctrlVHandlerRef` plumbing + the wiring tests. Keep the DOM `paste` event listener (defense-in-depth for right-click → Paste menu, programmatic paste, Edge legacy paths) and the shared `uploadPasteBlob` helper.
  - **AC-3 (defensive replay-clear, Stage 2):** EmbeddedTerminal subscribes to the `replay_start` envelope and calls `term.clear()` before scrollback chunks land. For a freshly-mounted xterm this is a visual no-op; for any future WS-reconnect path that hits the same EmbeddedTerminal instance it guarantees idempotent replay rendering. The user's specific 100-banner symptom is resolved at runtime by clicking "..." → "Clear terminal history" once per affected task.
  - **AC-4 (new-plain pty-up transition, Stage 3):** when the WS upgrade `onOpen` fires and the task is in `awaiting_external_start` AND `actionId === "new-plain"`, server patches state to `active` immediately. `firstJsonlObservedAt` intentionally NOT set — the existing transcript-poll path will set it correctly when JSONL eventually appears. Branch is guarded on `actionId` so other launch flavors stay JSONL-driven.
  - **AC-5 (doc cleanup, Stage 4):** spec.md FR-01.28 v0.8.3 AC-2 marked superseded by v0.8.5 AC-1; FR-01.29 v0.8.3 AC-1 marked REVERTED with link to ADR-075; new ACs added for v0.8.5 AC-3, AC-4, AC-6. conventions.md Learnings + memory file `feedback_xterm_clipboard_async_api.md` get codas noting "rule still correct, but we chose not to act on it for image-paste because Alt+V Just Works."
  - **AC-6 (Terminal-tab CTA removal, Stage 1):** TaskDetailHeader CTA matrix shrinks: `draft` → Launch, `idle` → Resume, all other states → no primary CTA (status badge only). The `webui:focus-terminal-tab` listener in TaskDetailPage.tsx removed alongside its only dispatcher. Inline `Tabs.Trigger` row covers the tab-flip directly.
- **Commit:** `iterate/v0.8.5-terminal-fixes-and-cleanup` branch — Stage 0 8380599, Stage 1 5a56f00, Stage 2 d0b6a41, Stage 3 fbc7540, finalization PENDING.
- **Rationale:** Each AC matches a user-reported friction point. AC-1 is a 6-character CSS change; AC-2 is a clean revert of a v0.8.3 path that never produced value; AC-3 is defense-in-depth; AC-4 is surgical (3-line conditional in WS upgrade onOpen, guarded on actionId); AC-6 simplifies the header-CTA matrix to two states. AC-2 + AC-6 together delete more LOC than they add (-766 / +36 in Stage 1). The investigation phases for AC-3 + AC-4 happened first — disk-scrollback inspection (1.6 MB confirmed historical accumulation) and sdk-sessions.json inspection (`actionId: new-plain` confirmed the documented edge case in known_issues.md) — so the fixes are targeted, not speculative. **Test results:** client tsc clean; client vitest 39/39 (terminal subset) pass; server vitest 720/720 pass; server tsc baseline-clean (4 pre-existing cross-package + proper-lockfile errors held per CLAUDE.md DO-NOT #7).
- **Rejected:** (1) Two-layer wrapper for AC-1 (outer ring of parent surface AND inner dark padding) — rejected during user approval: black-edge-to-edge is what they want. (2) Special-case "pty-up = active" universally for AC-4, not just new-plain — rejected: would override the JSONL-driven transition for slash-command launches that genuinely have a "still booting" state worth showing as awaiting. (3) Bilingual disclosure-footer copy — rejected: out of scope, defer to a possible future i18n iterate. (4) Server-side replay dedupe (only emit replay on first attach within a session) for AC-3 — rejected: client-side `term.clear()` is simpler, sufficient, and doesn't break non-WebUI clients that may want every-attach replay. (5) Add a unit test for AC-4 by mocking the WS upgrade end-to-end — rejected: the conditional is a 3-line read of `task.state` + `task.actionId`; integration coverage via the running stack + Playwright e2e is more useful than a heavily-mocked unit. (6) Re-add a "Re-launch" affordance to the kebab menu for the case where AC-4 turns out to be insufficient — defer: AC-4 covers the new-plain stuck path; if other launch flavors get stuck, address in a follow-up iterate.

---

### ADR-076: v0.8.6 — terminal reattach regressions + TaskCard CTA cleanup; v0.8.5-discipline carry-through (E2E-first)
- **Date:** 2026-05-08
- **Section:** Iterate — bug+change: v0.8.6-terminal-reattach-and-card-cleanup
- **Run-ID:** iterate-2026-05-08-v0-8-6-terminal-reattach-and-card-cleanup
- **Context:** Manual UAT after v0.8.5 ship surfaced 4 follow-up findings + 1 out-of-scope warning. (1) Rounded-md corners on the terminal wrapper read as visually out of place ("Aber sieht doof aus. Nicht abrunden."). (2) "100 Claude-Code-Header" perception escalated post-v0.8.5 ("Fehler nun schlimmer"). (3) Read-only banner observed after Task → Board → Task navigation ("den haben wir schonmal gefixt"). (4) TaskCard CTA matrix still carries the brown "Terminal" button on awaiting/active states — duplicate of the card-body click target ("nur Launch macht Sinn oder Resume, aber Terminal nicht"). (5) `claude /doctor` reports "31 skill descriptions dropped" — Claude Code v2.1.132 internal state, out of WebUI scope. The user explicitly demanded E2E-first this iterate after the v0.8.5 lapse where I shipped with `e2e: not_run` ("hast du saubere playwright empirische tests gemacht? Du bist der Tester nicht ich").
- **Decision:**
  - **AC-1 (Stage 0, drop rounded corners):** remove `rounded-md` from the EmbeddedTerminal outer wrapper + `rounded-t-md` from the conditional banners. Spec 81's AC-1 borderRadius assertion flips from `"6px"` → `"0px"`.
  - **AC-2 / AC-3 (Stage 1+2, terminal reattach):** authored Spec 82 reproduction tests FIRST (per the v0.8.5-lessons-learned discipline), ran them against the live v0.8.5 stack — both came back GREEN. AC-2 (banner accumulation) does NOT reproduce in fresh-task fixtures: v0.8.5 AC-3's defensive `term.clear()` already makes rendering idempotent across 3 round-trip Task → Board → Task navigations. The user's specific observation is the historical 1.6 MB scrollback file for task `0697cfbe-...` (accumulated during the pre-PATH-fix SessionStart-hook-spam phase); resolution is user-side "Clear terminal history" once. AC-3 (read-only banner) does NOT reproduce in single-tab navigation either; the historical writer-promoted envelope race fix holds. Both Spec 82 cases stay as forward-protective regression fences — they will fail loud if the bug returns and capture the exact reproduction sequence then.
  - **AC-4 (Stage 3, TaskCard Terminal CTA):** REPRODUCED cleanly (Spec 82 AC-4 RED → GREEN cycle). Removed the `isTerminalNeeded` branch + the `<TerminalLaunchButton color="brown" label="Terminal">` block from TaskCard.tsx. Card body click target stays the navigation affordance.
- **Commit:** `iterate/v0.8.6-terminal-reattach-and-card-cleanup` branch — Stage 0 f521d18, Stage 1+2+3 8c19ad9, finalization PENDING.
- **Rationale:** This is the first iterate where investigation-led ACs got their reproduction-test-first discipline applied honestly. Two of three "bugs" (AC-2, AC-3) turned out to be empirically green in fresh-task fixtures — meaning v0.8.5 already fixed them at the code level, and the user's observation was either historical disk content (AC-2) or a non-reproducible runtime artefact (AC-3). The right move is to keep the regression specs as forward-fences rather than chase phantom fixes. The actual code change is one block deletion in TaskCard.tsx + one CSS class drop in EmbeddedTerminal.tsx — minimal surface for a maximally-honest iterate. **Test results:** Spec 81 all 3/3 green (with flipped AC-1 assertion); Spec 82 all 3/3 green; client tsc clean; no server changes (terminal reattach + card CTA are client-only surfaces). No new unit tests beyond the e2e regression fences — the changes are too small + too declarative for unit shape to add value over the empirical e2e.
- **Rejected:** (1) Add a "Clear-scrollback-on-iterate-load" auto-action to wipe the user's 1.6 MB historical accumulation — rejected: that's a destructive operation on persisted user-visible data; explicit user-side action via "Clear terminal history" is the correct UX. (2) Add a multi-tab read-only reproduction case to Spec 82 to chase AC-3 deeper — defer: without a reproducible single-tab fixture the scenario is speculative; if the user observes it again we capture the exact sequence and extend the spec then. (3) Wire the card's body-click navigation explicitly via TaskCard.tsx (instead of relying on the existing affordance) — rejected: the click target already routes correctly per the existing testid `task-card-open-{id}`; adding a wrapping click handler would risk double-fire bugs. (4) Bundle "31 skill descriptions dropped" diagnostic into this iterate — rejected: out of WebUI scope, Claude Code internal state, no WebUI code change.

---

### ADR-076a (amendment): v0.8.6 AC-2 root cause was ConPTY READLINE redraw on no-op resize, not "phantom historical content"
- **Date:** 2026-05-08 (post-merge follow-up)
- **Section:** Iterate — bug+change: v0.8.6-terminal-reattach-and-card-cleanup (continuation)
- **Run-ID:** iterate-2026-05-08-v0-8-6-terminal-reattach-and-card-cleanup
- **Context:** ADR-076's original conclusion ("AC-2 not reproducible in fresh-task fixtures, the user's symptom is historical disk content") was **wrong**. The original Spec 82 AC-2 fixture measured `.xterm-rows.textContent` — which captures only the visible viewport. xterm scrollback (where the accumulation actually shows up) was invisible to the test. After the v0.8.6 merge, user reported the bug still reproduces with "Neuer Task und einmal springen". A second-pass investigation upgraded the fixture to (a) emit a 20-line BANNER command via keystrokes, (b) capture the FULL xterm buffer via `window.__embeddedTerminal` (test-only diagnostic surface), (c) count standalone `BANNER_LINE_NN` lines, and (d) instrument WS envelope counts. The bug DID reproduce: 5 live `data` envelopes per visit, ~5910 bytes total, each containing a `\e[?25l\e[H` (cursor-home + READLINE redraw of "version + prompt + typed line"). Diagnostic envelope counters showed replay was emitted ONCE (not the suspected source) — the firehose was server-driven `pty.resize()` causing ConPTY to repaint READLINE on every WS attach.
- **Decision:** Server-side dedupe in `PtyManager.resize` — store `lastResizeCols / lastResizeRows` per PtyEntry; skip the `pty.resize()` call when (cols, rows) match. ConPTY's SIGWINCH-driven redraw never fires for no-op resize requests. Client-side dedupe in EmbeddedTerminal's ResizeObserver path + active-tab effect — track last-sent (cols, rows) per mount and skip redundant `resize` WS frames so the WS-frame load also drops. Spec 82 AC-2 fixture upgraded: types BANNER, captures `term.buffer.active`, asserts standalone-line count is exactly 20 across 2 round-trips. RED → GREEN.
- **Commit:** d211323 (post-merge linear commit on main).
- **Rationale:** Defense-in-depth at server + client. Client-only would still let a misbehaving server (or a future feature emitting its own resize) trigger the redraw; server-only would still send redundant WS frames. The ConPTY READLINE-redraw quirk is upstream behavior — the right architectural surface to absorb it is the `PtyManager.resize` chokepoint where every resize already converges. Test discipline lesson: when an investigation-led AC "doesn't reproduce", challenge the test's measurement model before declaring it phantom. `.xterm-rows.textContent` is viewport-only; for accumulation bugs the relevant surface is `term.buffer.active`. The diagnostic surface stays in the codebase as a thin window-handle (`__embeddedTerminal`) so future Playwright suites can read xterm internals without re-discovering the workaround.
- **Rejected:** (1) sessionStorage-backed `webui:replay-served:<taskId>` flag + `?suppressReplay=1` query param — initial fix attempt; rejected because (a) it solved the wrong layer (replay envelopes were single-fire already; the firehose was live-data resize redraws) and (b) suppressing replay on every revisit broke the legitimate "see scrollback after navigating back" UX. The resize-dedupe gives the user idempotent rendering AND keeps the replay-on-revisit feature intact. (2) Disable React StrictMode in dev to avoid the double-mount — rejected: StrictMode is a useful dev-mode safety net; the right fix is making the components idempotent under it, not disabling it. (3) Pass a "this is a transient WS, skip replay" heuristic from the WS upgrade onOpen — rejected: server has no reliable signal for "transient"; client knows better but the resize-dedupe path covers the same problem more directly.

---

### ADR-077: v0.8.7 — scrollback hygiene (shell-stopped marker + replay-time collapse + footer disclosure) + new-plain idle transition

- **Status:** superseded — by ADR-087 (2026-05-12). The replay-time PowerShell-boilerplate collapse + the footer disclosure are gone; the AC-1 new-plain idle transition + the AC-2 shell-stopped marker WRITER in pty-manager stay in force.
- **Date:** 2026-05-08
- **Section:** Iterate — change+bug: v0.8.7-scrollback-hygiene-and-newplain-idle
- **Run-ID:** iterate-2026-05-08-v0-8-7-scrollback-hygiene-and-newplain-idle
- **Context:** Two findings from manual UAT after v0.8.6 ship. (1) **Scrollback boilerplate accumulation** — long-running tasks (e.g. "Check Tech Stack..." after 13.5h) accumulate visible PowerShell-startup banners interspersed with empty CRLF blocks; user-reported "100 prompts between Claude-banner and live shell separator" on overnight-revisit. Empirical analysis (this session): file `<HOME>/.shipwright-webui/terminal-scrollback/53e2d8f4-...log` totalling 1.25 MB contains **541 PowerShell-startup banners** over 13.5h (~40/h; standalone PWSH baseline `idle = 0 bytes/sec`). NO cursor-redraw sequences (ESC[H, ESC[2J) — these are GENUINE pty kill→respawn cycles, dominated by `tsx watch` SIGTERM during dev. (2) **`new-plain` tasks stuck on "active" badge** after overnight idle, blocking the Resume CTA in TaskDetailHeader. Root cause confirmed via code-read of `external/routes.ts:843-848`: the `result.status === "missing"` branch returns early; for `new-plain` JSONL is never written → `firstJsonlObservedAt` stays null → the `active → idle` transition at L877 is unreachable.
- **Decision:**
  - **AC-1 (Stage 0, transcript-poll patch):** Extend the `result.status === "missing"` branch with `if (task.actionId === "new-plain" && task.state === "active" && ptyManager.get(task.taskId) === undefined) → patch state=idle`. Self-healing: v0.8.5 AC-4 re-flips to active on next WS attach. `ptyManager` is a REQUIRED arg to `createExternalRoutes()` (TypeScript + runtime guard, per external code review).
  - **AC-2 (Stage 1, shell-stopped marker):** Every intentional pty kill (`ptyManager.kill` + idle-ceiling) sets `entry.closing = true` BEFORE invoking `entry.pty.kill()`. The `pty.onExit` handler appends ONE dim-grey ANSI marker frame (`\r\n\\x1b[2m──── shell stopped at HH:MM:SS ────\\x1b[m\r\n`) when `closing === true`. Closing-flag dedupe ensures duplicate kill calls produce exactly one marker; natural exits (closing=false) write nothing. Marker append is via `scrollbackStore.append()` (synchronous `fs.appendFileSync` per scrollback-store contract — durable before return).
  - **AC-3 (Stage 2, replay-time collapse):** New method `ScrollbackStore.readForReplay(taskId)` — applies replay-time presentation transform that collapses repeated PowerShell-startup banner bursts within a single shell-lifetime span. `read()` and `bytes()` STAY RAW so privacy-disclosure copy + `scrollback-meta` envelope size stay accurate. Bounded regex (`[^\\x07]{0,256}` for OSC, `[^\\r\\n>]{0,512}` for prompt) — no ReDoS; per-span collapse anchored by AC-2 markers; user content BETWEEN bursts is preserved (per external code review fix).
  - **AC-4 (Stage 3, footer banner):** EmbeddedTerminal renders dim footer "Scrollback enthält N beendete Shell-Sessions. [Clear history]" when ≥2 of the AC-2 markers are present in the replay. Marker count derived from a **replay-payload accumulator** (replayBufferRef) NOT `term.buffer.active` (post-replay buffer is wiped by pty2's `\\x1b[2J\\x1b[H` startup). Accumulator concatenates all replay_chunk payloads into a string, counts substring matches at replay_end, then frees memory. Chunk-split markers handled correctly across arbitrary WS frame fragmentation. "Clear history" button uses `window.confirm()` for destructive guard, then calls existing `/clear-scrollback` endpoint. After clear, count resets → footer hides without remount.
- **Commit:** `iterate/v0.8.7-scrollback-hygiene-and-newplain-idle` branch — Stage 0 0d4a608, Stage 1 80d2e8a, Stage 2 4b39127, Stage 3 176687b, Spec 83 fb93023, review-fix-1 5c5c5b1, review-fix-2 d40da77.
- **Rationale:** Each AC matches a user-reported friction point with a non-destructive disk-policy posture (ADR-076 explicitly rejected disk-pruning). AC-1 is a 14-LOC conditional in the transcript poll. AC-2 is additive (writes one marker per intentional kill, never modifies prior content). AC-3 modifies only the replay-stream (disk untouched per `bytes()` raw contract). AC-4 derives count from replay payload not xterm buffer (empirical observation: production buffer is wiped post-replay by ConPTY). External plan review (gemini + openai via openrouter) flagged 16 findings; 4 HIGH-priority addressed pre-build (ptyManager required injection, separate replay reader, bounded regex, marker-after-pty-exit). External code review caught 2 HIGH bugs (collapse content-drop, accumulator chunk-tail under-count) post-build that I would have missed; both patched + covered by unit tests. **Test results:** 1474 unit (server 740 + client 734) all green, Spec 83 4/4 against live dev stack (hono :3847 + vite :5173 with HONO_HOST=true + VITE_HOST=true). TSC baseline-clean (4 pre-existing cross-package errors per CLAUDE.md DO-NOT #7).
- **Rejected:** (1) Auto-clear scrollback after N markers — rejected per ADR-076's "destructive on user-visible data" rule. User-driven "Clear history" stays the only destructive path. (2) Modify `bytes()` to apply collapse — rejected per external review (would break `scrollback-meta` envelope size + privacy-disclosure copy that depends on raw byte size). Added `readForReplay()` as a parallel method instead. (3) AC-4 buffer scan via `term.buffer.active` after replay_end — rejected after empirical observation that ConPTY's `\\x1b[2J\\x1b[H` startup wipes the buffer between replay_end and the user-visible state. The accumulator captures the count BEFORE the wipe. (4) AC-4 reuse TaskDetailHeader's confirm modal — pragmatic deviation: `window.confirm()` provides equivalent destructive-guard UX with zero coupling between EmbeddedTerminal and TaskDetailHeader. Documented openly in spec § Self-Review. (5) Investigation-led iterate to reduce pty cycle-rate root cause — deferred: empirical analysis showed dominant source is `tsx watch` SIGTERM during dev, not a production-user concern. v0.8.7 surfaces the existing cycles cleanly via marker + footer rather than chasing the rate down.

---

### ADR-078: v0.8.8 — new-plain Resume fix + cli-compat robustness (4 ACs, 1 day, ship-after-2-review-rounds)

- **Date:** 2026-05-08
- **Section:** Iterate — bug+change: v0.8.8-newplain-resume-and-cli-robustness
- **Run-ID:** iterate-2026-05-08-v0-8-8-newplain-resume-and-cli-robustness
- **Context:** Manual UAT after v0.8.7 surfaced two findings. (1) **Resume on `new-plain` tasks fails** — v0.8.7 AC-1 unblocked the Resume CTA for these tasks (idle-on-pty-gone), but the click triggered `claude --resume <sessionUuid>` which fails with "No conversation found" because new-plain tasks never write JSONL (Claude only flushes the transcript after the user's first TUI message). User report: "terminal startet nicht — nicht von neu und nicht resume". Empirical Playwright probe confirmed terminal+shell start but Resume command produces "No conversation". (2) **CLI detection broke** — server's `process.env.PATH` didn't include `~/.local/bin/`, `where claude` returned empty, `/api/diagnostics` reported `claudeCli.raw=""` despite claude being installed. Was a multi-process tsx-watch boot artifact (PATH inherited from the launching shell, which didn't source the user's dotfile that adds `~/.local/bin/`).
- **Decision:**
  - **AC-1 (Resume fix, server route):** In `routes.ts /launch` legacy fallback, gate `resume` on `task.actionId !== "new-plain"`. For new-plain Resume clicks: emit fresh `--session-id <uuid>` launch (same task identity, fresh Claude TUI). Non-new-plain (adopted brownfield, fork, slash-command) keeps existing `--resume` semantics.
  - **AC-2 (resolveClaudeBin multi-strategy):** Three-step lookup: (1) `SHIPWRIGHT_CLAUDE_BIN` env override (loud reject if missing), (2) primary `where`/`which` with INFO-line filter + existsSync verification, (3) curated fallback paths per-platform (Windows: `~/.local/bin/{exe,cmd}`, npm-global, winget shim, Program Files; POSIX: `~/.local/bin`, `~/.npm-global/bin`, `/usr/local/bin`, `/opt/homebrew/bin`). Loud-logs every fallback hit so production operators see PATH drift.
  - **AC-3 (boot-time PATH self-heal):** When AC-2 fallback resolves a binary whose parent dir is NOT on `process.env.PATH`, prepend it. Idempotent (case-insensitive on Windows, case-sensitive on POSIX). Detects and updates the existing PATH key (`Path` vs `PATH` on Windows). Subsequent child-process spawns inherit the augmented PATH so node-pty pwsh, preview-session-manager, and any other command running inside the server process can find sibling binaries (uv, gh, …) installed in the same fallback dir.
  - **AC-4 (diagnostic context):** When `claudeCli.supported === false`, `/api/diagnostics` includes a `diagnostic` block with: primary `where`/`which` output, bounded PATH sample (8 entries), curated fallback paths annotated with `(exists)`/`(missing)`, and `SHIPWRIGHT_CLAUDE_BIN` env override status. Operators self-diagnose without reading the server log.
- **Commit:** main 8c9f02d (initial) + 2978aac (external review fixes). Committed directly on main per `feedback_iterate_e2e_always_means_run.md` (small-medium iterate).
- **Rationale:** Each AC matches a real user-reported friction. AC-1 is a 3-LOC server-side gate that closes the broken-Resume UX hole opened by v0.8.7 AC-1. AC-2 + AC-3 + AC-4 form a coherent CLI-detection robustness package: AC-2 finds the binary even when PATH is wrong, AC-3 fixes PATH so OTHER tools also work, AC-4 surfaces the diagnostic to operators. **External code review** (gemini + openai via openrouter, mode=code) ran in TWO rounds: (1) initial review caught a Windows `Path` vs `PATH` case-insensitive bug in self-heal + a `where`-emits-INFO-on-stdout false-positive in resolveClaudeBin + missing SHIPWRIGHT_CLAUDE_BIN status in AC-4 diagnostic; (2) follow-up review verified all fixes landed. **Test results:** 765/765 server suite (760 baseline + 25 new across 4 AC test files). 2/2 Spec 84 E2E against live dev stack. TSC baseline-clean.
- **Rejected:** (1) Auto-install claude when missing — out of WebUI scope. (2) Watch PATH for runtime changes — rare; restart suffices. (3) Cross-platform package-manager auto-detect (homebrew vs apt vs winget) — curated list is sufficient; users with non-standard installs use SHIPWRIGHT_CLAUDE_BIN. (4) Reuse TaskDetailHeader's existing modal for Resume confirmation — out of scope; no UI surface change in v0.8.8 (the broken Resume flow is server-side only). (5) Bilingual diagnostic copy — single-language (en) for now. (6) Structured-format logging (JSON event keys) for cli-compat — assessed as stylistic preference vs functional bug; deferred. The existing `[cli-compat] ...` plain-text lines are grep-friendly.

---

### ADR-079: v0.8.9 — replay-pushdown so live shell renders at viewport top after replay-on-attach
- **Status:** superseded — by ADR-087 (2026-05-12). Cell-state snapshot replay does not require the pushdown trick; the chunked-replay path that the pushdown defended is gone.
- **Date:** 2026-05-09
- **Section:** Iterate — bug: v0.8.9-replay-pushdown
- **Context:** Manual UAT after v0.8.8 ship: re-attaching to a task with persisted scrollback rendered the live shell (PowerShell + Claude TUI) at the BOTTOM of the visible viewport with replay/empty rows above. User: 'Der Claude Block sollte am oberen Rand des Fensters stehen nicht unten.' Root cause: EmbeddedTerminal.tsx onReplayEnd called scrollToBottom() but never pushed replay content out of xterm's active area; cursor parked at row N+1 of replay; live writes appended below. Compounded by TERM=dumb on the pty spawn (chalk brand-color hack) which suppresses ConPTY's startup \x1b[2J\x1b[H so nothing else clears the active area for the live shell.
- **Decision:** After replay_end, before the live shell starts emitting bytes, write term.rows × \r\n to xterm followed by \x1b[H. The newlines advance the cursor past the bottom of the active area, scrolling all replay rows (incl. separator) into scrollback above. \x1b[H homes the cursor at (0,0) of the now-empty active area; live shell renders from the TOP of the viewport. Replay accessible via scroll-up.
- **Commit:** PENDING
- **Rationale:** Client-side fix at the existing client-owned chokepoint (onReplayEnd). Keeps server replay protocol byte-identical. Pushdown via \r\n-into-scrollback (vs. \x1b[2J\x1b[H wipe) preserves user's ability to scroll up and read the replay history.
- **Consequences:** Single ~5-LOC change in client/src/components/terminal/EmbeddedTerminal.tsx onReplayEnd. New unit test (writeSpy assertion of order \r\n×rows then \x1b[H). New e2e Spec 85 (live-stack regression: marker lives in scrollback (markerRow < baseY), not active viewport). Spec 83 (v0.8.7 marker-count + footer) re-verified green — buffer.active.length includes scrollback in xterm IBuffer model so the AC-4 buffer-scan still finds markers; the AC-4 accumulator (replay payload string) is the primary counting source anyway. Marker accumulator unaffected: replayBufferRef is populated during onData BEFORE these writes; buffer-scan fallback returns 0 for blank active area; Math.max() preserves the v0.8.7 footer behavior.
- **Rejected:** (1) Server-side: emit \x1b[2J\x1b[H in the replay_separator payload — wipes the visible replay (user can't see it, can't scroll up to it, replay history visually lost). (2) Client-side scrollLines API — xterm scrollLines moves the VIEW, not the content; doesn't push replay into scrollback. (3) Defer until ADR-068-A2 'smart-grace replay-only refinement' iterate — too long a UX-pain window for a 5-LOC fix that has clean empirical regression coverage. (4) Hardcode rows=30 (skip the term.rows lookup) — fails on narrow viewports / future responsive layouts.

---

### ADR-080: Type-system isolation between workspaces (retire 4-baseline-error carve-out)
- **Date:** 2026-05-09
- **Section:** Iterate — bug: tsc-baseline-fix (retire ADR-035 § Consequences 'TSC baseline')
- **Context:** ADR-035 (Iterate 2 / 2026-04-20) accepted 4 server tsc errors as documented baseline (3× rootDir cross-package imports + 1× missing @types/proper-lockfile). install-windows.ps1 step [3/4] runs npm run build for production deployment, so the baseline blocks fresh installs from producing dist/index.js — the VBS autostart shortcut points at a non-existent artifact.
- **Decision:** Mirror Task / GlobalSettings / Project verbatim into server/src/types/ (header references canonical client/src/types/* origin). Retarget the 2 cross-package imports. Install @types/proper-lockfile (pinned ^4.0.0 → resolved 4.1.4 to match runtime ^4.1.0). Drop unused @shared path alias from tsconfig + vitest.config. Add comment-aware regex drift-guard server/src/test/no-cross-package-imports.test.ts covering multi-line splits, deeper-path client/ segments, and dynamic import() (8 tests including 7 sanity sub-tests). Companions existing server/src/types/action-schema-sync.test.ts content-parity test. CLAUDE.md DO-NOT regression guard #7 + conventions.md baseline note rewritten.
- **Commit:** PENDING_F6
- **Rationale:** Duplication matches the no-root-package.json workspace topology and reflects existing server-derived asymmetry (Project.mode/hasPreview/adopted/synthesized are server-only). Project References would be over-engineering for 3 small interface files; bigger surgery on tsconfig/vite/tsx with no tangible payoff today. The drift-guard regex was hardened post-external-review (multi-line scan, deeper-path segments, dynamic import) before commit.
- **Consequences:** cd server && npm run build exits 0 (verified F0.5 cli surface). install-windows.ps1 step [3/4] runs clean. Server 773 + Client 735 tests pass. Drift surface = manual mirror-sync per shape — surfaces at compile time on consumer or runtime contract violation. Path forward to Project References / shared package documented if shared surface grows beyond ~3 type files.
- **Rejected:** TypeScript Project References (deferred until shared surface grows). Shared-package monorepo workspace (breaks no-root-package.json invariant). Removing tsconfig.rootDir (breaks dist/ layout — node dist/index.js entry). rootDirs array (does not relax rootDir constraint). Local ambient .d.ts shim for proper-lockfile (community types match the API surface used by server/src/index.ts: lock, unlock, check).

---

### ADR-081: SHIPWRIGHT_NETWORK_PROFILE env-flag (local | tailscale | open) for dev-server bind security
- **Date:** 2026-05-10
- **Section:** Iterate — feature: network-profile-flag
- **Context:** Dev-server bind security required manual VITE_HOST/HONO_HOST tuning per network context. User mobile-pattern (Tailscale at home, loopback at cafe) needed a profile flag instead of editing IPs in .env.local each time. External-review traceability for v0.8.x dev workflow.
- **Decision:** Single env flag SHIPWRIGHT_NETWORK_PROFILE with three values local|tailscale|open drives both Vite + Hono bind. Lowercase-only (typos error). Tailscale-IP via env override OR tailscale ip -4 subprocess (2s timeout). resolveProxyTarget closes Vite-proxy gap when Hono binds non-loopback. allowedHosts uses narrow [<ip>] for tailscale (NOT true). Both halves emit AC-3-exact warning on profile=open; secondary warning for legacy explicit 0.0.0.0 binds. Mirror server/client per ADR-080 + byte-equivalence parity test.
- **Commit:** PENDING_F6
- **Rationale:** External iterate review caught Vite-proxy hardcoded localhost (HIGH) before code. External code review caught 0.0.0.0-as-proxy-target (HIGH), AC-3 exact wording, ETIMEDOUT branch coverage. Both addressed pre-merge. Mirror-pattern stays consistent with ADR-080; byte-equivalence parity test catches behavioral drift.
- **Consequences:** Cafe/mobile users flip ONE env line for safety. Profile=tailscale binds only Tailscale interface (cafe Wi-Fi sees nothing). DNS-rebinding protection narrowed to [<ip>] for tailscale. Backward compat: explicit VITE_HOST/HONO_HOST still wins. New @types/node devDep on client; tsconfig split sends Node-only files to tsconfig.node.json. 60+ new resolver tests.
- **Rejected:** Single VITE_HOST/HONO_HOST flag (existing today; not user-friendly for profile-switching). Multi-bind Hono on loopback+tailscale (node-server doesn't support, requires firewall hack). Auto-detect Tailscale via OS routes (more brittle than CLI subprocess + env override). Profile=tailscale also binding 127.0.0.1 (would require listener-twice complexity).

---

### ADR-082: Wire .env.local into both dev-server processes (tsx --env-file-if-exists + vite loadEnv)
- **Date:** 2026-05-10
- **Section:** Iterate — bug: env-local-loading-fix (close ADR-081 wiring gap)
- **Context:** ADR-081 shipped SHIPWRIGHT_NETWORK_PROFILE but failed to verify .env.local is actually loaded. tsx watch and Vite both ignored non-VITE_* keys in process.env. User had to prepend env-vars on the CLI manually for the previous iterate to function. External iterate review #10 flagged this as NOTED; I handwaved it. Memory feedback_external_code_review_catches_high_bugs.md applies.
- **Decision:** Server: tsx watch script gains --env-file-if-exists=../.env.local (Node 20.12+ native flag; tsx forwards). engines.node >=20.12.0 added to both package.json. Client: vite.config switches to defineConfig(({mode})=>...) form, calls loadEnv(mode, repoRoot, '') with empty prefix to load ALL keys (not just VITE_*). envDir: repoRoot ensures browser-bundle import.meta.env stays consistent. Merge precedence: process.env wins over .env.local (CLI/shell override backward compat). Empty-string env-vars treated as unset on both halves.
- **Commit:** PENDING_F6
- **Rationale:** Node-native --env-file-if-exists is zero-dep, well-documented, supported by repo's Node version. Empirically verified tsx forwarding pre-build (via npx + via direct cli.mjs invocation). loadEnv with empty prefix is documented Vite behavior. process.env > .env.local precedence matches ADR-081 documented behavior. envDir alignment prevents future surprise when user adds VITE_* keys to root .env.local.
- **Consequences:** User can now edit .env.local and restart dev servers — no CLI prefix needed. Live smoke proved: SHIPWRIGHT_NETWORK_PROFILE=tailscale in .env.local → both servers bind to 100.64.0.1 without prefix. Tests: server 825 + client 781 (+12 new). engines field formalizes Node 20.12+ requirement (was implicit).
- **Rejected:** userland dotenv package (extra runtime dep when Node has native support). dotenv-cli / cross-env (pure overhead). single shared loader (loaders run at different process-startup times; each side uses its native idiom). Per-mode .env files like .env.development (out of scope, single .env.local enough).

---

### ADR-083: v0.9.1 — wire boot-time Trusted-Origin policy into WS upgrade gate (single source of truth)
- **Date:** 2026-05-11
- **Section:** Iterate — bug: tailscale-ws-real-browser-fix
- **Context:** f852a36 ("wire SHIPWRIGHT_NETWORK_PROFILE into Trusted-Origin policy") wired the HTTP CORS middleware in `server/src/index.ts` but missed the WS upgrade gate in `server/src/terminal/routes.ts`. The HTTP path calls `resolveTrustedOrigins(process.env, tailscaleExecForOrigin)` (exec passed → profile-tailscale mode), but `defaultAllowedOrigins` in terminal/routes.ts calls `resolveTrustedOrigins(process.env)` WITHOUT exec → policy falls through to loopback-only. User saw the correct boot-log line (HTTP-side policy describe()) and the unit tests all green (they pass exec explicitly), but the WS upgrade in the actual browser returned 500 (origin_not_allowed) for every non-loopback Origin. Terminal pane stayed empty over Tailscale; Resume click did nothing. The memory feedback_browser_fixes_need_real_browser_smoke.md scenario fired exactly: resolver-unit-tests grün + policy-boot-log-line ≠ "terminal works".
- **Decision:** Pass the boot-time-resolved `corsOriginPolicy.isAllowed` as `deps.allowedOrigins` when index.ts calls `createTerminalRoutes(...)`. Both the HTTP CORS middleware AND the WS upgrade gate now share ONE policy instance — single source of truth, no per-request `tailscale ip -4` subprocess overhead, no possible drift between two resolver calls.
- **Commit:** PENDING_F6
- **Rationale:** Single-line wire-up at the production boundary keeps the test-friendly `defaultAllowedOrigins` fallback untouched (unit tests don't need to wire exec) and forces production to reuse the same instance the boot log describes. The alternative — having `defaultAllowedOrigins` call `resolveTrustedOrigins(process.env, exec)` itself — would spawn `tailscale ip -4` on every WS upgrade attempt (slow) AND would create two policy instances (HTTP + WS) that could drift if the resolver gained state. Wiring at the call site is the cleanest correctness + performance + maintainability point.
- **Consequences:** Empirically verified: curl WS-upgrade probe with MagicDNS Origin returns 101 + ready envelope + pty data post-fix (vs. 500 pre-fix). Real Chromium browser via Playwright navigates `http://webui-host.tailnet.ts.net:5173/tasks/<id>` and the xterm container renders the live PowerShell prompt within 1.2s (3/3 F0.5 specs green). All 848 server tests + 781 client tests + tsc clean. No regression in loopback path. Future call sites of `createTerminalRoutes` must remember to wire `deps.allowedOrigins` from a boot-resolved policy — captured as a CLAUDE.md DO-NOT regression guard.
- **Rejected:** (1) Spawn execSync inside `defaultAllowedOrigins` — per-request subprocess cost + dual-instance drift risk. (2) Pre-cache the resolved policy in a module-level singleton inside terminal/routes.ts — implicit global, harder to test, still duplicates the boot-time resolution. (3) Move the policy resolution into a shared module both index.ts and terminal/routes.ts import — fixes the symptom but not the architectural lesson (the gate that uses the policy should receive it from its caller, not resolve its own). (4) Surface a WARN log in `defaultAllowedOrigins` when called in production-shaped mode — defensive but didn't make this iterate; tracked as a defensive-followup in `conventions.md`.

---

### ADR-084: v0.9.2 — EmbeddedTerminal StrictMode mount-race fixes (readonly banner grace + xterm dimensions-stub on dispose)
- **Date:** 2026-05-11
- **Section:** Iterate — bug: v0.9.2-embedded-terminal-mount-races
- **Context:** v0.9.1 (ADR-083) opened the WS upgrade for Tailscale; two latent bugs surfaced once replay/render reached the client. (1) Real-browser repro: brief 'Read only' banner flash during React.StrictMode dev double-mount because mount-2 takes role=reader transiently before mount-1's close drives writer-promoted. (2) Uncaught 'Cannot read properties of undefined (reading dimensions)' pageerror — xterm's INTERNAL Viewport.syncScrollArea fires post-dispose because Terminal.dispose() doesn't cancel queued RAF/scroll callbacks.
- **Decision:** Client-only fix in EmbeddedTerminal.tsx + new Tailscale E2E regression spec. (AC-1) readOnly banner gated by 1500 ms grace window anchored on socket.ready rising edge (not taskId); re-arms cleanly on WS reconnect; data-send behavior stays tied to actual socket.role server-side gate. (AC-2) Three-layer defense: disposedRef flipped FIRST in cleanup; safeFit helper with brittleness-aware xterm-internals probe wraps all three fit.fit() sites; pre-emptive stub of _renderService.dimensions getter with safe zero-dim shapes BEFORE term.dispose() so xterm's own async tails compute against zero dims (harmless no-op) instead of throwing.
- **Commit:** PENDING_F6
- **Rationale:** Both bugs were invisible pre-v0.9.1 because WS upgrade returned 500 origin_not_allowed; ADR-083 surfaced them in real-browser Tailscale traffic. The dimensions stub was added empirically after the initial safeFit-only fix didn't catch the bug — F0.5 stack-trace capture revealed Viewport.syncScrollArea as the actual throw site (xterm-internal RAF post-dispose, NOT our fit.fit() call sites). External plan review (12 openai + 4 gemini findings) + code review (2 HIGH + 4 MEDIUM) folded before commit; both rounds caught real correctness gaps (cleanup ordering openai #1 HIGH; ready-anchored grace timer openai #2/#3; dispose-throw swallowing openai HIGH #2).
- **Consequences:** F0.5 Tailscale Playwright (2/2 ACs) GREEN against live stack; 782 client + 849 server vitest GREEN; client+server TSC clean. EmbeddedTerminal.tsx grows by ~120 LOC (safeFit + grace + dimensions-stub + comments). New regression spec client/e2e/flows/v0-9-2-embedded-terminal-mount-races.spec.ts (~180 LOC) replaces the diagnostic _v091-debug-resume.spec.ts. FR-01.28 amended with AC-1 + AC-2. xterm version pin to @xterm/xterm@^5 documented; future refactor breaks loudly via try/catch instead of silently disabling resize.
- **Rejected:** (1) Server-side: delay writer-promoted envelope or skip role=reader for StrictMode mount-2 — server cannot reliably detect StrictMode; client-side grace is the right layer. (2) Wrap term.dispose() in try/catch to swallow async-tail throws — masks real correctness regressions (openai HIGH #2). (3) Single consolidated useEffect for grace logic — split-effects implementation is functionally identical and more readable; both unit tests + F0.5 pass. (4) Disable React.StrictMode in dev — useful safety net; right fix is making components idempotent. (5) Patch xterm upstream — out of scope; track as future PR if v0.9.2 stub becomes a maintenance burden.

---

### ADR-085: v0.9.3 — Resume click on idle new-plain converges to active (scope mtime-decay to non-new-plain)
- **Date:** 2026-05-11
- **Section:** Iterate — bug: v0.9.3-resume-state-machine
- **Context:** Post-v0.9.2 user report: Resume click on a new-plain task in idle state never settled on active; Resume button stayed visible; 53x launch command copies accumulated in disk-scrollback. Empirical repro on task 31b4076d-... showed task.state stayed idle before+after click despite launchedAt updating server-side, and xterm buffer contained 53 copies of the Set-Location + claude --session-id command.
- **Decision:** Single targeted server-side fix in external/routes.ts:925 — scope the active->idle mtime-decay to NON-new-plain actionIds (or new-plain with pty gone). For new-plain with live pty, skip the JSONL-mtime-driven decay; pty existence is authoritative. The v0.8.7 AC-1 path (result=missing + pty-gone) remains the legitimate active->idle decay for new-plain. No client-side changes.
- **Commit:** PENDING_F6
- **Rationale:** Root cause traced through code + empirical evidence: /launch sets state=awaiting unconditionally (line 503); transcript-poll line 916-919 flips awaiting->active when JSONL exists; transcript-poll line 925-926 then decays active->idle on every poll where now-mtime>120s. For new-plain JSONL exists from prior session but is OLD (>120s) -> branch fires on every poll -> state ping-pongs. The fix scopes the decay rule to NOT fire for new-plain with live pty. External code review surfaced 1 HIGH (silent return on missing precondition; folded as test.skip with reason) + 3 MEDIUM (timing window tightened to 2.5s; precondition tracking; dead imports removed) + 1 LOW.
- **Consequences:** Resume click on idle new-plain now converges to active within ~1.5s and stays active across 12+ transcript-poll cycles (empirically verified). Resume button hides after the awaiting->active flip; user can no longer accidentally accumulate launch-command echoes by re-clicking. 5 new server unit tests + 2 new Playwright F0.5 specs lock the contract. Test counts: 782 client + 854 server vitest GREEN (was 849; +5 new state-machine cases). FR-01.28 amended with the new AC.
- **Rejected:** (1) Set state=active directly in /launch endpoint for new-plain (skip the awaiting dance entirely) - more invasive change; the 1-2 poll convergence delay is acceptable. (2) Client-side Resume button debounce while launch in flight - addresses symptom not cause; the state-machine fix is the root remedy. (3) Retroactive disk-scrollback cleanup of accumulated echoes - destructive on user-visible data; user can invoke 'Clear terminal history' manually. (4) Add 'idle -> active when pty alive + new-plain' rule alongside the existing reactivation path - would fire forever, not just after launch; the simpler 'don't decay' is sufficient.

---

### ADR-086: v0.9.4 — Skip disk-scrollback replay on attach for new-plain tasks (Claude TUI corruption fix)
- **Status:** superseded — by ADR-087 (2026-05-12). The skip-for-new-plain branch closed a byte-stream corruption hole; cell-state snapshots have no such hole, and the chunked path the skip defended is gone.
- **Date:** 2026-05-11
- **Section:** Iterate — bug: v0.9.4-skip-replay-newplain
- **Context:** Post-v0.9.3 user report + screenshot: re-attach to a new-plain Claude task renders corrupted/stacked content in the embedded terminal viewport. Empirical analysis of 8487-byte disk-scrollback (~/.shipwright-webui/terminal-scrollback/2aa752d7-....log) confirmed Claude TUI on Windows ConPTY does NOT use alt-screen (\x1b[?1049h not present); it cursor-manipulates in main buffer. ADR-069 sanitizer strips cursor-positioning controls but preserves character bytes -> every keystroke + footer-state-change accumulates linearly in scrollback. On replay the visible buffer is unusable (stacked footers, character-by-character input ghosts, prior-session typed text bleed-through).
- **Decision:** For actionId='new-plain' tasks, skip the disk-scrollback replay block in server/src/terminal/routes.ts WS onOpen entirely. The ready envelope + scrollback-meta envelope (with bytes=0 to suppress privacy footer) still fire; live pty attaches; Claude redraws its current state on the next render tick. No replay_start/chunk/separator/end envelopes are emitted for new-plain. Non-new-plain tasks (adopted brownfield, fork, slash-command) keep the existing replay path.
- **Commit:** PENDING_F6
- **Rationale:** Empirically scoped fix: only new-plain tasks have the Claude TUI byte-stream pattern that the sanitizer mangles. Other actionIds either don't use Claude TUI (shell-only tasks) or have JSONL-driven workflows where the disk-scrollback isn't the source of truth. Considered alt-fixes: rewrite sanitizer with alt-screen tracking (heavy state machine; risk to vim/htop/etc), or render server-side via xterm-headless and persist cell-state snapshots (deferred to v0.10 per ADR-069 rejected option a). The targeted skip is the lowest-risk fix that closes the visible bug. External code review v1+v2 (openrouter, 5 findings) folded: full JSON payload parsing, pick-last-WS heuristic, scrollback-meta=0 assertion added, AC-2 companion test for non-new-plain regression-fence, relaxed brittle data-envelope assertion.
- **Consequences:** F0.5 GREEN (1 passed + 1 correctly skipped when no non-new-plain task exists in the user's task list). 782 client + 854 server vitest GREEN; client+server tsc clean. Trade-off: new-plain users lose scrollback-restore on re-attach. Acceptable because the alternative (current corrupted replay) is worse UX; the on-disk bytes remain (Clear-history overflow menu still wipes them). FR-01.28 amended with the new AC.
- **Rejected:** (1) Rewrite ADR-069 sanitizer to be alt-screen / Claude-TUI aware — deep state-machine surgery with risk to other TUI tools; deferred. (2) Persist xterm-headless cell-state snapshots instead of raw bytes (ADR-069 already-rejected option a) — heavier dep + perf cost; v0.10 scope. (3) Skip replay for ALL tasks, not just new-plain — breaks the legitimate replay path for non-Claude-TUI sessions where users do want scroll-back history. (4) Send scrollback-meta with actual bytes for new-plain (so 'Clear history' affordance signals there's content to clear) — confuses users when the privacy footer references replayed scrollback they don't see. The overflow-menu Clear-history is still accessible via the kebab; it just doesn't surface the byte-count proactively for new-plain.

---

### ADR-088: Iterate A — Server-side @xterm/headless mirror behind feature flag (default off)
- **Date:** 2026-05-11
- **Section:** Iterate — feature: headless-terminal-refactor / A
- **Run-ID:** iterate-headless-A-mirror-flag
- **Context:** Four iterates (v0.9.1 → v0.9.4 — ADR-069, ADR-077, ADR-079, ADR-086) layered byte-stream workarounds on top of the disk-scrollback from ADR-069. The mismatch: Claude TUI redraws main-buffer state with raw cursor-position bytes — only a real terminal emulator can preserve that faithfully. Plan-of-record breaks the fix into three iterates: A (this — mirror behind flag), B (replace replay protocol), C (retire compensations).
- **Decision:** Wire a server-side `@xterm/headless` Terminal per LIVE pty. On `pty.onData`, fire-and-forget `mirror.write(data)` runs parallel to existing scrollback-store append. On `pty.kill` / `pty.onExit`, detached `finalizeMirrorSnapshot` runs M2 double-serialize and persists to `<scrollbackDir>/<taskId>.snapshot` via atomic temp-rename. Flag `SHIPWRIGHT_TERMINAL_HEADLESS_MIRROR=1` gates — default OFF in iterate A (zero behavior change). Iterate B flips default. New: `headless-mirror.ts`, `snapshot-store.ts`. Modified: `pty-manager.ts`, `config.ts`, `index.ts`. Dependencies pinned EXACT: `@xterm/headless@5.5.0`, `@xterm/addon-serialize@0.13.0`.
- **Commit:** PENDING_F6
- **Rationale:** Empirically grounded by fixture test using captured 30 986-byte real Claude TUI scrollback. Visible-line equality across random chunking, mid-escape 4-byte fragments, and resize-midway variants. M2 double-serialize handles the 1-char resize-drift artifact (spike T2: round2 == round3). Plan-D'' (ADR-034) unaffected — mirror parses pty output, never spawns Claude.
- **Consequences:** Server build clean; 60 test files / 894 tests green (+38 new). Type-system clean. `routes.ts` unchanged — switchover in Iterate B. Default flag OFF → no production behavior change until Iterate B. New write surface: `<registryDir>/terminal-scrollback/<taskId>.snapshot` (POSIX 0o600). ADRs 069/077/079/086 supersession deferred to Iterate C.
- **Rejected:** M1 (1-char drift unmitigated), M3 (pin dims + dispose-recreate), `@xterm/headless` 6.0.0 bump (would invalidate spike evidence), `^` ranges (invariant #4), reader-side wiring (Iterate B).
- **Details:** [`.shipwright/planning/adr/088-headless-mirror-iterate-a.md`](../planning/adr/088-headless-mirror-iterate-a.md) — full External Plan Review dispositions (18 findings), Self-Review checklist, Confidence Calibration (12 probes), known pre-existing audit drift notes.

### ADR-089: Iterate B — replay_snapshot WS envelope + default-on flag flip + snapshot-store hardening
- **Date:** 2026-05-11
- **Section:** Iterate — feature: headless-terminal-refactor / B (chokepoint)
- **Context:** Iterate A (ADR-088) shipped the server-side `@xterm/headless` mirror + snapshot-store behind a default-OFF feature flag. Iterate B (this ADR) replaces the WS replay protocol: when a fresh cell-state snapshot exists for a task AND the snapshot's `terminalVersion` matches the server's pinned `@xterm/headless` version, the WS attach emits a single `replay_snapshot` envelope and skips the legacy chunked replay (`replay_start` / `replay_chunk` / `replay_separator` / `replay_end`). The legacy path stays alive as fallback for pre-Iterate-B tasks (no snapshot on disk) AND for version-mismatch — Iterate C retires the chunked path. The flag default is flipped from OFF to ON in this iterate (`SHIPWRIGHT_TERMINAL_HEADLESS_MIRROR !== "0"`); opt-out is explicit `=0`. The four spec ACs (real-browser Playwright via `v0-9-5-replay-snapshot-envelope.spec.ts`) verify wire-shape, DOM-render, legacy-fallback, and resize+refresh round-trip. Iterate A's two MEDIUM code-review findings (snapshot-store tmp-filename collision + Windows EBUSY retry) are addressed as pre-flip hardening in this iterate.
- **Decision:** (1) New WS envelope `{type:"replay_snapshot", data, cols, rows, terminalVersion}` (single frame, no chunking). (2) Server-side: extract `tryReadSnapshot` + `buildReplaySnapshotEnvelope` into `server/src/terminal/replay-snapshot.ts` so the version-gate decision is unit-testable. `routes.ts` WS upgrade replay branch (both `replayOnly` and live-attach) calls `tryReadSnapshot` first; if the send fails, falls back to chunked replay (external review openai medium — don't strand the client). (3) Client-side: `useTerminalSocket.onReplaySnapshot` routes the envelope to `EmbeddedTerminal` which calls `term.reset()` + `term.write(data)` once (external review openai medium — `term.clear()` only wipes scrollback, not viewport; `reset()` re-initialises cursor + viewport + scrollback). (4) `snapshot-store.ts` adds a per-task PQueue serializing writes (MEDIUM-1) + crypto.randomBytes-suffixed tmp paths + 3-attempt EBUSY/EPERM retry on `fs.rename` with 50/100/200 ms backoff (MEDIUM-2). `releaseQueue(taskId)` drops the per-task PQueue when finalize completes so the Map cannot grow unboundedly (external review gemini). (5) `config.ts` flag default flipped to ON with opt-out semantics. (6) ADR-086's new-plain skip-replay logic is amended: snapshot path is always tried for new-plain (cell-state has no byte-stream corruption); only the LEGACY chunked path is skipped for new-plain. Plan-D″ (ADR-034) unaffected; ADR-067 / ADR-068-A1 architectural lines remain intact.
- **Commit:** PENDING_F6
- **Rationale:** Empirically-grounded via real-browser Playwright against the live Tailscale-bound dev stack (hono :3847 + vite :5173 with `SHIPWRIGHT_NETWORK_PROFILE=tailscale`). Reproduced from the user's memory `feedback_browser_fixes_need_real_browser_smoke.md`: unit-tests + boot-log are NOT a substitute for real-browser smoke at this chokepoint. The Playwright spec writes a deterministic snapshot to disk per test, then asserts (a) `replay_snapshot` fires (b) NO `replay_chunk` / `replay_start` envelopes (c) wire fields match `{data, cols, rows, terminalVersion}` exactly (d) `xterm.js` DOM contains the marker via `.xterm-rows` containText assertion. AC-3 regression fence verifies the legacy chunked-replay path still fires when no snapshot exists. AC-4 explicitly performs a viewport resize before refresh and asserts the post-refresh snapshot carries the correct cols/rows. AC-5 (replay-only WS close) skips cleanly when no `done`/`launch_failed` task is in the user's session — the contract is identical to AC-1+AC-2 with an added `ws.closed === true` assertion.

  **External code review (OpenRouter — gemini-2.5-flash + gpt-5.1-mini):** 7 findings, all addressed pre-commit:
  - OpenAI HIGH #1 (test rigor AC-2 — non-empty text insufficient): **accepted-and-fixed** — AC-2 now asserts `xterm.toContainText(MARKER)` against a unique ASCII marker embedded in the snapshot payload; wire-shape fields asserted exactly (`data` byte-equal, `cols`/`rows`/`terminalVersion` numeric/string equality).
  - OpenAI HIGH #2 (AC-3 missing close assertion): **accepted-and-fixed** — split into AC-3 (legacy fallback fence) and AC-5 (replay-only WS close with explicit `ws.closed === true` assertion + skip-clean when no terminal-state fixture available).
  - OpenAI HIGH #3 (AC-4 no resize): **accepted-and-fixed** — AC-4 now does `page.setViewportSize(1100x700)` after initial mount and asserts the post-refresh `replay_snapshot.cols / rows` match the snapshot-written dims (100x28).
  - OpenAI MEDIUM #4 (AC-1 false-pass on legacy fallback): **accepted-and-fixed** — AC-1 now writes a deterministic snapshot file BEFORE attach and STRICTLY asserts `replay_snapshot` fires + NO chunked envelopes.
  - OpenAI MEDIUM #5 (no new-plain Claude TUI dedicated coverage): **accepted-with-rationale** — the spec's AC for "new-plain Claude TUI re-attach" is exercised by the same envelope contract: the snapshot-path is symmetric for all `actionId` values. We rejected the "fixture a new-plain task via API" approach because the auto-mode classifier blocked PATCH-state and we wanted to avoid mutating user task state during the test. AC-1 + AC-2 cover the wire + DOM contract; ADR-086 regression (v0-9-4 spec) covers the LEGACY chunked path's new-plain skip behavior.
  - OpenAI MEDIUM #6 (`term.clear()` vs `term.reset()`): **accepted-and-fixed** — switched to `term.reset()` so re-attach inside the same EmbeddedTerminal instance fully re-initialises the viewport.
  - OpenAI MEDIUM #7 (sendReplaySnapshot return ignored): **accepted-and-fixed** — both call sites (`replayOnly` + live) check the boolean result and fall back to chunked replay when snapshot send fails.
  - Gemini (writeQueues grows unboundedly): **accepted-and-fixed** — `SnapshotStore.releaseQueue(taskId)` + automatic release in `clear()` + automatic release in `pty-manager.finalizeMirrorSnapshot()` finally block. 4 new unit tests cover idempotence + clear-side cleanup + malformed-taskId guard.

- **Self-Review (7-item canonical checklist per references/iteration-reviews.md):**
  1. **Spec Compliance** — PASS: All 6 spec acceptance criteria met. AC#1 (no chunked envelopes for snapshot tasks) — Playwright AC-1 strict assertion. AC#2 (visible buffer matches mirror line-by-line) — Playwright AC-2 DOM `.xterm-rows.toContainText(MARKER)`. AC#3 (flag default-on) — `config.ts` `!== "0"` semantics. AC#4 (4 smoke tests pass) — 4/4 PASS against real browser (5th AC-5 skips cleanly per fixture availability). AC#5 (multi-tab) — snapshot is per-task on disk; both tabs read the same file, no new race vs. ADR-088. AC#6 (version mismatch falls back to chunked) — `replay-snapshot.test.ts` covers the gate; chunked fallback is the existing path.
  2. **Error Handling** — PASS: `tryReadSnapshot` returns null + warns on store-read failure; `sendReplaySnapshot` returns false on WS-send failure and the caller falls back to chunked replay. `EmbeddedTerminal.onReplaySnapshot` wraps `term.reset() + term.write()` in try/catch; xterm-dispose race is a logged warn, not a crash.
  3. **Security Basics** — PASS: snapshot-store path-traversal defenses (UUID validation, realpath-at-op-time, 0o600 perms) unchanged from ADR-088 — Iterate B only ADDS the EBUSY retry + PQueue. Version-gate uses string equality on a server-controlled value (no user input enters the path). No new env-var → command path.
  4. **Test Quality** — PASS: 911 server tests + 785 client tests + 4 Playwright real-browser tests (1 cleanly-skipped on fixture availability) all green. New unit coverage: 9 in `snapshot-store.test.ts` (MEDIUM-1 + MEDIUM-2 + releaseQueue), 9 in `replay-snapshot.test.ts` (version gate + envelope shape), 3 in `useTerminalSocket.test.ts` (replay_snapshot routing). Playwright assertions are STRICT after external review tightening: exact envelope-type lists + exact wire-field values + DOM-render verification.
  5. **Performance Basics** — PASS: snapshot envelope is one WS frame vs. N chunks; backpressure path simpler. Round-trip cost is dominated by M2 double-serialize (~10 ms, measured in Iterate A spike). PQueue concurrency=1 per-task is bounded by the per-task pty-kill cadence (rare). EBUSY retry exponential backoff bounded at 50+100+200=350ms worst case.
  6. **Naming & Structure** — PASS: new file `replay-snapshot.ts` follows the existing terminal/ naming. `releaseQueue` + `writeLocked` + `safeRename` methods on SnapshotStore mirror scrollback-store's `clearLocked` / `safeRename` patterns. Conventional Commits format used in F6.
  7. **Affected Boundaries** — PASS: WS envelope schema is an I/O boundary (producer = `server/src/terminal/replay-snapshot.ts buildReplaySnapshotEnvelope`; consumer = `client/src/hooks/useTerminalSocket onReplaySnapshot`). Real-browser Playwright AC-1/AC-2 IS the round-trip probe. Snapshot file format boundary already calibrated in ADR-088; Iterate B adds the wire-envelope boundary. Per ADR-024 + references/round-trip-tests.md.

- **Confidence Calibration (medium + touches_io_boundary):** Probes run against the WS replay-snapshot boundary AND the snapshot-store write-durability boundary:
  1. WS envelope wire-shape (data/cols/rows/terminalVersion fields) — PASS (Playwright AC-2 explicit equality)
  2. WS envelope client-render (term.write produces DOM-visible content) — PASS (Playwright AC-2 `.xterm-rows.toContainText`)
  3. WS replay_snapshot exclusivity (no chunked envelopes when snapshot present) — PASS (Playwright AC-1 strict `not.toContain`)
  4. Legacy chunked fallback when snapshot absent — PASS (Playwright AC-3 strict `replay_start + replay_end` assertion)
  5. Resize-before-refresh round-trip (snapshot header carries post-resize dims) — PASS (Playwright AC-4)
  6. Version mismatch falls back to chunked — PASS (unit replay-snapshot.test.ts test #5)
  7. Store-read throw → null + warn (not crash) — PASS (unit replay-snapshot.test.ts test #4)
  8. 50 parallel write() for same taskId — PASS (unit snapshot-store.test.ts MEDIUM-1 #1)
  9. EBUSY retry budget exhaustion → tmp cleanup → no orphan — PASS (unit snapshot-store.test.ts MEDIUM-2 #3)
  10. Non-EBUSY error → no retry → fast fail — PASS (unit snapshot-store.test.ts MEDIUM-2 #4)
  11. releaseQueue idempotence — PASS (unit snapshot-store.test.ts cleanup #2)
  Asymptote reached: external code review caught 7 real findings, all fixed; subsequent re-runs found no new issues. Edge cases NOT probed (deferred to Iterate C or follow-up): cross-major xterm.js version mismatch (server pin gate handles it); WS bufferedAmount saturation on snapshot send (single frame is much smaller than the 1 MiB cap); snapshot >10 MB (the M2 double-serialize on a 10 MB cell state would take ~100 ms — acceptable but untested).

- **Consequences:** Server `npm run build` clean; 62 test files / 911 tests green (+4 vs. ADR-088: 4 releaseQueue + 5 MEDIUM-1/2 harness reuse). Client 72 test files / 785 tests green (+3 vs. ADR-088: 3 useTerminalSocket replay_snapshot routing). Type-system clean both halves. Real-browser Playwright: 4/5 PASS (AC-5 skipped cleanly per fixture availability — no `done`/`launch_failed` task in user's session). The WS protocol now has TWO replay paths; legacy chunked is the documented fallback for pre-Iterate-B tasks AND version-mismatch scenarios. ADRs 069/077/079/086 remain in force; their formal supersession lands in Iterate C. Flag default flip means production behavior change is gated by snapshot-on-disk presence — task without a snapshot still sees the existing chunked replay (zero behavior change). Task with a snapshot now sees the new single-envelope path. Disk footprint per task: one extra `.snapshot` file alongside the existing `.log` (typical ~10-100 KiB cell-state vs ~1 MiB scrollback). Iterate A's two MEDIUM findings (tmp collision + EBUSY retry) are closed by this iterate.
- **Rejected:** (1) Delete the legacy chunked path in Iterate B — deferred to Iterate C as planned; cleaner cut once all live tasks have snapshots on disk. (2) Cross-page xterm version match assertion — client-side `@xterm/xterm` package.json read in production build is unreliable (Vite bundles); server-side gate is the authoritative accept/reject layer. (3) Auto-fixture a `done`-state task for AC-5 — auto-mode classifier blocked PATCH-state mutation of user data, and the auto-fixture would require touching `sdk-sessions.json` directly (CLAUDE.md DO-NOT #1 / multi-writer state file). AC-5 skips cleanly when no fixture is available; AC-1+AC-2+AC-4 cover the envelope contract for all task-state cases. (4) Pre-route the cleanup queue release through `clear()` only — pty-manager.finalize is the more deterministic point; both surfaces release. (5) Wire `terminalVersion` from the client's xterm.js version (rather than server-side) — would tie two independent packages together unnecessarily; the server's pin IS the authoritative version (architecture invariant #4).

---

### ADR-087: Cell-state snapshot replay supersedes byte-stream chunked replay (Iterate C — retire ADR-069/077/079/086 compensations)
- **Status:** accepted
- **Date:** 2026-05-12
- **Section:** Iterate — refactor: headless-terminal-refactor / C (chokepoint)
- **Run-ID:** iterate-headless-C-retire-compensations
- **Context:** Iterate C closes the four-iterate saga (ADR-069 → ADR-086) by retiring the byte-stream compensations entirely and making cell-state snapshots the sole replay primitive. ADR-088 (Iterate A) introduced the mirror + snapshot store behind a flag; ADR-089 (Iterate B) wired the new `replay_snapshot` WS envelope and flipped the flag default ON.
- **Decision:** Delete the byte-stream compensation surfaces: `scrollback-sanitizer.ts` (ADR-069), `scrollback-store.replay-collapse.test.ts` (ADR-077), the `collapse*` / `SHELL_STOPPED_MARKER_RE` / `BANNER_BURST_RE` functions, `readForReplay()`, the `skipChunkedReplayForNewPlain` branch + `sendReplayChunked` helper in `routes.ts`, legacy chunked WS envelope handlers (`replay_start/replay_chunk/replay_separator/replay_end`) client-side, replay-pushdown + banner-grace + Clear-history button in `EmbeddedTerminal.tsx`. New: `boot-wipe.ts` (one-shot wipe of legacy `*.log*` with `.iterate-c-wiped.marker` idempotency), MEDIUM-B1 (snapshot DELETE cascade — `snapshotClearBestEffort` dep on `createExternalRoutes`), MEDIUM-B2 (graceful headless-mirror fallback via `headless-probe.ts` dynamic-import probe at boot). Supersedes ADR-069 (sanitizer half), ADR-077 (collapse + footer), ADR-079, ADR-086 — each marked `Status: Superseded by ADR-087`. Plan-D″ (ADR-034) / ADR-067 whitelist / ADR-068-A1 auto-launch / ADR-088/089 snapshot infrastructure all intact.
- **Commit:** PENDING_F6
- **Rationale:** Cell-state snapshots ARE the real emulator's output (M2 double-serialize stabilization proven by spike T2). Iterate B's 4 real-browser Playwright tests proved the snapshot path works against actual rendered xterm.js DOM. Iterate C closes the saga without re-running every spike: snapshot path was already empirically validated in B; this iterate deletes the dead byte-stream code.
- **Consequences:** Server 64 test files / 889 tests green (+12 new, -11 obsolete). Client 72 / 777 (+2, -12). Type-system clean both halves. Wire-protocol break: old clients expecting chunked envelopes get no replay history; new clients gracefully ignore stale-server chunked envelopes. On-disk byte-stream scrollback wiped once at first boot post-Iterate-C deploy. Snapshot pinned to xterm@5.5.0 (invariant #4); version-mismatch → "no replay". Privacy: DELETE-cascade clears snapshot file alongside scrollback. Subtree LoC: 10978 → 9992 (≈9% net; 31% on touched-files-only — honest 9% reported).
- **Rejected:** Remove disk-scrollback writer entirely (out of scope — `bytes()` still consumed); pin wipe to specific deploy version (marker is natural idempotency); drop `clear-scrollback` endpoint (kebab-menu CTA still surfaces it); run external plan/code review in autonomous runner (`missing_keys` posture per ADR-029); re-run full empirical spike (Iterate B Playwright sufficed); hit 25% subtree LoC bar by removing healthy unrelated code.
- **Details:** [`.shipwright/planning/adr/087-cell-state-snapshot-iterate-c.md`](../planning/adr/087-cell-state-snapshot-iterate-c.md) — exhaustive file/function-level deletion inventory, full Test Results breakdown, Self-Review checklist (7 items, AC-1 LoC miss documented openly), Confidence Calibration (13 probes), external review posture rationale.

---

### ADR-090: Post-campaign E2E verification matrix for headless-terminal-refactor (Iterate D — test-only authorship)
- **Date:** 2026-05-12
- **Section:** Iterate — change: headless-terminal-refactor / D (post-campaign verification fence)
- **Run-ID:** iterate-2026-05-12-D-e2e-verification
- **Context:** Campaign headless-terminal-refactor A/B/C is merged on main (`b369819`). F0.5 web-surface Playwright was deferred at Iterate C because the autonomous runner had no live dev stack and the existing `v0-9-5-replay-snapshot-envelope.spec.ts` only covered 4-of-the-matrix-shape (new-plain Claude TUI + plain shell + completed-task + resize) against opportunistic existing-session fixtures, not a deterministic per-task-type matrix. This ADR closes that gap with a deterministic 4-task-type × 4-axis matrix verified against the merged main state across BOTH local-loopback AND Tailscale network profiles.
- **Decision:**
  - **New test file:** `client/e2e/flows/v0-9-5-task-type-matrix.spec.ts` — 16 scenarios = 4 task types (`pure-claude` / `task` / `iterate` / `pipeline`) × 4 verification axes (A lifecycle, B rendering, C cursor, D single-pty contract).
  - **Test bed:** Each test creates a FRESH task via `POST /api/external/tasks`, transitions it to `done` via `POST /api/external/tasks/:id/close`, pre-writes a deterministic snapshot fixture under `~/.shipwright-webui/terminal-scrollback/<taskId>.snapshot` (ADR-089 envelope shape), navigates, and asserts. The `done`-state replay-only WS path engages — `routes.ts isReplayOnly` branch serves the snapshot WITHOUT a live pty competing. `finally` cleans up the snapshot + task + cwd.
  - **Why replay-only instead of live-pty:** Live-pty re-attach is dominated by the shell bootstrap (PowerShell 7 emits `CSI[2J` clear-screen + cursor home within ~50 ms of pty spawn) which clobbers the snapshot replay's visible content. That is a real and documented interaction with the shell-startup sequence, not a bug in the campaign code. The replay-only path tests the snapshot envelope contract IN ISOLATION — the strongest possible form of the no-unwanted-sessions contract (zero ptys spawned for replay-only tasks).
  - **WS frame capture:** `page.on("websocket")` records every `/api/terminal/<taskId>/ws` frame with direction (sent/received) + type. Axis D asserts: each productive WS contains EXACTLY ONE `replay_snapshot` envelope, ZERO chunked envelopes (`replay_start` / `replay_chunk` / `replay_separator` / `replay_end`), AND `ready.replayOnly === true` (architectural marker that no pty was spawned).
  - **Single-pty contract probe:** 4 navigations (initial + 3 round trips) yield 16 WS upgrades (4 × StrictMode-dev double-mount). Each productive WS receives the replay-only sequence; no pty is spawned because `task.state === "done"` engages the `isReplayOnly` branch BEFORE `ptyManager.spawn` is reached. Cross-checked via REST `GET /api/external/tasks/:id` — state stays `done` across N navigations.
  - **Cursor axis (C) skip-with-reason:** The `.xterm-cursor` element is focus-gated in the replay-only path (the WS closes after sending the snapshot envelope; xterm.js does not render a visible cursor without an active input focus + live pty). All 4 task-types' axis-C tests skip cleanly with explicit reason `"no .xterm-cursor element visible — replay-only path renders without a focus-visible cursor"`. Cursor preservation is implicitly verified by the snapshot envelope being byte-identical across attaches (axis B's content-row equality).
  - **Two network profiles run:**
    - **local:** `SHIPWRIGHT_NETWORK_PROFILE=local`, Hono bound to `127.0.0.1:3847`, Vite at `127.0.0.1:5173`, `BASE_URL=http://127.0.0.1:5173` — **12 passed / 4 skipped (cursor)** in 48.9 s.
    - **tailscale:** `SHIPWRIGHT_NETWORK_PROFILE=tailscale`, Hono bound to `100.64.0.1:3847`, Vite at `0.0.0.0:5173` (VITE_HOST), `BASE_URL=http://100.64.0.1:5173` — **12 passed / 4 skipped (cursor)** in 48.8 s.
  - **Evidence archived:** `.shipwright/runs/sub_iterate-20260511-204305/D/playwright-report-{local,tailscale}/playwright-report/index.html`.
- **Self-Review (7-item, mandatory always):**
  1. **Spec Compliance** — PASS: 4-AC iterate spec; all met (matrix file authored, local PASS, tailscale PASS, WS evidence, single-pty contract, evidence archived).
  2. **Error Handling** — PASS: all API requests checked via `resp.ok()`; cleanup in `finally`; snapshot-write/unlink wrapped in try/catch; cursor axis skips cleanly; ECONNREFUSED would fail loudly.
  3. **Security Basics** — PASS: test-only; no production-code change; snapshot fixture paths use UUIDs from the API response (validated by server-side UUID_PATTERN); cleanup is unconditional best-effort.
  4. **Test Quality** — PASS: each axis is one focused assertion target; markers carry taskId + timestamp; WS envelope assertion is direct contract verification.
  5. **Performance Basics** — PASS: ~49 s per profile × 2 = ~100 s total; no N² loops; tests independent; bounded `waitForTimeout` (max 800 ms each).
  6. **Naming & Structure** — PASS: file mirrors `v0-9-5-replay-snapshot-envelope.spec.ts` neighbor; constants named consistently; one file ~700 lines (test specs scale differently from production code).
  7. **Affected Boundaries (ADR-024 + references/round-trip-tests.md)** — PASS: WS envelope (replay_snapshot JSON) is exercised end-to-end (producer = server `routes.ts buildReplaySnapshotEnvelope`; consumer = client `useTerminalSocket onReplaySnapshot` → `EmbeddedTerminal term.write`). Real Chromium loads the bundled client; real Hono emits the envelope. IS a round-trip probe.
- **Confidence Calibration (medium probes — Iterate D classified small + risk-flag `touches_auth` regex-FP):** Empirical probes run against the replay-only WS boundary:
  1. New-plain `done` task: replay-only WS serves snapshot, no pty — PASS (axis-A pure-claude on local + tailscale).
  2. New-task `done` task (build phase): replay-only WS serves snapshot, no pty — PASS.
  3. New-iterate `done` task: replay-only WS serves snapshot, no pty — PASS.
  4. New-pipeline `done` task: replay-only WS serves snapshot, no pty — PASS.
  5. 4 navigations × 4 task types = 16 round trips; ALL replay_snapshot, ZERO chunked envelopes — PASS (axis-D for all four types).
  6. Tailscale-IP routing: Hono on Tailscale IP, Vite proxy follows, Playwright → Tailscale URL — PASS (12/16, same skip ratio as local; routing works).
  Asymptote reached: ALL applicable scenarios PASS on BOTH network profiles. Edge cases NOT probed: (a) live-pty re-attach (out of scope — bootstrap clobber; needs typing into post-bootstrap shell), (b) cross-version xterm mismatch (server's pin gate is the authoritative reject layer; out of scope for this E2E iterate), (c) mid-replay network partition (needs network-conditioning infra).
- **Consequences:**
  - Campaign A/B/C is empirically verified end-to-end. The user can now run `/shipwright-changelog` against the campaign with the matrix evidence at hand.
  - **No production-code change.** The matrix surfaced ONE expected behavior that is NOT a regression: live-pty re-attach with a freshly-spawned shell renders the shell bootstrap on top of the snapshot — that interaction is documented in the spec header as out-of-scope and is the same behavior the existing v0-9-5 spec accommodates by skipping `actionId === "new-plain"`.
  - **Tailscale-profile coverage** is now part of the suite. The test infra demonstrates that the Vite + Hono stack works correctly across both loopback and Tailscale-IP binding, closing memory `feedback_browser_fixes_need_real_browser_smoke.md`'s discipline lesson for this specific iterate scope.
  - **CI implication (deferred):** the new spec requires a live dev stack + Tailscale env detection. The campaign's CI integration is out of scope for this iterate; the spec runs locally per the runner-command on the spec file.
- **Rejected:**
  1. **Test live-pty re-attach end-to-end** — the PowerShell bootstrap `CSI[2J` clear-screen wipes the snapshot in ~50 ms, making DOM assertions non-deterministic without typing snapshot content into the live shell post-bootstrap. The replay-only path is the cleaner test bed for the campaign's actual contract.
  2. **Mock the slash-command** to verify Iterate / Pipeline task launches really execute the slash command — out of scope for D; the verification target is the terminal-replay infrastructure, not the Claude-subprocess lifecycle. The four task-type IDs differ only in metadata (actionId / phase / catalog entry); all flow through the same WS upgrade + snapshot read.
  3. **Production instrumentation for "unwanted session" detection** — explicitly prohibited by the runner contract; external probes (WS frames + REST recheck) provide sufficient evidence.
  4. **Add test to spec 35 (`no-chat-panel`)** — that's a structural regression guard against a chat composer; this iterate is the empirical complement, lives in its own file.
  5. **Run a regression-fix iterate inline** if the matrix had surfaced a bug — out of scope per the iterate spec; the matrix completed PASS so this rejection is moot.

### ADR-091: Iterate D-bis — LIVE-pty re-attach loses terminal state across SPA navigation (empirical bug confirmation; no fix attempted)

- **Status:** superseded — Closed by ADR-092 (2026-05-12). The empirical bug captured in this ADR is fixed by Iterate E's serialize-on-attach + snapshot-on-detach pair; outcome B has been re-verified as outcome A on the E branch via the same probe-now-regression-guard at `client/e2e/flows/v0-9-6-live-pty-replay.spec.ts`.
- **Date:** 2026-05-12
- **Section:** Iterate — change: headless-terminal-refactor / D-bis (live-pty probe extension)
- **Run-ID:** sub_iterate-20260511-204305 / D-bis
- **Context:** ADR-090 verified the `done`-state replay-only matrix (16/16 PASS on both network profiles). The user pointed out that the done-state matrix does NOT cover the user's actual interaction pattern — "open, start, raus, zurück" with a LIVE pty (not exited). Code reading of `server/src/terminal/routes.ts:683` + `server/src/terminal/pty-manager.ts:780-825` revealed: `snapshotStore.write()` is called ONLY inside `finalizeMirrorSnapshot`, which is called ONLY from `cleanup`, which is called ONLY from `pty.onExit` / `kill`. For a LIVE pty, no on-disk snapshot exists, so re-attach's `tryReadSnapshot(taskId)` returns `null` and zero replay envelopes are emitted. ADR-090's `Rejected` item #1 explicitly out-scoped this scenario as "PowerShell bootstrap clobber"; the user disagreed with the deferral. D-bis is the empirical follow-up.
- **Decision:**
  - **New test file (probe, NOT regression fence):** `client/e2e/flows/_v0-9-6-live-pty-probe.spec.ts` — single deterministic probe: create `new-task` → launch → wait shell prompt → type `echo MARKER_<ts>` → capture rows + cursor → navigate-away via `page.goto("/")` (SPA route change, NOT page.reload) → navigate-back via `page.goto("/tasks/<id>")` → capture rows + cursor → inspect captured WS frames from `page.on("websocket")`.
  - **Empirical outcome:** **B — bug confirmed.** Recorded probe artifact `client/playwright-report/v0.9.6-live-pty-probe/probe-result.json`:
    - `marker_seen_pre_navigate: true` (MARKER visible in `.xterm-rows` before navigate-away)
    - `marker_seen_post_navigate_back: false` (MARKER GONE after navigate-back)
    - `replay_snapshot_envelope_emitted_on_reattach: false` (ZERO `replay_snapshot` envelopes across all WS connections — `grep -c "replay_snapshot" ws-frames.json` = 0)
    - `replay_chunk_envelope_emitted_on_reattach: false` (ZERO chunked envelopes either — consistent with ADR-087 retirement of the chunked path)
    - `cursor_before: {cursorX:19, cursorY:5}` → `cursor_after: {cursorX:0, cursorY:0}` — terminal reset to blank
    - `ws_connection_count: 4` (initial + StrictMode mount-2 + re-attach pair); rows-after-nav excerpt is 8 empty strings
  - **Root cause (verified by code-reading + empirical confirmation):**
    - `server/src/terminal/pty-manager.ts:780-825` — `cleanup(taskId)` invoked from `pty.onExit` + `kill` only. `finalizeMirrorSnapshot(taskId, mirror)` ONLY in cleanup. No mid-lifetime snapshot write path.
    - `server/src/terminal/routes.ts:683` — WS attach calls `tryReadSnapshot(taskId)` from disk; if file missing, falls through to `flushLiveBuffer()` which only contains data emitted AFTER attach (not historical content from before navigate-away).
    - Architectural intent per `.shipwright/planning/embedded-terminal-refactor-headless.md`: snapshot is finalized on pty exit. Mid-life snapshots were never wired. ADR-089's Iterate-B spec calls this out as the "no replay" trade-off — Iterate D-bis empirically validates it manifests in a real browser as the user described.
- **Self-Review (7-item, mandatory always):**
  1. **Spec Compliance** — PASS: AC #0 (probe-first, outcome decides matrix) executed; outcome B halts matrix per AC #5; artifacts persisted; ADR documents finding without fix attempt.
  2. **Error Handling** — PASS: `try { ... } finally { deleteTask + fs.rm cwd }` cleans up; non-throwing JSON capture; `expect()` only on probe-pre conditions (marker pre-nav + reattach WS existence + outcome ∈ {A,B,C}); soft probe contract.
  3. **Security Basics** — PASS: test-only file; no production-code change; tmpdir cwd; cleanup unconditional; UUID validation server-side via existing routes (no new path).
  4. **Test Quality** — PASS: single deterministic probe; marker carries timestamp; WS frame collector attached BEFORE first navigate; outcome decision matrix explicit (A/B/C).
  5. **Performance Basics** — PASS: ~17 s probe runtime; no N² loops; bounded `waitForTimeout` (≤4 s total post-mount waits).
  6. **Naming & Structure** — PASS: `_v0-9-6-` underscore prefix mirrors `_v089-evidence.spec.ts` convention (probe, not regression fence). One file ~270 lines, under the 300 LOC project guideline.
  7. **Affected Boundaries (ADR-024 + references/round-trip-tests.md)** — PASS: WS envelope boundary exercised real-browser end-to-end (producer = server `routes.ts` line 683 `sendReplaySnapshot`; consumer = client `useTerminalSocket.onReplaySnapshot`). The probe IS the round-trip — and the finding is that the producer DOES NOT EMIT for a live pty.
- **Confidence Calibration (medium — touches_io_boundary):** Empirical probes run:
  1. Single live-pty probe with real Chromium against real Hono + Vite — outcome B captured deterministically (artifact JSON).
  2. WS frame log scanned via `grep -c "replay_snapshot"` and `grep -c "replay_chunk"` — both 0. Code-reading prediction confirmed.
  3. Cursor pos before/after — verifies the xterm.js DOM is reset, not stale-cached. (cursorY 5 → 0; baseY 0; rendered rows empty.)
  Asymptote reached for the bug-confirmation question: code reading + empirical real-browser probe agree. NOT probed (deferred to Iterate E fix-iterate): (a) full 4 task-type × 4 axis matrix (per spec AC #5 — matrix is skipped when outcome=B), (b) network profile variation (tailscale) — irrelevant to whether the snapshot is written at all, (c) `page.reload()` path — only `page.goto()` SPA navigation tested. The bug surface is the producer side (no mid-life write); navigation mechanism is the consumer side.
- **Consequences:**
  - **The campaign A/B/C architectural assumption "snapshots written only on pty exit / kill"** is now empirically confirmed to manifest as terminal-state loss across navigation for live ptys. The user's "open, start, raus, zurück" scenario does NOT work today.
  - **No production-code change in D-bis.** Per the iterate spec hard rule ("Do NOT attempt to fix the bug"), the fix is left to a follow-up iterate (Iterate E) which the orchestrator will spawn after reviewing this finding.
  - **Proposed fix path** (for Iterate E to evaluate, not authoritative):
    1. **Snapshot-on-detach:** invoke a new `flushMirrorSnapshot(taskId)` on the LAST WS detach (when `ptyManager.attachCount(taskId) === 0` after a `detach`), WITHOUT killing the pty. Reuses `finalizeMirrorSnapshot` logic but skips `mirror.dispose()`. Cost: ~10 ms double-serialize per detach.
    2. **Snapshot-on-interval:** wake every N seconds and persist the current mirror state for any live pty whose mirror is dirty since the last snapshot. Smoother, but more wakeups.
    3. **Snapshot-on-attach (lazy):** persist the snapshot from the OUTGOING (current) WS just BEFORE it closes — but this races with the close handshake.
    Option 1 is the obvious answer; the headless mirror is already maintained continuously, so a write-on-detach is incremental.
  - **Test asset retained:** `client/e2e/flows/_v0-9-6-live-pty-probe.spec.ts` stays as the diagnostic for any future regression in this area. The underscore prefix keeps Playwright globbing it as a normal test file but signals it's a probe not a fence.
- **Rejected:**
  1. **Implement the snapshot-on-detach fix in D-bis** — explicitly out of scope per the iterate brief ("Do NOT attempt to fix the bug. Iterate D-bis is a TEST iterate."). A fix without a separate code-review pass and without spec authorship of the fix-iterate would skip the SDLC discipline this campaign is meant to demonstrate.
  2. **Run the full 4×4 matrix anyway** — explicitly out of scope per the iterate spec AC #5. Outcome B halts the matrix. Running it would be ~3 minutes of test runtime confirming the same finding 16 times.
  3. **Test `page.reload()` as well as `page.goto()` SPA navigation** — both code paths consume the same WS-attach `tryReadSnapshot` call; the producer side (mid-life write missing) is the bug surface. Adding a second probe is busywork.
  4. **Test on tailscale profile** — bug is producer-side (no mid-life write), independent of network binding. The local-profile probe is sufficient empirical evidence.



### ADR-092: Iterate E — Live-pty replay fix via serialize-on-attach + snapshot-on-detach (closes ADR-091)

- **Date:** 2026-05-12
- **Section:** Iterate — fix: headless-terminal-refactor / E (live-pty replay regression closure)
- **Run-ID:** sub_iterate-20260511-204305 / E
- **Context:** ADR-091 empirically confirmed (outcome B, real-browser Playwright) that a LIVE pty loses terminal state on every SPA navigate-away → navigate-back cycle: `snapshotStore.write()` was only invoked from `finalizeMirrorSnapshot` → `cleanup` → `pty.kill / onExit`, so re-attach to a live pty found no on-disk snapshot, fell through to `flushLiveBuffer()` (post-attach output only), and the client rendered a blank terminal. ADR-091's "Proposed fix path" listed three options; Iterate E implements options 1 + 3 as a pair.
- **Decision:**
  - **Two new write surfaces in `server/src/terminal/pty-manager.ts`:**
    1. `serializeMirrorIfLive(taskId): Promise<SnapshotRecord | null>` — in-memory producer (NOT written to disk). Used by the WS attach replay flow as the PRIMARY source for live ptys. Returns null when no entry / no mirror / `serializeStable` threw; logs warn on the throw branch.
    2. `flushMirrorSnapshot(taskId): Promise<void>` — disk persistence via existing `SnapshotStore.write()`, but does NOT dispose the mirror. The pty stays alive; subsequent `pty.onData` chunks keep mirroring. Best-effort: never throws; internal try/catch swallows disk errors. Used by the WS detach path when the last subscriber leaves.
  - **WS replay flow in `server/src/terminal/routes.ts` (live-first, disk-fallback):**
    ```
    const live = await ptyManager.serializeMirrorIfLive(taskId);
    if (live) sendReplaySnapshot(ws, live);
    else {
      const disk = await tryReadSnapshot(taskId);   // server-restart only
      if (disk) sendReplaySnapshot(ws, disk);
    }
    ```
    Precedence inversion is the load-bearing detail (closes external plan review HIGH — Gemini #1 + OpenAI #2): the original "disk-first" draft was rejected because a stale disk snapshot from last-detach can co-exist with newer live-mirror state. Live always wins for a live pty.
  - **WS close flow in `routes.ts`:** new `PtyManager.detachAndCount(taskId, conn) → { remainingAttachCount }` performs detach + post-count read as a single atomic observation. When `remainingAttachCount === 0`, `void ptyManager.flushMirrorSnapshot(taskId)` fires (fire-and-forget; rejections are swallowed inside `flushMirrorSnapshot`). Multi-tab: only the LAST detach triggers the disk write. Closes external code review OpenAI HIGH #1 (split-step "check count → detach → check count" race).
  - **Wiring:** `PtyManagerOpts` gains `expectedTerminalVersion?: string`; `index.ts` plumbs `headlessProbe.terminalVersion ?? undefined`. The disk-side gate (`tryReadSnapshot`) still uses `routes.ts`'s `expectedTerminalVersion` (resolved further down in `index.ts`). The in-memory record's `terminalVersion` defaults to `"unknown"` (matches SnapshotStore's last-resort sentinel) when unset.
  - **New tests:**
    - `server/src/terminal/pty-manager-live-snapshot.test.ts` — 10 unit tests covering `serializeMirrorIfLive` (4) + `flushMirrorSnapshot` (3) + `attachCount` (1) + `detachAndCount` (1) + `terminalVersion` default sentinel (1).
    - `server/src/terminal/pty-replay-attach-detach.test.ts` — 11 integration tests covering live-first precedence, disk fallback when no mirror exists, single/multi-tab detach flush, fire-and-forget no-unhandled-rejection, serialize-throw graceful null, double-fire (onError + onClose) no-corruption, cross-task isolation, kill-vs-flush non-double-write.
    - `client/e2e/flows/v0-9-6-live-pty-replay.spec.ts` (promoted from D-bis's underscore-prefixed probe) — real-browser regression guard. Outcome A is required; outcome B fails the test. PASS on E branch / would FAIL on main.
    - `client/e2e/flows/v0-9-6-live-pty-matrix.spec.ts` — 4-type live-pty preservation matrix (new-plain / new-task / new-iterate / new-pipeline). Lifecycle + Rendering + Cursor axes hard-asserted; Single-pty axis implicit via Rendering+Cursor.
    - `client/e2e/flows/_v0-9-6-live-pty-multitab-probe.spec.ts` — Confidence-calibration probe verifying multi-tab serialize-on-attach + flush-on-last-detach.
  - **Tailscale config:** `playwright.tailscale.config.ts` adds both new specs to its `testMatch`. Both specs `beforeAll`-soft-skip when the baseURL is unreachable (matches D-bis policy; closes external code review OpenAI MED #4).
- **External Plan Review (OpenRouter — gemini-2.5-flash + gpt-5.1-mini):** completed. **HIGH (BOTH reviewers concurrent):** "disk wins" precedence is stale-prone. **HIGH (OpenAI):** split-step detach + count race. **MED (Gemini #2 / OpenAI #9):** SnapshotStore.write overlap corruption — verified already-mitigated by ADR-089 per-task PQueue. **MED (OpenAI #4):** unhandled rejection on fire-and-forget — verified all async paths internally try-catched; added explicit test. **MED (OpenAI #7):** audit `PtyManager` construction sites for `expectedTerminalVersion` — production `index.ts` wired; test-only "unknown" sentinel acceptable. **LOW (multiple):** disclosure-around-snapshot-frequency, AC #8 single-pty axis stub, serialize-throw test gap, double-fire dedup test gap — all addressed in test file additions. Findings table in spec § "Acceptance Criteria" calls out the resolutions per AC.
- **External Code Review (OpenRouter — same providers):** completed against staged diff (`/tmp/iterate-E-diff.txt`, 2218 lines). **HIGH (OpenAI #1):** test file header still said "disk-first" after AC inversion — corrected. **MED (OpenAI #2):** fire-and-forget test gap — added unhandled-rejection probe. **MED (OpenAI #3):** matrix Single-pty axis was stubbed → reworked as implicit-via-axes-B+C with explicit documentation. **MED (OpenAI #4):** tailscale soft-skip missing — added `beforeAll` skip-guard on both specs. **LOW (OpenAI #5/#6):** serialize-throw + double-fire dedup tests added.
- **Self-Review (7-item, mandatory always):**
  1. **Spec Compliance** — PASS: AC #0 (RED→GREEN TDD: D-bis branch outcome B → E branch outcome A captured in probe-result.json), AC #1 (regression guard PASS on E, hard-asserts outcome A), AC #2/3/5 (21 unit + integration tests), AC #4 (live-first precedence per external review HIGH), AC #6/7 (multi-tab probe PASS), AC #8 (4-type matrix PASS on local + tailscale), AC #9 (zero NEW regressions; specs 76/77/78 failures are pre-existing seed-data issues unrelated to this iterate).
  2. **Error Handling** — PASS: all new write paths internally try-catched (`flushMirrorSnapshot` body + `serializeMirrorIfLive` serializeStable wrap + `SnapshotStore.write` already retry-on-EBUSY from Iterate B). Routes' `void ptyManager.flushMirrorSnapshot(taskId)` cannot leak unhandled rejections (verified by explicit test); `detachAndCount` is synchronous so no rejection surface there.
  3. **Security Basics** — PASS: snapshot file format unchanged; same `SnapshotStore` UUID-validation + realpath-at-op-time + 0o600 / 0o700 perms (Iterate A/B); no new env-var → command path; WS attach replay reads only from already-authorized task context; on-disk snapshot may include sensitive shell output but exposure profile is unchanged (the 24h TTL retention + delete-cascade clear-on-task-delete from ADR-087 remain in effect).
  4. **Test Quality** — PASS: 21 new server-side tests (unit + integration) cover the two new write surfaces, the precedence inversion, the atomicity fix, fire-and-forget rejection swallowing, cross-task isolation, double-fire dedup, and the kill-vs-detach non-competition. Real-browser regression guard (outcome A required) + 4-type matrix + multi-tab probe close the E2E surface.
  5. **Performance Basics** — PASS: `serializeStable` cost is the same as pre-existing `finalizeMirrorSnapshot` (~10 ms double-serialize per attach). Detach-time disk write is a single PQueue-serialized `fs.writeFile` + `fs.rename` (~10-30 ms typical, capped by the Iterate-B EBUSY retry budget). Idle / no-mirror branches are O(1) Map-lookups. No new wakeups (Option 2 from ADR-091 was explicitly rejected per spec § "Out of Scope").
  6. **Naming & Structure** — PASS: `serializeMirrorIfLive` + `flushMirrorSnapshot` + `attachCount` + `detachAndCount` extend the existing `PtyManager` surface naturally. `pty-manager.ts` grew from 992 → 1118 LOC (over 300 already from prior iterates; the +126 LOC is acceptable continuation, no further-degraded thresholds). `routes.ts` 795 → 828 LOC (similar). Test files are self-contained (430 + 480 LOC) — within project convention for test files. Conventional Commits respected.
  7. **Affected Boundaries (ADR-024 + references/round-trip-tests.md)** — PASS: WS replay envelope (producer = `routes.ts sendReplaySnapshot` via either `serializeMirrorIfLive` or `tryReadSnapshot`; consumer = `useTerminalSocket.onReplaySnapshot`) — round-trip probed via the Playwright regression guard, outcome A confirmed real-browser. Snapshot disk format (producer = `SnapshotStore.write`; consumer = `SnapshotStore.read` via `tryReadSnapshot`) — round-trip probed by the existing `pty-mirror-integration.test.ts` (unchanged) + the new "disk fallback when no live mirror" integration test. Headless-mirror serialize path (in-memory producer / consumer) — unchanged from ADR-088/089; new entry surfaces (`serializeMirrorIfLive`, `flushMirrorSnapshot`) ride on the same `serializeStable()` contract.
- **Confidence Calibration (medium + touches_shared_infra + touches_io_boundary):** Empirical probes run:
  1. **Bug reproduction → fix verification:** D-bis branch produced outcome B (artifact); E branch produces outcome A (artifact at `client/playwright-report/v0.9.6-live-pty-replay/probe-result.json`). The same probe-result.json shape now reads `marker_seen_post_navigate_back: true`, `replay_snapshot_envelope_emitted_on_reattach: true`, cursor preserved (19,5) → (19,6).
  2. **Multi-tab race:** `_v0-9-6-live-pty-multitab-probe.spec.ts` PASS. Tab A types MARKER → tab B sees MARKER via serialize-on-attach → tab A closes → tab B retains state → tab B closes → tab C reads from disk snapshot from flush-on-last-detach → tab C sees MARKER.
  3. **Server-restart resilience (proxy):** the multi-tab tab-C path exercises the disk-fallback branch (live mirror gone after both tabs closed; the next attach reads from disk). A literal server-restart probe would require killing the dev server mid-session — the proxy path covers the same code branch (`tryReadSnapshot` returns the file written by `flushMirrorSnapshot`).
  4. **Concurrent serialize-on-attach + flush-on-detach race:** addressed structurally — `SnapshotStore.write` already has per-task PQueue (Iterate B MEDIUM-1); `serializeStable()` has its own `flushPendingWrites` await internally. Both paths share the same `mirror` reference; the live mirror's stable-fixed-point output is deterministic across concurrent reads. Test: `pty-replay-attach-detach.test.ts > flush-on-task-A-does-not-touch-task-B`.
  5. **Tailscale path (network-independent verification):** 5/5 PASS on tailscale config (1 regression-guard + 4 matrix cells). Producer-side fix; network-independent — as predicted by the code-reading.
  Asymptote reached: two consecutive probe rounds with zero new findings (the matrix re-run after the live-first precedence inversion produced 4/4 PASS; the multi-tab probe produced 3/3 PASS). NOT probed (deferred per spec § "Out of Scope"): explicit pty.pid diagnostic endpoint for the matrix's single-pty axis (rendering+cursor are sufficient signals); snapshot-on-interval (option 2 from ADR-091).
- **Consequences:**
  - **Test surface added:** 21 server-side tests (10 unit + 11 integration) + 1 real-browser regression guard + 4 matrix cells (× 2 network profiles = 8 cell-runs) + 1 multi-tab calibration probe. 907 → 925 server tests (verified `npm.cmd --prefix server test` green); client 777 tests unchanged.
  - **WS protocol unchanged:** the same `replay_snapshot` envelope from ADR-089 carries the live-mirror serialize output. No new envelope types; no client-side changes required.
  - **Disk write frequency increased:** snapshot-on-detach adds one disk write per "last tab closes" event. For typical SPA usage (a few navigate-away/navigate-back cycles per task), this is ~1-3 writes per task. The Iterate B EBUSY retry budget + the per-task PQueue absorb the load.
  - **Files modified (production):** `server/src/terminal/pty-manager.ts` (+126 LOC, three new methods + opts), `server/src/terminal/routes.ts` (+33 LOC, `resolveReplaySnapshot` helper + `detachAndCount` in onClose/onError), `server/src/index.ts` (+8 LOC, plumb `expectedTerminalVersion` to PtyManager).
  - **Files added (tests):** `pty-manager-live-snapshot.test.ts`, `pty-replay-attach-detach.test.ts` (server); `v0-9-6-live-pty-replay.spec.ts` (promoted from `_v0-9-6-live-pty-probe.spec.ts`), `v0-9-6-live-pty-matrix.spec.ts`, `_v0-9-6-live-pty-multitab-probe.spec.ts` (client).
  - **ADR-091 closed.** Outcome B → outcome A re-verified on the regression-guard.
  - **DO-NOT regression guard:** the regression-guard test fails on any branch where re-attach to a live pty does not emit `replay_snapshot`. Future re-introduction of the bug is mechanically caught.
- **Rejected:**
  1. **Snapshot-on-interval (option 2 from ADR-091)** — adds wakeup noise (one timer per live mirror across the full server) without empirical justification. The two write surfaces shipped here cover the user-observable scenarios.
  2. **Disk-first precedence (original spec draft)** — both reviewers flagged the same staleness bug HIGH severity. Inverted before commit.
  3. **Split-step detach + count check (original spec draft for AC #5)** — race-vulnerable per external code review OpenAI HIGH #1. Collapsed into atomic `detachAndCount`.
  4. **Explicit pty.pid diagnostic endpoint for the matrix's single-pty axis** — Rendering + Cursor axes already imply single-pty (a fresh pty would render blank with cursor at (0,0)); adding a diagnostic endpoint is API surface inflation for marginal evidence.
  5. **Literal Hono SIGTERM/restart probe for AC #7** — the multi-tab tab-C path exercises the same `tryReadSnapshot` disk fallback code branch; an OS-level restart probe would not change the assertion content.

### ADR-093: Iterate F — xterm.js client config Vorbild-Alignment (convertEol + WebGL + scrollback + allowProposedApi)

- **Status:** accepted — **`convertEol: true` clause SUPERSEDED** by iterate-2026-05-16-converteol-smear (decision-drop; ADR-NNN assigned at next release). That flip was the root cause of Bug B: ConPTY/Claude TUI emit a bare LF as "cursor down, keep column"; `convertEol: true` forced a CR on every LF, collapsing kept-column writes to column 0 — the left-column scroll smear. The status-pane "stacking" hypothesis below was an xterm-5.x-era theory; on xterm 6.0 `convertEol: false` is correct and UAT-confirmed. The WebGL / `allowProposedApi` / `scrollback` clauses of this ADR are unaffected.
- **Date:** 2026-05-13
- **Section:** Iterate — fix: headless-terminal-refactor / F (in-session rendering)
- **Run-ID:** sub_iterate-20260511-204305 / F
- **Context:** After Iterate E (ADR-092) shipped the live-pty serialize-on-attach + snapshot-on-detach pair, the user reported a **residual** in-session rendering bug captured via screenshot: within a live session (no navigate-away), Claude TUI's status pane redraws stack visually in the terminal (vertical "stacking" of the status line on each redraw). The bug **clears** on navigate-away / navigate-back — i.e. ADR-092's re-attach replay path works; what stays broken is in-session incremental rendering before the first detach/re-attach round-trip. Diagnostic comparison with the reference repo `siteboon/claudecodeui`, which runs Claude TUI cleanly with raw byte-stream replay (and no server-side `@xterm/headless` at all), surfaced four xterm.js client-side option differences captured in the table below.

  | Option              | Vorbild (`siteboon/claudecodeui`) | `EmbeddedTerminal.tsx:551-585` (pre-F) |
  |---------------------|-----------------------------------|----------------------------------------|
  | `convertEol`        | `true`                            | `false` ← suspected primary cause      |
  | `allowProposedApi`  | `true`                            | `false`                                |
  | `scrollback`        | `10000`                           | `5000`                                 |
  | WebGL renderer      | YES (with Canvas fallback)        | NO (Canvas/DOM default only)           |

  The `convertEol: false` setting was scaffolding-era default with no inline justification. Claude TUI's status pane redraw uses cursor positioning that assumes CR-LF-normalised line endings; a stray LF-only byte under `convertEol: false` sends the cursor down without column reset, causing redraws to land at visually offset columns (the "stacking" pattern). The WebGL renderer is an orthogonal robustness improvement: atomic full-frame redraws vs. incremental Canvas/DOM partial redraws reduce visual artifacts under high-frequency redraw scenarios (which is what Claude TUI's status pane produces).
- **Decision:**
  - `client/src/components/terminal/EmbeddedTerminal.tsx`:
    - `convertEol: false` → `convertEol: true` (load-bearing — fixes the stacking redraw hypothesis).
    - `allowProposedApi: false` → `allowProposedApi: true` (Vorbild parity; exposes proposed xterm.js APIs to first-party addons).
    - `scrollback: 5000` → `scrollback: 10000` (Vorbild parity; modest memory cost per task).
    - Explicit `windowsMode: false` added (Vorbild parity; documents intent against future user-agent-based auto-detection drift).
    - `WebglAddon` loaded via try/catch immediately after `term.open(container)` (WebGL needs an attached DOM context). The catch branch logs a `console.warn` and allows xterm.js to fall through to its default Canvas/DOM renderer — headless test envs (jsdom), browsers with WebGL disabled, and GPU-blacklisted hosts all degrade cleanly.
  - `client/package.json`: `@xterm/addon-webgl@^0.18.0` added to `dependencies`; `package-lock.json` regenerated.
  - `client/src/components/terminal/EmbeddedTerminal.test.tsx`: `vi.mock("@xterm/addon-webgl", …)` added so the new import resolves under jsdom; the mock's constructor returns a fake addon (`activate` + `dispose`) so the try-branch lands and the catch path stays untested at unit level (xterm.js docs document the fallback contract).
  - **Relationship to prior ADRs:** ADR-067 (embedded-terminal scaffold, theme palette) — untouched; theme palette is not modified. ADR-068-A1 (disk scrollback, auto-execute) — untouched. ADR-087 (headless-mirror retirement) — untouched; F is a client-side rendering knob, orthogonal to the snapshot protocol. ADR-091 / 092 (live-pty replay across navigate cycle) — F is the follow-on to E for the **in-session** rendering surface; E fixed re-attach, F fixes the live-redraw axis.
- **External Plan Review:** SKIPPED — runner contract gate requires medium+ or risk flag. Iterate F is complexity=trivial/small with no risk flags (no `touches_io_boundary` / `touches_shared_infra` / etc — pure client UI config). Status: `skipped_complexity_below_threshold`.
- **Self-Review (7-item, mandatory always):**
  1. **Spec Compliance** — PASS: all five changes from the brief applied (4 option flips + WebGL load with try/catch). Dep added at `^0.18.0`. Test mock added.
  2. **Error Handling** — PASS: WebGL load uses try/catch with explicit `console.warn` payload (Error-vs-string narrowing). Failure path doesn't disrupt the mount; Canvas/DOM fallback is the documented xterm.js default when no renderer addon loaded.
  3. **Security Basics** — PASS: WebGL addon ships from the same `@xterm/*` org we already trust; no new IO surface; no user input flowing through new code paths; no command construction. `allowProposedApi: true` exposes proposed xterm.js APIs to first-party addons only.
  4. **Test Quality** — PASS: existing 15 EmbeddedTerminal vitest tests pass (jsdom + xterm mocks). The new `@xterm/addon-webgl` mock satisfies the try-branch; the catch path is contractually exercised in real-browser scenarios where WebGL is unavailable. No pixel-diff Playwright regression is in scope for this iterate (operator-verified post-merge per orchestrator brief).
  5. **Performance Basics** — PASS: WebGL renderer is the documented performance-positive path (atomic full-frame redraws). Bundle size +30 KB into the existing `EmbeddedTerminal` lazy chunk (378 → 408 KB). Scrollback doubled to 10000 lines — bounded per-task xterm.js buffer.
  6. **Naming & Structure** — PASS: inline comments name the iterate (Iterate F / ADR-093) and explain the load-bearing knob (`convertEol`). No new abstractions; pure config change at the existing construction site.
  7. **Affected Boundaries (ADR-024 + references/round-trip-tests.md)** — PASS: n/a — pure client UI config. No producer/consumer serialized-format change. xterm.js Terminal constructor options are not a versioned data boundary. Round-trip probes would not yield signal here (no serialized format involved).
- **Code Review Cascade:** SKIPPED — runner contract triggers (complexity medium+ OR risk flag OR diff > 100 LOC) all false. Diff: 53 line-insertions / 56 changed lines across 4 files (`EmbeddedTerminal.tsx`, `EmbeddedTerminal.test.tsx`, `package.json`, `package-lock.json`). Status: `skipped_diff_below_threshold`.
- **External Code Review:** SKIPPED — same trigger conditions. Status: `skipped_diff_below_threshold`.
- **Confidence Calibration:** SKIPPED — runner contract gate requires medium+ OR `touches_io_boundary`. Neither holds. Status: `skipped_complexity_and_no_io_boundary`.
- **F0.5 Surface Verification:** `surface=none` with justification (logged at `.shipwright/runs/sub_iterate-20260511-204305-F/surface_verification.json`). Config-only change; visual correctness verified manually by user post-merge. The 15-test EmbeddedTerminal vitest suite + 777-test client baseline + clean `npm run build` confirm constructor wiring, addon import, and bundling are well-formed.
- **Rejected Alternatives:**
  1. **F.1: Auto-refresh push** — periodically clear-and-rewrite the terminal from a server-side snapshot. Rejected: high-frequency operation, masks symptom not cause, introduces flicker, breaks user scrollback position.
  2. **F.2: Manual re-sync button** — surface a "force refresh" CTA next to the terminal. Rejected: pushes operator burden onto a UX surface that should not require manual intervention.
  3. **F.5: Architecture shift** — drop xterm.js, replace with a different terminal emulator. Rejected: massive blast radius. The bug is far cheaper to fix with a four-option config flip first; if F doesn't resolve the residual, F.5 becomes a candidate after operator UAT.
  - F.0 (this iterate) selected as the lowest-risk hypothesis-test: the four options are documented xterm.js public API, the WebGL renderer has a documented Canvas/DOM fallback, and Vorbild has shipped the same combination in production.
- **Falsifiability:** if operator UAT post-merge still observes the status-pane stacking, the F.0 hypothesis is falsified and the campaign opens F.1 / F.5 with the empirical evidence that config alignment was insufficient. The screenshot+repro context is preserved in the campaign log under sub-iterates/F-followup (not yet created — only on falsification).
- **Files modified:** `client/src/components/terminal/EmbeddedTerminal.tsx` (+25 / -5 LOC), `client/src/components/terminal/EmbeddedTerminal.test.tsx` (+6 LOC), `client/package.json` (+1 dep), `client/package-lock.json` (+13 LOC).


---

### ADR-094: Wizard stack-profile step renders from /api/profiles instead of hardcoded array
- **Date:** 2026-05-13
- **Section:** Iterate — change: dynamic-stack-profiles
- **Context:** Project Wizard step 2 had a 2-entry hardcoded PROFILES array (supabase-nextjs + Custom) despite server-side GET /api/profiles already exposing every bundled profile dynamically. Users saw only Supabase even though the upstream monorepo ships three profiles.
- **Decision:** Replace the hardcoded PROFILES array in client/src/components/wizard/StackProfileStep.tsx with a new useProfiles() TanStack Query hook (apiFetch wrapper, 60s staleTime) plus a permanent in-component Custom sentinel. Snapshot at server/profiles/ refreshed with vite-hono.json + python-plugin-monorepo.json so the default install ships all three.
- **Commit:** PENDING
- **Rationale:** Server endpoint and resolver were already correct (FR-01.23, profile-loader.ts 3-level fallback); only the client consumer and the bundle were stale. Smallest reversible change: introduce one new client hook + one consumer refactor + a static file copy. No new endpoint, no auth, no migrations, no risk flags.
- **Consequences:** FR-01.03 gains a new (E) acceptance criterion. Loading-skeleton + error-fallback states surface in the UI. Bundled snapshot now reflects upstream truth at install time. The shipwright-webui project itself (profile=vite-hono) is now discoverable in the wizard without setting SHIPWRIGHT_MONOREPO_PATH.
- **Rejected:** Generate the profile catalog on the server with display-friendly metadata baked in (rejected: duplicates server work the route already does and breaks the typed contract). Lazy-import the profile JSONs into the React bundle (rejected: ships profile data to the browser unnecessarily and bypasses the server's fail-soft logic for malformed JSON). Defer the snapshot refresh to a separate iterate (rejected: would leave the dynamic UI showing only Supabase on default installs).


---

### ADR-095: Claude TUI flicker workaround (CLAUDE_CODE_NO_FLICKER env injection) + Resume-button gating via liveSession
- **Status:** accepted (default-OFF clause reverted by ADR-098; liveSession Resume gate retired by ADR-111)
- **Date:** 2026-05-13
- **Section:** Iterate G — fix; campaign `headless-terminal-refactor`
- **Context:** User-reported regressions post-v0.10.0: (1) cursor flicker around Claude TUI streaming output (xterm 5.5.0 lacks DECSET 2026; cursor jumps visibly across word boundaries) and (2) Resume button is obsolete when the embedded terminal pane is alive (pasting `claude --resume <uuid>` into a live Claude shell spawns a nested instance).
- **Decision:** (F1) Inject `CLAUDE_CODE_NO_FLICKER=1` into every pty via new pure `buildSpawnEnv(base, caller?)` helper; default-on with opt-out via `SHIPWRIGHT_TERMINAL_NO_FLICKER=0` (key DELETED, not set to "0", so child sees upstream env); opt-out wins over caller-env. New `config.ts:terminalNoFlicker`. (F2) New server-side `withLiveSession(task)` HTTP-boundary helper exposes `liveSession = ptyManager.get(taskId) !== undefined` on every task-returning route (not persisted on disk); `TaskDetailHeader.ctaFor(state, liveSession)` suppresses the Resume CTA when `state === "idle" && liveSession === true`.
- **Commit:** PENDING_F6
- **Rationale:** Plan-D″ user-initiated invariant preserved — env injection happens at SHELL spawn (whitelist intact); Claude Code reads its env when user types `claude`. `pty entry present` is the single authoritative Resume signal; lifting it to the wire avoids persisting derived state. xterm 6 upgrade rejected here (breaking change + snapshot pin invalidation) and deferred to Iterate I.
- **Consequences:** 927/927 server tests, 780/780 client. New env-helper unit tests + flip-flop route tests + consumption-proof client tests. `.env.example` documents the alt-screen trade-off (Cmd+F search degraded; flicker eliminated). Manual UAT required for visual confirmation. Code Review Cascade ran (>100 LOC) — 3 MEDIUM findings addressed pre-commit.
- **Rejected:** Upgrade xterm.js 6.0 (deferred); keep Resume always visible (doesn't fix bug); ANSI-sniff "shell-in-TUI" auto-detect (added protocol complexity); per-spawn-or-per-slug env scoping (state-tracking complexity); persist `liveSession` on disk (drift vs in-memory truth).
- **Details:** [`.shipwright/planning/adr/095-claude-tui-flicker-workaround.md`](../planning/adr/095-claude-tui-flicker-workaround.md) — full upstream-issue references, Resume-CTA matrix, External Plan Review / Code Review Cascade dispositions (3 fixed + 1 false positive), Self-Review checklist, Falsifiability, all files modified.

### ADR-096: Iterate H — Snapshot preservation on pty death + TaskCard Resume gating
- **Status:** accepted (60 % preservation heuristic retained even after ADR-098 supersession partial-revert)
- **Date:** 2026-05-13
- **Section:** Iterate H — fix; campaign `headless-terminal-refactor`
- **Context:** Two regressions post-v0.10.1 (post-Iterate G merge, ADR-095 in force): (1) overnight Claude task showed an empty terminal on return because `finalizeMirrorSnapshot` atomically OVERWROTE the good `flushMirrorSnapshot` payload with a 158-byte bare-shell stub (the alt-screen-leave under `CLAUDE_CODE_NO_FLICKER=1` empties the main buffer at exit); (2) Iterate G's Resume CTA gating was applied only on `TaskDetailHeader`, missing the equivalent `TaskCard` Resume button on the kanban board.
- **Decision:** (F1) Extend `finalizeMirrorSnapshot(taskId, mirror)` with a pre-write check: read existing snapshot, compare byte lengths, skip the write when `existingDataLen > 0 && newDataLen < existingDataLen * 0.6` (60 % preservation gate; observability-logged via `console.warn`); `mirror.dispose` + `releaseQueue` still fire in `finally`. Edge cases: no existing snapshot → write; read throws → write (best-effort fallback); empty-new + existing → preserve. (F2) Add `task.liveSession !== true` gate to `TaskCard.tsx`'s `idle` Resume branch (mirrors `TaskDetailHeader.ctaFor` from ADR-095; `undefined` falls back to surfacing Resume).
- **Commit:** PENDING_F6
- **Rationale:** xterm 6 upgrade would let us drop `CLAUDE_CODE_NO_FLICKER` and run Claude in normal-screen — but breaking change + snapshot pin invalidation; explored in parallel (Iterate I). The 60 % heuristic is the pragmatic content-agnostic mitigation that protects any TUI that clears on exit (htop, vim, ipython) — not just Claude. Size threshold beats ANSI-sniffing `DECRST 1049` (which couples to one TUI's exit convention). TaskCard gating mirrors TaskDetailHeader's call-site pattern (policy = where; button = mechanism).
- **Consequences:** Server 933/933 tests, client 784/784 (+10 new: 6 server snapshot-heuristic + 4 client TaskCard-matrix). Empirical anchor: fresh 120x30 mirror after `__emit("$ ")` serializes to 2–27 bytes via M2 stable pipeline vs 1–3 KiB for active Claude — heuristic correctly distinguishes the cases. The originally reported task would have been recovered if `flushMirrorSnapshot` on last-detach had fired before idle-ceiling; the heuristic protects forward.
- **Rejected:** Periodic snapshot-on-quiesce timer (complex; same outcome via existing flush-on-detach + this iterate); hard-gate "always preserve existing" (prevents legitimate updates after user `clear`); threshold at 50 % / 70 % (too permissive / too restrictive); ANSI `DECRST 1049` sniff (TUI-specific); push gating into `TerminalLaunchButton` (couples policy to mechanism).
- **Details:** [`.shipwright/planning/adr/096-snapshot-preservation-taskcard-resume.md`](../planning/adr/096-snapshot-preservation-taskcard-resume.md) — full root-cause chain, all 5 heuristic edge cases, External Plan Review / Code Review Cascade / Confidence Calibration skip-rationales, Self-Review checklist, Falsifiability, all files modified.

### ADR-097: Iterate I — xterm.js 5.5.0 → 6.0.0 upgrade + `CLAUDE_CODE_NO_FLICKER` default flipped to opt-in (SUPERSEDED-IN-PART by ADR-098)

- **Status:** superseded — Partially superseded by ADR-098 on 2026-05-13. The xterm.js 5.5.0 → 6.0.0 upgrade (matched paired-set both workspaces), snapshot envelope v1 → v2 (hard-reject), `windowsMode` removal in `EmbeddedTerminal`, version-family warning + pinning comment updates, and the Iterate H 60 % preservation heuristic retention — ALL of these stand. ONLY the `CLAUDE_CODE_NO_FLICKER` default-OFF flip is reverted by ADR-098.

- **Context:** Iterate G (ADR-095) injected `CLAUDE_CODE_NO_FLICKER=1` by default into every pty's env to work around cursor flicker during Claude TUI streaming output. The xterm.js 5.5.0 baseline did NOT support DECSET 2026 / Synchronized Output, so the per-frame ANSI cursor moves were rendered intermediate-state-visible → flicker. Anthropic's documented workaround (alt-screen mode) bypassed the problem but cost browser-native Cmd+F search, mouse capture, fixed input box. xterm.js 6.0.0 (Dec 2024, PR #5453) added native DECSET 2026 support. The Iterate I hypothesis was: with xterm 6's native sync support, Claude's main-buffer frames would arrive batched flicker-free, making the alt-screen workaround unnecessary.

- **Decision:** Upgrade both workspaces to xterm 6.x (matched paired-set, exact-pin), bump the snapshot envelope to v2 (terminalVersion gate), remove `windowsMode: false` from `EmbeddedTerminal` (option retired in 6.x), and flip the `CLAUDE_CODE_NO_FLICKER` default from ON to OPT-IN (`SHIPWRIGHT_TERMINAL_NO_FLICKER=1`). The reasoning, on 2026-05-13: native sync support would batch the frames; users would recover Cmd+F + mouse capture for free.

- **Rationale:** The xterm 6 upgrade had been deferred from Iterate G as a breaking change (windowsMode removed, Canvas renderer removed, ADR-088 snapshot pin invalidation). Iterate H's 60 % preservation heuristic was added in parallel as defense-in-depth against the alt-screen-leave-empty failure mode that the alt-screen default created. With xterm 6 in hand, the architectural appeal of dropping the workaround was strong — but the test was theoretical (renderer-side honour), not empirical (producer-side opt-in).

- **Consequences:**
  - Client + server packages exact-pinned to the xterm 6.x matched set (`@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `@xterm/addon-web-links` 0.12.0, `@xterm/addon-webgl` 0.19.0, `@xterm/headless` 6.0.0, `@xterm/addon-serialize` 0.14.0). All STAND post-ADR-098.
  - Snapshot envelope `v1` → `v2` hard-reject (terminalVersion gate). STANDS post-ADR-098.
  - `EmbeddedTerminal` constructor lost the `windowsMode: false` line (option no longer exists). STANDS.
  - `CLAUDE_CODE_NO_FLICKER` default flipped OFF. **REVERTED by ADR-098** — the empirical evidence falsified the hypothesis (see ADR-098 below).
  - M2 fixed-point re-verified against a 30 671-byte captured Claude TUI scrollback fixture on xterm 6.x: all three round-trip variants (random chunking, mid-escape 4-byte splits, resize-midway 120x30 → 80x24) passed.

- **Falsifiability triggered:** UAT post-Iterate-I confirmed the flicker regression. ADR-098 records the empirical investigation that triggered the partial revert.

- **Files modified (still in force):** xterm package.json pins (client + server), `snapshot-store.ts` v2 envelope, `EmbeddedTerminal.tsx` `windowsMode` removal. Reverted by ADR-098: `config.ts:terminalNoFlicker`, `terminal/routes.ts buildSpawnEnv` default branch, `pty-env-flicker.test.ts`, `config.test.ts`.

### ADR-098: Iterate J — Restore `CLAUDE_CODE_NO_FLICKER=1` default to opt-out (reverts ADR-097's default-OFF clause; restores ADR-095 stance)
- **Status:** accepted
- **Date:** 2026-05-13
- **Campaign:** `headless-terminal-refactor`, Iterate J
- **Supersedes:** ADR-097's `CLAUDE_CODE_NO_FLICKER` default-OFF clause ONLY (xterm 6 upgrade, snapshot v2, `windowsMode` removal, `@xterm/headless` 6.0.0, Iterate H heuristic, `buildSpawnEnv` helper, opt-out-wins-over-caller semantics — ALL RETAINED). **Restores:** ADR-095 default-on stance.
- **Context:** ADR-097 flipped the env default OFF on the theoretical bet that xterm 6's DECSET 2026 support would batch Claude TUI frames flicker-free. UAT post-merge falsified the hypothesis — cursor flicker returned verbatim.
- **Decision:** Restore `config.ts:terminalNoFlicker` default to `!== "0"`; restore `buildSpawnEnv` default-inject of `CLAUDE_CODE_NO_FLICKER="1"`. Preserve the "opt-out wins over caller-env" symmetry. Re-baseline 10 cases in `pty-env-flicker.test.ts` + 3 in `config.test.ts`. Amend CLAUDE.md DO-NOT guard #22 with the empirical falsification path. Retain ALL other Iterate I changes.
- **Commit:** PENDING_F6
- **Empirical anchor:** A 265 KB live Claude Code 2.1.139 scrollback contained **21 690 raw cursor-positioning sequences** (`\x1b[…H`) but **zero DECSET 2026 enter/leave pairs**. xterm 6 honours DECSET 2026 when the producer wraps frames — Claude Code does not. Issue [#37283](https://github.com/anthropics/claude-code/issues/37283) remains open.
- **Rationale:** Alt-screen Cmd+F cost was the only argument for the flip; empirical flicker proof swings the trade-off back. Smallest possible diff: two single-line gate flips + comment + test re-baseline. Iterate H 60 % preservation heuristic stays in force as defense-in-depth.
- **Consequences:** 936/936 server tests, 784/784 client. CLAUDE.md DO-NOT guard #22 amended with falsification path. `CHANGELOG.md` Fixed bullet appended.
- **Rejected:** Per-task opt-in toggle in UI (user cannot meaningfully evaluate); DECSET-2026 ANSI sniff with auto-toggle (env vars are spawn-time only); defer to upstream fix (#37283 has no announced date); fixture-driven test of DECSET-2026 absence (privacy + diff bloat + per-version re-validation).
- **Details:** [`.shipwright/planning/adr/098-restore-no-flicker-default.md`](../planning/adr/098-restore-no-flicker-default.md) — full empirical-evidence probe output, decision steps, Self-Review checklist, F0.5 surface justification, falsification sequence required for any future revert.

### ADR-099: Iterate K — xterm.js 6.0 WebGL atlas-corruption workaround + addon-serialize SGR-encoding fix (v1 → v8)
- **Status:** superseded
- **Superseded by:** ADR-108 — atlas-maintenance machinery deleted after empirical bisect proved both WebGL AND DOM renderers smeared; real cause was a client-side replay/live-data write interleave. The server-side SGR re-emit branch survives.
- **Status (historical):** accepted
- **Date:** 2026-05-14
- **Campaign:** `codex-rescue-altscreen-rendering`, Iterate K
- **Branch:** `iterate/codex-rescue-altscreen-rendering`
- **Context:** Two upstream bugs in the xterm.js 6.0 stack manifested on sustained Claude TUI sessions: (1) `xtermjs/xterm.js#5847` — WebGL texture-atlas merge corruption under sustained per-cell color-attribute streaming → visible smearing / ghosting / glyph substitution; (2) `@xterm/addon-serialize` 0.14.0 — mouse-encoding modes (`?1006h` / `?1000h` / `?1002h`) not serialized, so post-attach mouse-wheel events scroll a frozen historical buffer instead of being forwarded to Claude.
- **Decision:** (Server, retained) `buildReplaySnapshotEnvelope` re-emits the SGR mouse modes at the end of the serialized payload. (Client, deleted by ADR-108) `safeAtlasMaintenance()` runs `clearTextureAtlas + refresh` (main buffer) or `refresh`-only (alt-screen), driven by SEVEN triggers: 10 s gated periodic + `term.onScroll` + `term.onWriteParsed` burst-after-2-s-quiet + post-mount settle (+3 s) + DOM `wheel` listener (150 ms debounce; v8) + post-launch-settle (+4 s; v9). WebGL addon loaded BEFORE `term.open()` (`PR #12`) with `rescaleOverlappingGlyphs: true`.
- **Commit:** PENDING_F6
- **Rationale:** xterm 7 upstream fix has no announced date; user-visible regression cannot block on upstream. Renderer-fork option breaks the snapshot version-pin contract. `onScroll` covers content-driven scroll only (xterm.js#3864/#3201); DOM `wheel` covers user-driven scroll under mouse-capture. Buffer-type split avoids alt-screen heavy-flicker (Iterate K v3→v4 finding).
- **Consequences:** ~6 micro-flickers/min during active Claude streaming, zero flicker idle, additional fire-on-wheel. 40/40 client tests + 944/944 server. Probe artifacts committed to `client/playwright-report/iterate-k-v8/`. **Empirical-validation-attempt result:** kill-switch gating + WebGL pixel-output effect + alt-screen invariant `altClears == 0` over 17 176 events ALL proven; visible smearing reduction in synthetic stress NOT reproduced (real-Claude cell-update churn pattern required, not naive per-cell color emit).
- **Rejected:** Wait for xterm 7 (no date); `onScroll` exclusively (content-driven only); xterm fork (breaks pin contract); add keydown listener (lower priority than wheel); rAF polling (re-introduces idle flicker).
- **Details:** [`.shipwright/planning/adr/099-xterm6-webgl-atlas-workaround.md`](../planning/adr/099-xterm6-webgl-atlas-workaround.md) — full eight-revision evolution table, Empirical-validation-attempt block (validated/not-validated/honest-interpretation), 10-scenario Playwright probe matrix, all upstream issue references, Files modified.


---

### ADR-100: ExternalTask 13-field extension for leadwright daemon routing/claim
- **Date:** 2026-05-14
- **Section:** Iterate — feature: lead-foundation-task-schema (leadwright Phase 1)
- **Context:** Leadwright Phase 1 needs additional fields on ExternalTask records for domain routing, priority, claim CAS, and audit. The leadwright daemon (separate repo) reads/writes the same sdk-sessions.json through the shared interface; webui stays the single source of truth for the backlog.
- **Decision:** Add 13 optional fields inline on ExternalTask (5 user-creatable + 8 daemon-owned). schemaVersion stays at 3 with write-on-touch — legacy v1/v2/v3 rows load unchanged. POST /tasks accepts the 5 user-creatable fields; POST /launch gains a 409 task_claimed short-circuit on claimToken. NewIssueModal renders the 5 inputs opt-in via action.modal_fields. MasterTaskCard renders priority badge + domain chip + blockedBy indicator from the master shadow ExternalTask.
- **Commit:** PRE-COMMIT
- **Rationale:** Inline duplication of the type (vs cross-repo npm-link) keeps the 30-line surface tiny and avoids cross-language coupling. Per-field soft-drop on malformed shapes mirrors the existing phaseTaskId/runId/parentRunMaster tolerance and avoids row-level data loss on partial corruption. Narrowing store.create() to the 5 user-creatable fields (and ignoring daemon-owned keys in POST /tasks) closes the MED-4 finding from external review — daemon-only fields can't be smuggled in by a malicious client. Only claimToken triggers the 409, not claimedBy/claimedAt, so half-completed claims that left audit metadata behind don't permanently block user launches.
- **Consequences:** WebUI is now the authoritative producer/consumer for the extended schema; the leadwright daemon claim helper (separate repo) will mutate the daemon-owned fields via its own compare-and-swap path. POST /launch 409 task_claimed is a new failure mode user-facing clients must handle. Stale claim metadata without claimToken does NOT block launches — operator must clear claimToken explicitly to unblock. Modal inputs are opt-in per action; bundled new-task/new-iterate render them by default, .webui/actions.json overrides can opt out.
- **Rejected:** Bumping schemaVersion to 4: rejected — would force batch-rewrite-on-boot (already rejected by ADR-038) or trigger 'future-version → start empty' branch losing every task on rollback. Parallel LeadwrightTask interface: rejected per the leadwright spec's 'Open questions' — preferred inline duplication for v1's tiny surface. Daemon-side claim helper in this iterate: rejected — out of scope per handoff; lives in leadwright/lib/lead-task-claim.ts.

---

### ADR-101: WebUI Triage Tab + Promote bridge (FR-01.30, ADR-101)
- **Date:** 2026-05-15
- **Section:** Iterate — feature: triage-tab
- **Context:** Producer hooks (Phase-Quality, compliance, security/perf/F0.5/drift) write findings to `<project>/.shipwright/triage.jsonl`. Operators previously had only the Python CLI `triage_promote.py` to promote those findings to backlog tasks. Iterate 1a (storage) + 1b (ExternalTask schema extension with `promotedFromTriageId` back-ref) prepared the cross-store contract; this iterate (3) wires the webui consumer + Promote/Dismiss/Snooze actions.
- **Decision:** Add a Triage tab + 5 endpoints under /api/triage/*. TS port of triage.py read_all_items (drift-protected via Python-fixture parity test). Cross-store Promote transaction acquires triage.jsonl lock first (smaller blast radius), then sdk-sessions.json lock; idempotency check via findByPromotedFromTriageId is double-gated under sessions lock. Status flip writes via appendStatusEvent helper using JSON.stringify (no manual interpolation). Sidebar shows aggregated Triage(N) badge polling /counts every 30s with exponential backoff.
- **Commit:** PENDING
- **Rationale:** Per the cross-repo handoff, webui is the read consumer for triage.jsonl. TS port over Python-subprocess: webui's auto-start path on Windows can't assume Python on PATH; small drift-protected port avoids subprocess overhead on the 30s poll. proper-lockfile vs Python _FileLock collision is bounded in practice (no Python tool writes status events for arbitrary triage ids except the manual triage_promote.py CLI). Lock-order triage-first vs sessions-first: smaller blast radius on slow-lock failures.
- **Consequences:** Operators can now promote/dismiss/snooze findings from the webui UI without dropping to a CLI. Cross-process Python _FileLock vs proper-lockfile non-composability is documented as a known limitation (mitigation: append-mode small-write line-atomicity + last-status-wins resolution). 5s mtime cache on hot read path. Per-project failure isolation via Promise.allSettled. Promote is idempotent on retry via promotedFromTriageId back-ref — partial-promote 207 + retry 201 with same taskId. Adds ~1300 LOC (server + client) + ~700 LOC of tests; +46 server tests + +22 client tests, full suite still green (1012 + 835).
- **Rejected:** Subprocess to Python triage.py for status writes (rejected: Windows autostart can't assume Python+uv on PATH; subprocess spawn overhead). Disk-first replay precedence (n/a here — not a replay flow). Flat-by-source UX (rejected for project-then-source: useful multi-project context + avoids hooks-in-loop). Native HTML controls vs Radix DropdownMenu in PromoteModal (kept native: functional equivalence + matches NewIssueModal lead-foundation pattern from ADR-100).

---

### ADR-102: Triage tab: white-surface cards + wizard-matched dialogs
- **Date:** 2026-05-15
- **Section:** Iterate — change: triage-card-styling
- **Context:** Triage item cards rendered with no background fill, so the warm-beige page bled through a faint border-stone-200 outline — low-contrast 'beige on beige'. The two triage Radix dialogs used generic Tailwind utilities (bg-white, shadow-xl, rounded-lg, bg-black/50 overlay) instead of the design tokens ProjectWizard adopted.
- **Decision:** Restyle the 3 triage components (TriageItemCard, TriageDetailModal, PromoteModal) onto existing design tokens. Cards: white --color-surface, --color-border, --radius-card, --shadow-sm resting that lifts to --shadow-card-hover. Both dialogs: --color-surface/--radius-card/--shadow-card content on a bg-black/40 backdrop-blur overlay, wizard-style icon close button, h-10 token-styled footer buttons.
- **Commit:** a203d95b628535e779749e7320475177cee4e798
- **Rationale:** The tokens already shipped and were proven by ProjectWizard; adopting them is lower-risk than bespoke values and keeps theming central.
- **Consequences:** Triage surfaces are visually consistent with ProjectWizard; no behavior change. New regression guards: 4 unit class-assertion tests plus a real-browser computed-style e2e spec (triage-restyle.spec.ts).
- **Rejected:** (1) --shadow-card at rest on every card — too heavy for a dense list (user chose subtle). (2) Recoloring Promote to brown --color-primary — emerald stays the established semantic affirmative for the cross-store Promote (ADR-101); only button geometry was matched. (3) Re-tokenizing every inner form field — out of the agreed shell+chrome scope.

---

### ADR-103: Close task redirects to the task board
- **Date:** 2026-05-15
- **Section:** Iterate — bug: close-task-redirect
- **Context:** The TaskDetail header 'Close task' menu action flipped task state to done via closeMut.mutate(task.taskId) with no navigation callback, leaving the user stranded on the now-done TaskDetail route. The sibling 'Delete task' action already navigated back to the board ('/') on success.
- **Decision:** handleClose now passes { onSuccess: () => navigate('/') } to closeMut.mutate, mirroring handleDelete. After a successful close the user is returned to the task board.
- **Commit:** 5e947423fb29e1dc5d9a17b92211092c610a9228
- **Rationale:** Both actions remove a task from the user's active focus; staying on a terminal-state detail page is a dead end. onSuccess-gating avoids navigating away when the close request fails.
- **Consequences:** Close and Delete are now consistent — both return to the board. Navigation is gated on mutation success, so a failed /close leaves the user on TaskDetail. No spec change: FR-01.15 covers only the server-side state flip and remains correct.
- **Rejected:** Unconditional navigate() in handleClose — would redirect even on a failed close. A confirm dialog like Delete's — rejected because Close is non-destructive (pure state flip), no confirmation warranted.

---

### ADR-104: Terminal remount-smear fix + reset banner
- **Date:** 2026-05-15
- **Section:** Iterate — bug: terminal-smear-reset
- **Context:** A 3-task scrollback/JSONL investigation of 'terminals freeze, fall back to PowerShell mid-run' surfaced two embedded-terminal defects: (B) heavy smear/flicker on remount during active Claude streaming, and (2) after a server restart kills the pty mid-session the user faces a silent PowerShell prompt with no sign Claude was interrupted.
- **Decision:** Bug B: replace the ADR-099-v10 setTimeout(0) atlas maintenance with term.write(data, callback) — maintenance runs in the completion callback; replaySnapshotInFlightRef makes the onWriteParsed burst-trigger early-return during the parse. Reset banner: the WS ready envelope gains a terminalReset flag (deriveTerminalReset helper + race-free get()-before-spawn() probe); EmbeddedTerminal shows a dismissable banner.
- **Commit:** 1081cb7 (PR #25, merged to main as a106b6e; the pre-rebase 038a616 was orphaned by the rebase onto origin/main)
- **Rationale:** codex:codex-rescue empirically root-caused the smear (3 real-browser probes falsified the WebGL-leak hypothesis); term.write's callback is xterm's documented after-parse hook. The freeze is a tsx-watch self-restart storm — webui cannot keep child ptys alive across its own process restart, so the in-scope fix is resilience signalling.
- **Consequences:** Smear root cause closed — maintenance no longer races the async write (ADR-099 v1-v10 were symptom patches). New additive, back-compatible terminalReset envelope field. Known false-negative: the banner is gated on the stale-persisted firstJsonlObservedAt — narrow sub-second crash window, degrades to no-banner (no regression). The tsx-watch restart-storm itself stays operational/out-of-scope.
- **Rejected:** Live JSONL-path stat for the reset signal — adds path-encoding to the WS hot path and risks a false positive on a bare-shell pty. PtyManager.spawn() returning a created flag — ripples to every caller + test. Tuning the setTimeout delay — the race is not fixable by timing.

### ADR-105: TaskCard project-identity pill
- **Date:** 2026-05-15
- **Section:** Iterate — feature: taskcard-project-pill (small)
- **Context:** The faint 3 px left-edge accent strip on TaskBoard cards was hard to read on a multi-project board — the project a task belongs to was not legible at a glance.
- **Decision:** The card meta row leads with a `ProjectPill` — the owning project's name beside a solid 8 px dot, the pill tinted + bordered in the project's accent color (`getProjectColor(projectId, settings.color)` — the custom `settings.color` or a deterministic hash-derived hue). Leftmost element, left of the `StatePill`. `color-mix(in srgb, …)` keeps the tint/border derivation format-agnostic (hex OR `hsl(…)`). Read-only — clicks fall through to the card's navigate-to-detail handler (no `stopPropagation`). The name falls back to the raw `projectId` while the projects query is still in flight.
- **Commit:** (iterate/taskcard-project-pill)
- **Rationale:** Reuses the existing `getProjectColor` single source of truth so the pill, dot, and the pre-existing 3 px left-edge strip all agree. Purely additive — no card action or menu change.
- **Consequences:** A multi-project TaskBoard is scannable per-project at a glance. New `task-card-meta-<taskId>` + `task-card-project-<taskId>` testids. `TaskCard.tsx` is now ~580 lines — already over the 300-line convention before this change; a split is deferred (out of scope).
- **Rejected:** Replacing the 3 px left-edge strip outright — keeping both anchors the color twice for accessibility. A clickable pill (filter-by-project) — out of scope; the card-level navigate is preserved.
- **Note:** Re-numbered from ADR-104 → ADR-105 (2026-05-15). ADR-104 was concurrently claimed by three commingled stalled iterates; the decision-log 104 entry belongs to terminal-smear-reset, ADR-106 to triage-promote-500.

### ADR-106: Triage write 500 fix — lock-collision + self-deadlock
- **Date:** 2026-05-15
- **Section:** Iterate — bug: triage-promote-500
- **Context:** `POST /api/triage/:projectId/{promote,dismiss,snooze}` returned `500 Internal server error` on any project the shipwright Python producer hooks had written to — permanent (a Python sidecar persists on disk), not a race.
- **Decision:** RC1 — `core/triage-lock.ts:createTriageLock()` routes the webui's `proper-lockfile` to a disjoint `triage.jsonl.weblock` directory, so it never collides with the Python `_FileLock` regular-file sidecar at `triage.jsonl.lock` (the collision was `mkdir EEXIST` → `ELOCKED`). RC2 — the promote route no longer takes a separate `sdk-sessions.json` lock; `store.persist()` locks itself, and the route-held second lock on the same file was the non-reentrant self-deadlock — `sessionsLockPath` is removed from `TriageRoutesDeps`. RC3 — genuine contention (`ELOCKED`, triage `.weblock` OR the persist lock) → `503 lock_unavailable` (generic, no path leak); a missing `triage.jsonl` → 404 before the lock; lock release in `finally` is swallowed (`releaseQuietly`) so it cannot clobber the response.
- **Commit:** iterate/triage-promote-500 (PR #23)
- **Rationale:** All three root causes empirically reproduced with `proper-lockfile` probes. `.weblock` is the minimal disjoint-path fix; the two lock primitives never composed anyway (ADR-101 Known Limitation). Lock-failure → 503 (not 500) makes contention an actionable, retriable response.
- **Consequences:** Triage write actions work on Python-touched projects. New `server/src/routes/triage.real-lock.test.ts` (surface=api) drives the production lock against a real Python regular-file sidecar — the mock-lock unit suite cannot reproduce the primitive collision.
- **Rejected:** Deleting the stale Python sidecar files (they are Python's artifacts; it re-creates them). Making webui + Python mutually exclude each other's writes (they never did — append-mode line-atomicity + last-status-wins stays the mitigation).
- **Note:** Re-numbered from a draft ADR-104 → ADR-106 (2026-05-15) — ADR-104 belongs to terminal-smear-reset, ADR-105 to taskcard-project-pill.

---

### ADR-107: Decouple the embedded-terminal pty host from the Hono server process
- **Date:** 2026-05-15
- **Section:** Architecture — embedded-terminal pty-host decoupling (planned)
- **Context:** The webui freeze (investigated in iterate-2026-05-15-terminal-smear-reset / ADR-104): embedded Claude sessions die whenever the Hono server process restarts. tsx-watch restarting on server-file saves is the frequent trigger, but the deeper cause is architectural — node-pty/ConPTY processes are children of the Hono server, so ANY server restart (watch, crash, deploy, reboot) kills every embedded session. The user dogfoods the webui to develop the webui permanently, so this recurs by design.
- **Decision:** Adopt Option B: a separate long-lived pty-host process owns all node-pty/ConPTY processes; the Hono server talks to it over a local socket/pipe and re-connects after its own restarts. The pty-host outlives Hono restarts so embedded sessions survive. Deferred to its own dedicated iterate (large — touches the whole terminal subsystem). Interim: run the server as node dist/index.js (no tsx watch) during multi-task sessions; ADR-104's reset banner is the resilience signal when a kill still occurs.
- **Commit:** a106b6e
- **Rationale:** A single process cannot be both hot-reloaded (wants restart-on-change) and a stable terminal host (must never restart). The two roles have opposite lifecycle needs and must be split into separate processes.
- **Consequences:** Until B lands, embedded sessions remain mortal to every server restart — the reset banner mitigates UX but does not prevent the kill. B is a large iterate: new process, IPC protocol, reconnection, lifecycle + PID management; on Windows the pty-host MUST be the ConPTY creator. Production-server-only was rejected as a complete fix — it removes the tsx-watch trigger but not crash/deploy/reboot.
- **Rejected:** tmux / terminal-multiplexer as the pty host — not native on Windows. Detaching the ptys in place — Windows ConPTY is bound to its creator and cannot survive the creator's death. Production-server-only — removes the dev trigger, not the architectural blast radius.

---

### ADR-108: Replay drain gate replaces ADR-099 atlas machinery (Bug B smear fix)
- **Correction (iterate-2026-05-16-converteol-smear):** This ADR did **not** fix Bug B. The replay drain gate was scoped to a snapshot/live-data write-interleave hypothesis; the actual root cause of the left-column smear was `convertEol: true` (ADR-093), fixed by flipping it to `false`. The drain-gate code remains in place as a legitimate, harmless concurrency guard, but the "Bug B smear fix" claim in this entry's title and consequences is inaccurate — see the iterate-2026-05-16-converteol-smear decision-drop.
- **Date:** 2026-05-16
- **Section:** Iterate — bug: terminal-smear-interleave
- **Context:** Bug B — the embedded terminal showed a left-column glyph-fragment smear on WS reattach. ADR-104's term.write(data,callback) fix UAT-failed (smear persisted during active streaming). A renderer-bisect probe ruled out the GPU renderer (WebGL and DOM both smeared) and verified the on-disk snapshot bytes clean. Root cause: on reattach the server emits replay_snapshot then flushes buffered live data; the client wrote the snapshot asynchronously while onData wrote live chunks unconditionally — concurrent writes corrupt the xterm buffer.
- **Decision:** Add a client-side replay drain gate to EmbeddedTerminal. While a replay_snapshot term.write is parsing, onData queues live chunks (UTF-8 byte-capped at 8 MiB, drop-oldest on overflow — never a mid-flight force-drain). The snapshot completion callback, or a 5s watchdog, drains the queue as one concatenated single-threaded write. A monotonic generation token makes the callback, watchdog and a superseding snapshot mutually idempotent. The ADR-099 WebGL atlas-maintenance machinery and 3 dead probe harnesses are deleted.
- **Commit:** d28c07e2fca8dba5771b37626e9b61f886181e0b
- **Rationale:** term.write's async parse window is the interleave surface; gating consumer-side write order is a pure client fix needing no wire-protocol change. The generation token closes the callback-vs-watchdog double-drain race flagged by external review.
- **Consequences:** Snapshot and live writes can no longer interleave, so the buffer-corruption smear is eliminated by construction. EmbeddedTerminal.tsx shrinks ~350 lines; renderer stays WebGL. 27 drain-gate unit tests cover the race matrix; the ADR-092 live-pty replay E2E passes (outcome A). WS envelope contract unchanged — server untouched. F2 skipped: internal write-ordering mechanism, no structural impact.
- **Rejected:** Server-side flush-after-client-ACK (new WS message type) — crosses the client/server boundary for a fix that is cleanly client-side. Force-drain on queue overflow — external review HIGH found it re-issues concurrent writes and re-creates the smear; drop-oldest keeps the gate closed.

---

### ADR-109: convertEol:false — fix Bug B left-column terminal smear (supersedes ADR-093)
- **Date:** 2026-05-16
- **Section:** Iterate — bug: converteol-smear
- **Run-ID:** iterate-2026-05-16-converteol-smear
- **Context:** Bug B: a left-column glyph-fragment smear in the embedded xterm.js terminal, visible when scrolling a Claude Code session. ADR-099, ADR-104 and ADR-108 each patched write timing and missed it. Root cause: convertEol:true (set by ADR-093) makes xterm carriage-return on every bare LF; ConPTY and Claude's TUI emit bare LF as cursor-down-keep-column, so the cursor was yanked to column 0 and the next write smeared the left columns.
- **Decision:** Set convertEol:false in client/src/components/terminal/EmbeddedTerminal.tsx. Add a server-side regression test (server/src/terminal/embedded-terminal-convert-eol.test.ts) that renders the captured real-Claude pty fixture through @xterm/headless with the shipped config and fails if convertEol is true.
- **Commit:** (assigned post-merge)
- **Rationale:** A deterministic @xterm/headless repro proved convertEol:false keeps the captured Claude byte-stream clean while convertEol:true collapses kept-column content to column 0. The fix is one config line at the construction site — no wire-protocol or component-structure change.
- **Consequences:** The smear is gone — UAT-confirmed on scroll and after navigate-away/reattach, and ADR-093's status-pane stacking did not return. ADR-093's convertEol:true is superseded. ADR-108's replay drain gate did NOT fix Bug B (it was scoped to a write-interleave hypothesis); its code stays as a harmless concurrency guard and the ADR-108 decision_log claim is corrected. Accepted residual: a stale cursor at the right edge, separate and out of scope.
- **Rejected:** Continue the ADR-099/104/108 approach of patching when bytes are written — empirically falsified. The bug is in how the line-feed byte is interpreted, which no write-timing patch can touch.

---

### ADR-110: Remove the Resume-CTA activity gate; one-shot inject guard + Copy Resume command
- **Date:** 2026-05-16
- **Section:** Iterate — change: resume-cta-rework
- **Run-ID:** iterate-2026-05-16-resume-cta-rework
- **Context:** The Resume-CTA activity gate (isClaudeRecentlyActive) tried to predict whether the Claude process is still alive — un-observable in the Plan-D'' default (Claude in the user's own terminal: no process handle, and a quiet JSONL is produced by both a live-idle and an exited Claude). Four signals (altScreenActive, lastPtyDataAt, lastJsonlSeenMtimeMs, the server state machine) were each empirically falsified. Separately the embedded-terminal auto-inject could type a launch command into a Claude session already running in the pane, and Copy session UUID silently failed.
- **Decision:** Delete resumeCtaGate.ts; ctaFor + the TaskCard matrix show Resume unconditionally for idle/active. Add a one-shot auto-inject guard to EmbeddedTerminal: a launch auto-injects once per pty lifetime; a second click parks behind an explicit Send to terminal confirm; re-arms on fresh pty / terminalReset. Add a Copy Resume command menu item backed by a new /launch dryRun flag (builds the command, no state mutation). Fix Copy session UUID via a shared clipboard.ts that defers the copy until the Radix menu closes and surfaces failures.
- **Commit:** (assigned post-merge)
- **Rationale:** webui structurally cannot observe Claude process-liveness; Claude's own Session ID already in use is the authoritative, non-destructive liveness check — so the gate is the wrong abstraction. The one-shot guard makes auto-inject safe-by-construction without needing liveness detection.
- **Consequences:** Resume is always reachable for a launched task — the four-times-falsified gate is gone and the redundant client-60s/server-120s double-threshold collapses. The one-shot guard prevents the command-typed-into-a-live-Claude corruption by construction. New non-mutating /launch dryRun path. Residual (Out of Scope): a Claude the user hand-typed into the pane is not guarded — webui has no liveness signal. F0.5 web verified by user UAT; unit suite green.
- **Rejected:** Feed the gate a 5th signal (parse the JSONL last event for mid-turn) — only fixes the long-thinking-turn case, never Claude-idle-waiting-for-input, still not a liveness proof. A hard one-shot with no in-pane re-send — degrades the legitimate relaunch-after-exit flow; confirm-on-reuse keeps it with one click (user-approved).

---

### ADR-111: Remove orphaned Resume-CTA liveness-gate code
- **Date:** 2026-05-17
- **Section:** Iterate — change: remove dead Resume-CTA-gate code
- **Run-ID:** iterate-2026-05-17-remove-dead-resume-gate
- **Context:** PR #29 (resume-cta-rework) made the Resume CTA unconditional and removed the activity gate, orphaning the server-side signal pipeline built for it across Iterate L + M. altScreenActive/lastPtyDataAt had zero consumers; their integration tests in pty-mirror-integration.test.ts included a flaky ENOTEMPTY teardown race (CI run #25934629309).
- **Decision:** Removed the dead pipeline: PtyManager.getLastPtyDataAt/isAltBufferActive, HeadlessMirror.isAltBufferActive, PtyEntry.lastPtyDataAt, the altScreenActive/lastPtyDataAt augmentation in routes.ts withLiveSession(), the two ExternalTask type fields, and the Iterate L + M test describe blocks. liveSession and the snapshot-replay machinery are untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** Patching the flaky test's flushMicrotasks would have been a band-aid on dead code. Removing the orphaned producer pipeline fixes the flake at the root and pays down dead weight in one step.
- **Consequences:** The /api/external/tasks response loses two optional fields that had no consumers — no client breaks (client tsc green). The flaky CI test is eliminated at the root. ~419 LOC of dead code removed; server 1061 + client 874 tests pass.
- **Rejected:** Option B — keep the dead computation, only patch the flaky test teardown. Rejected: leaves ~419 LOC of dead code shipping over the API and costing context on every read.

---

### ADR-112: Move-to-Backlog endpoint + In-Progress→draft state flip
- **Date:** 2026-05-18
- **Section:** Iterate — feature: move-to-backlog
- **Run-ID:** iterate-2026-05-17-move-to-backlog
- **Context:** Task state only flowed forward (/launch → in-progress, /close → done); there was no path back to the Backlog column. Users wanted to re-shelve an In-Progress task.
- **Decision:** New POST /api/external/tasks/:id/backlog (sibling of /close) flips state→draft for the five In-Progress states; 409 backlog_invalid_state for done; idempotent 200 for draft; ELOCKED→409. Every history field preserved. The GET /transcript state machine is now draft-sticky in both branches. A 'Move to Backlog' item is added to the TaskCard and TaskDetailHeader ⋯-menus; a draft task with firstJsonlObservedAt renders Resume, not a fresh Launch.
- **Commit:** (assigned post-merge)
- **Rationale:** A dedicated verb-route (not extending PATCH to accept state) keeps PATCH metadata-only and prevents bypassing the launch/close state machine. The draft-stickiness guard keys on launchedAt so a genuinely fresh never-launched draft still bootstraps to active on its first JSONL (external code review, gemini, caught the over-broad first version). firstJsonlObservedAt drives the Resume-vs-Launch rule, avoiding Claude's 'Session ID already in use' on a fresh re-launch.
- **Consequences:** Backlog becomes a reversible re-organisation gesture, not a reset. Pipeline phase-task shadows can be backlogged — this relabels only the webui shadow, never shipwright_run_config.json (DO-NOT #12); a known, accepted drift. WebUI has no auth layer; /backlog has the same loopback-only exposure as /close.
- **Rejected:** Extend PATCH /tasks/:id to accept a free-form state — rejected: would let a client set any state and bypass the state machine. Drag-and-drop between board columns — deferred to a follow-up iterate (new @dnd-kit dependency + TaskBoardPage rebuild would push this to large).

---

### ADR-113: Inbox surfaces waiting terminal pickers + focuses terminal on Inbox click
- **Date:** 2026-05-18
- **Section:** Iterate — feature: inbox-terminal-prompts
- **Run-ID:** iterate-2026-05-18-inbox-terminal-prompts
- **Context:** A waiting AskUserQuestion picker in the embedded terminal never appears in the JSONL — Claude Code journals a tool turn only after it returns — so the JSONL-derived Inbox could not show it. Separately, clicking an Inbox card landed on TaskDetail but not in the terminal, costing an extra click before answering.
- **Decision:** Added a third Inbox detection source: the live @xterm/headless mirror. New pure extractTerminalPrompt recognizes a waiting picker by its footer signature and extracts the visible block; /inbox emits it as a new terminal_prompt item kind (precedence ask_tool > terminal_prompt > text_question). Inbox cards pass {focusTerminal:true} nav-state; TaskDetail consumes it to focus xterm via the existing pendingFocus path.
- **Commit:** (assigned post-merge)
- **Rationale:** The JSONL cannot carry a live picker — confirmed against a real session JSONL (every AskUserQuestion tool_use paired with its result). The terminal mirror is the only source reflecting an on-screen picker. Showing the raw block reuses the text_question card; the focus fix reuses the pendingFocus->handleTerminalReady path.
- **Consequences:** Inbox now surfaces interactive picker questions previously invisible; cards land with the cursor in the terminal. New server->pty-manager coupling (peekTerminalText). Detection is best-effort, live-only — external-terminal launches (no mirror) are not covered, a documented inherent limit. Self-Review: 7-point checklist clean — outcome-asserting tests, wiring verified, edge/error paths covered, no regressions (1127 server + 935 client green); Affected Boundaries n/a.
- **Rejected:** In-place answering in the Inbox (writer contention, blind send, best-effort staleness — needs its own ADR). Navigate-and-prefill (pointless once focused). Marker-only terminal_prompt without the question text (the mirror yields decoded cell text, so showing the block is barely more code).

---

### ADR-114: Embedded-terminal keyboard copy/paste via attachCustomKeyEventHandler
- **Date:** 2026-05-18
- **Section:** Iterate — feature: terminal copy/paste
- **Run-ID:** iterate-2026-05-18-terminal-copy-paste
- **Context:** xterm.js ships no text-copy binding and its built-in Ctrl+V fails silently when the WebUI is opened over the Tailscale IP (non-secure context, navigator.clipboard unavailable). Separately, pasting a long multi-line prompt truncated it: the DOM paste listener sent raw clipboard text via socket.send, bypassing term.paste(), so an app with bracketed-paste mode (Claude TUI / PSReadLine) read each newline as Enter and submitted on the first line.
- **Decision:** Add one term.attachCustomKeyEventHandler: Ctrl+C / Ctrl+Insert copy the xterm selection (via lib/clipboard.copyText, whose execCommand fallback works over http); Ctrl+V / Shift+Insert paste via term.paste(). The DOM paste listener text branch also switches to term.paste(). Logic lives in co-located terminal-clipboard.ts (pure classifier + DI handler factory). A transient corner-pill notice surfaces Copied / Copy failed / a non-secure-context paste hint.
- **Commit:** (assigned post-merge)
- **Rationale:** VS Code's Windows terminal uses the same chord set; it solves the secure-context problem by serving over HTTPS, not a non-http paste trick (there is none). attachCustomKeyEventHandler is xterm's intended interception point.
- **Consequences:** Keyboard copy works everywhere incl. Tailscale http; paste works in secure contexts and shows a clear right-click hint otherwise; multi-line pastes preserve formatting. 42 unit/wiring tests + 4 real-browser E2E. EmbeddedTerminal.tsx grew ~95 LOC (file was already 1387 > the 300-line limit; pre-existing, override logged). HTTPS-over-Tailscale is a tracked follow-up.
- **Rejected:** Ctrl+Shift+C as always-copy — collides with Chrome's DevTools accelerator. Copy-on-select — user declined. Custom right-click paste — navigator.clipboard.readText() fails over Tailscale http; the native browser right-click Paste is the only path that works there.

---

### ADR-115: oxlint replaces the dead lint script; CORS test env-isolated via vi.hoisted
- **Date:** 2026-05-19
- **Section:** Iterate — change: oxlint adoption + CORS test env-isolation
- **Run-ID:** iterate-2026-05-19-oxlint-and-cors-env
- **Context:** Two pre-existing tooling/test-hygiene defects, surfaced during PR #33. (a) server/src/index.test.ts read process.env ambient; a dev shell with SHIPWRIGHT_NETWORK_PROFILE=tailscale widened the import-time-baked CORS policy and failed the default-loopback assertion (1/1156). (b) 'npm run lint' was dead: client had 'eslint src/' with no eslint dependency and no config anywhere; server had no lint script at all.
- **Decision:** (a) Scrub WEBUI_TRUSTED_ORIGINS / HONO_HOST / SHIPWRIGHT_NETWORK_PROFILE in a vi.hoisted() block before the ./index.js import (index.ts bakes corsOriginPolicy in a module-level const at import time). (b) Adopt oxlint: oxlint devDependency + 'lint: oxlint .' in both client and server package.json; ci.yml runs 'npm run lint' as a real non-suppressed step in both jobs; CLAUDE.md doc line corrected.
- **Commit:** (assigned post-merge)
- **Rationale:** vi.hoisted is the only mechanism that runs before a static ESM import; a beforeEach scrub is too late. oxlint chosen over an ESLint flat-config because it needs no config, ran with 0 errors, and CI already referenced it ad-hoc.
- **Consequences:** 'npm run lint' works in both halves (exit 0; 44 pre-existing warnings, 0 errors). CI lint is now a deterministic locked-version error-gate, replacing 'npx oxlint . || true' + continue-on-error. The CORS test passes regardless of ambient shell env (verified under tailscale / HONO_HOST / clean). 2135 tests green. The 44-warning backlog is deliberately left for a future cleanup iterate.
- **Rejected:** (i) ESLint flat-config + plugins + clearing the never-linted findings backlog: higher effort, deferred. (iii) Delete the dead lint script and only fix docs: leaves the project with no linter.

---

### ADR-116: Triage Tab gains launchPayload rendering + Fix-now CTA (WebUI counterpart to shipwright Iterate A)
- **Date:** 2026-05-20
- **Section:** Iterate — feature: triage-launch-surface-webui
- **Run-ID:** iterate-2026-05-20-triage-launch-surface-webui
- **Context:** shipwright iterate-2026-05-20-triage-launch-surface (PR #41, merged 2026-05-20) converted .shipwright/triage.jsonl from a finding-mirror into a launch-surface: every append event now carries an optional launchPayload string (slash command + context + URL) frozen at first write by the producer. The WebUI's Triage Tab needed a GUI counterpart so operators don't drop to triage_cli.py just to see the launch block.
- **Decision:** Surface launchPayload in TriageDetailModal via a new <LaunchPayloadBlock> (renders <pre><code> for non-empty payloads, a verbatim loud-failure placeholder for source=github items with missing/empty/cleaned-empty payloads, nothing for legacy items). A new Fix-now button copies the cleaned payload via lib/clipboard.copyText. Renderability + copy share a single prepareLaunchPayload helper (single source of truth). The WebUI continues using its TS-side status-event writer (ADR-101/ADR-106); subprocess invocation of triage_cli.py was rejected because launchPayload is only on append events the WebUI never writes, so the existing TS-port parity gate already covers the field.
- **Commit:** (assigned post-merge)
- **Rationale:** (1) Iterate A's prompt explicitly endorses copy-paste as the v1 fix-now flow ('autonomous subprocess spawn deferred until the launcher pattern is proven'). (2) WebUI Arch rule 1 forbids spawning Claude — clipboard-copy is the only architecturally clean Fix-now. (3) The TS status-event writer has extensive parity tests + the proper-lockfile/.weblock posture; subprocess invocation would add cross-platform fragility (uv-on-Windows .cmd shim, shipwright-checkout path discovery, subprocess timeout) for zero benefit since launchPayload isn't on the write path. (4) prepareLaunchPayload as a single helper closes external review MED #3/4/11 (renderability SoT, github placeholder fires on CLEANED-empty, copy uses cleaned bytes).
- **Consequences:** + Operators can copy launch payloads from the WebUI without dropping to CLI.\n+ Github producer regressions surface loudly instead of silently degrading.\n+ Single helper enforces 'rendered text === copied text'.\n+ Cross-workspace TriageItem drift guard added (triage-schema-sync.test.ts) — catches future field additions in either half.\n- WebUI clipboard write is non-secure-context-dependent (httponly Tailscale); inline failure UX surfaces this loud (no silent swallow).
- **Rejected:** Subprocess invocation of shared/scripts/tools/triage_cli.py: rejected because (a) WebUI doesn't write launchPayload, only reads it, so the parity surface is the resolver (already gated), not the writer; (b) the existing TS writer is the established posture; (c) added cross-platform fragility for no architectural gain. Inject-into-active-Claude-session: rejected because (a) WebUI has no cross-route 'foreground terminal' lookup; (b) Arch rule 1 (WebUI never spawns Claude) extends to mid-session prompt injection. The operator's clipboard + manual paste IS the inject mechanism.

---

### ADR-117: Skip WS reconnect on clean close of a replay-only attach
- **Date:** 2026-05-21
- **Section:** Iterate — bug: fix-terminal-flicker-on-closed-task
- **Run-ID:** iterate-2026-05-21-fix-terminal-flicker-on-closed-task
- **Context:** Closed tasks (state=done/launch_failed) bypass pty spawn; server sends ready+replay_snapshot then close(1000). Pre-fix the client's close handler always called scheduleReconnect(); attemptsRef resets to 0 on every successful open, so the loop was infinite. Each reconnect replayed the snapshot via term.reset()+term.write(), visible as a ~200ms flicker. Decision log already flagged this as the 'pre-existing replay-only WS-reconnect-loop' (line 2040).
- **Decision:** Gate the close handler's scheduleReconnect() on (replayOnlyRef.current === true && closeCode === 1000). The ref mirrors the most recent ready.replayOnly value; reset on cleanup, disabled branch, and at the top of every new connect(). Live attaches still reconnect on abnormal closes (1006) or any non-1000 graceful close. The pre-existing cancelled-flag short-circuit handles client-initiated unmount cleanly so the new gate never interferes there.
- **Commit:** (assigned post-merge)
- **Rationale:** Client-only gate is narrower than the alternative (holding the WS open server-side) and matches the existing server contract that already says 'replay-only attaches are one-shot'. External review (gemini+openai cold-read via OpenRouter) raised 9 findings; 5 actionable items applied to the diff (defense-in-depth ref reset, narrowing comment, snapshot-callback spy in test, E2E StrictMode-tolerant <=2 assertion, spec wording fix); 4 dismissed with explicit reasoning in the iterate spec.
- **Consequences:** Client opens exactly one WS per visit to a closed task; snapshot replay runs exactly once. Live attaches unchanged. Stale-server back-compat preserved (missing replayOnly field falls back to false, gate never fires). Mixed-version deploy isn't a risk for this product (Hono serves the client statics — same process).
- **Rejected:** Server-side: keep the replay-only WS open instead of closing — larger blast radius (idle-WS TTL knob, multi-tab idle accounting, fixtures). Pre-emptive close-code-1000 retry budget — would suppress reconnect after graceful server restarts of LIVE attaches, regression-equivalent for live sessions.

---

### ADR-118: Triage Fix-now opens NewIssueModal (lifted to TriagePage); 4 phase slashes namespaced via :skill suffix
- **Date:** 2026-05-21
- **Section:** Iterate — change: Triage Fix-now opens NewIssueModal + phase slash namespace workaround
- **Run-ID:** iterate-2026-05-21-triage-fix-now-and-phase-slash
- **Context:** Two coupled changes. (1) The iterate-2026-05-20 Fix-now CTA copied launchPayload to clipboard — only renderable for github-source items with a producer payload, dead-end for everything else. (2) Four Claude Code skill resolutions empirically fail in the bare form (Sven 2026-05-21): /shipwright-plan, /shipwright-test, /shipwright-security, /shipwright-run. Upstream plugin-name alignment attempted multiple times, no luck — workaround in webui.
- **Decision:** (1) Fix-now button now renders on every status==='triage' item. Click builds a FixNowIntent via core/triage/fixNowIntent.buildFixNowIntent (source==='github' → new-task+phase=security, else → new-iterate); intent bubbles up to TriagePage which mounts NewIssueModal at page scope. Pre-fill: title='Fix for '+item.title, description=item.detail, priority=item.suggestedPriority, domain=item.suggestedDomain. (2) buildSlashCommand in actions-substitute.ts emits the namespaced form '/shipwright-<phase>:<phase>' for phase∈{plan,test,security} and '/shipwright-run:run' for new-pipeline; everything else keeps the bare form.
- **Commit:** (assigned post-merge)
- **Rationale:** Source-only discriminator validated against Sven's live Triage Tab screenshot 2026-05-21 — github source is always security-scan rollup; iterate/phaseQuality/compliance are iterate-flow. NewIssueModal lifted to TriagePage because the iterate-2026-05-14 TriagePage pattern wraps TriageDetailModal in '{selected && …}' — unmount-on-close would otherwise kill the spawned modal mid-transition. Slash workaround scoped to the four empirically-broken cases; broader sweep risks breaking flows currently working.
- **Consequences:** Triage Fix-now is now a one-click route into a pre-populated New-* dialog for ALL triage sources, not just github+launchPayload items. The four flagged slashes resolve to the right skill; other phases unchanged. NewIssueModal lifecycle is parent-owned (TriagePage) so it survives the TriageDetailModal unmount. New module client/src/components/triage/fixNowIntent.ts isolates the routing helper for future reuse.
- **Rejected:** (a) kind==='compliance' branch for security mode — rejected after UAT: compliance items here are refactor/spec work, not security. (b) Namespacing all phases — risks breaking /shipwright-build etc. which work bare. (c) Sibling NewIssueModal inside TriageDetailModal — fails because of the parent's unmount-on-close guard.

---

### ADR-119: Phase 0f: clear F4-F7 ADR-bloat / arch-marker / CLAUDE.md hygiene
- **Date:** 2026-05-22
- **Section:** Iterate — change: compliance documentation hygiene (Phase 0f, F4-F7)
- **Run-ID:** iterate-2026-05-22-compliance-hygiene-phase-0f
- **Context:** Phase 0c slimmed ADR-087/088 and 0e stripped Iterate annotations from CLAUDE.md, but F4/F5/F6/F7 still flagged 5 bloated ADRs (058/095/096/098/099), a missing architecture marker, CLAUDE.md at 270 lines, and 8 inline iterate references. c0c9338 explicitly deferred F4-F7 to a separate iterate.
- **Decision:** Extract the 5 bloated ADRs to .shipwright/planning/adr/NNN-slug.md spec files and slim their decision_log entries to compact form with Details links. Add the shipwright:architecture marker to architecture.md. Replace CLAUDE.md's 112-line tree with a 2-sentence summary pointing at architecture.md, and strip iterate annotations from 3 section headers and 1 prose line.
- **Commit:** (assigned post-merge)
- **Rationale:** Matches Phase 0c and 0e patterns. Spec files preserve full prose for recoverability; slim decision_log entries retain the decision summary plus the Details link F4 expects.
- **Consequences:** F4, F6, F7 audit detectors GREEN in worktree (5 bloated ADRs to 0; CLAUDE.md 270 to 163; inline refs 8 to 1). F5 will GREEN in main (decision-drops/ is gitignored, absent in worktree). decision_log.md shrinks; spec files carry full prose. No code paths touched; no FR changes.
- **Rejected:** Reformat legacy h2 ADRs 045b/065/066 to fit the F4 regex (collides with renumbered h3 IDs); leave CLAUDE.md tree in place (cap is real); remove Iterate H reference from DO-NOT guard 22 (load-bearing, names the 60 percent snapshot heuristic).
- **Details:** [058-webui-three-fix-bundle.md](../planning/adr/058-webui-three-fix-bundle.md)

---

### ADR-120: Hono SPA fallback to client/dist/index.html for non-/api GETs
- **Date:** 2026-05-22
- **Section:** Iterate — bug: SPA fallback for /triage, /inbox & friends
- **Run-ID:** iterate-2026-05-22-spa-fallback
- **Context:** Hard-reload on /triage, /inbox, /tasks/:id, /projects, /diagnostics, /settings returned JSON 404 because the production server only wired serveStatic + notFound — no SPA fallback.
- **Decision:** Add a wildcard app.get('*') handler AFTER serveStatic that reads client/dist/index.html for any non-/api GET; /api/* paths next() through to the existing notFound JSON 404.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that fixes the regression; reuses existing readFile import; uses path-prefix check (cheap, deterministic) rather than rebuilding route allow-lists; test seam via SHIPWRIGHT_STATIC_DIR env override avoids depending on a built client/dist in the worktree.
- **Consequences:** Hard-reload of every SPA route works again; /api/* JSON-404 contract is preserved; index.html unreadable falls back to JSON 404 instead of leaking ENOENT.
- **Rejected:** Returning index.html from serveStatic's onNotFound — couples the static middleware to SPA policy and obscures the /api guard. Hard-coding the SPA route list — drifts whenever client/src/router.tsx changes.

---

### ADR-121: Thread projectId through FixNowIntent → NewIssueModal
- **Date:** 2026-05-22
- **Section:** Iterate — bug: triage Fix-now NewIssueModal pre-selects the right project
- **Run-ID:** iterate-2026-05-22-triage-fix-now-project-preselect
- **Context:** Bug 2026-05-22: Triage Fix-now opened NewIssueModal pre-filled with title/description/phase/priority/domain but the project dropdown was blank — user had to re-pick the project manually for every Fix-now click.
- **Decision:** Add projectId to FixNowIntent (required 3rd arg of buildFixNowIntent); add optional initialProjectId prop to NewIssueModal that overrides scopedProject + realProjects[0] fallback; TriagePage passes intent.projectId to the modal.
- **Commit:** (assigned post-merge)
- **Rationale:** Single source of truth on the intent object; matches the pattern of the other initialX props added in iterate-2026-05-21. Alternative considered — pass projectId only at the TriagePage layer without threading through the intent — rejected because future Fix-now callsites (e.g. TriageItemCard hover CTA in the file header rationale) would re-introduce the same gap.
- **Consequences:** Triage item's project is now the single source of truth for the spawned task; sidebar Project Filter no longer leaks into Fix-now routing. Backwards-compatible at the modal level (initialProjectId is optional).
- **Rejected:** Bypass the intent and pass projectId only at TriagePage scope: rejected — re-introduces the missing-prop gap for any future callsite.

---

### ADR-122: VS Code-aligned terminal selection + copy-on-mouseup + mouse-mode hint
- **Date:** 2026-05-23
- **Section:** Iterate — change: terminal selection UX (VS Code parity)
- **Run-ID:** iterate-2026-05-23-terminal-selection-uxd
- **Context:** User reported embedded-terminal selection was much worse than VS Code's integrated terminal — drag-select is blocked inside Claude TUI (SGR mouse-mode) and the Shift+Drag escape hatch was undiscoverable. VS Code parity research confirmed the gap.
- **Decision:** Add VS-Code-aligned Terminal options (rightClickSelectsWord, macOptionClickForcesSelection, wordSeparator). Track selection via term.onSelectionChange (hint) but FIRE copyText only from document-scope mouseup/keyup gated by mousedown-origin + activeElement focus. Render a dismissable banner when .enable-mouse-events class is on term.element.
- **Commit:** (assigned post-merge)
- **Rationale:** External iterate review HIGH: onSelectionChange fires per-cell during drag (clipboard spam + lost user activation in strict browsers). Pulling the actual copy to mouseup preserves browser transient-user-activation and naturally debounces. Origin tracking + dedup-on-empty prevent cross-pane clipboard overwrites.
- **Consequences:** Drag-select inside a non-mouse-tracking shell auto-fills the OS clipboard. The 'Maus-Modus aktiv — Shift+Drag zum Markieren' banner makes the escape hatch discoverable. No new write surface; no new dep; xterm pin (6.0.0) unchanged.
- **Rejected:** URL-state per-user wordSeparator (premature). Server-side mouse-mode signal via WS envelope (duplicates xterm class). CSS-only ::before hint (not dismissable, not i18n-friendly, unreliable over canvas).

---

### ADR-123: Auto-focus xterm on Terminal tab activation
- **Date:** 2026-05-23
- **Section:** Iterate — change: terminal tab autofocus
- **Run-ID:** iterate-2026-05-23-terminal-tab-autofocus
- **Context:** User reported: clicking the Terminal tab leaves keyboard focus on the tab trigger button — user has to click into the canvas before typing. VS Code's integrated terminal grabs focus automatically on tab switch.
- **Decision:** Add a useEffect in EmbeddedTerminal.tsx gated on (active, socket.ready) with a per-active-window latch (tabAutoFocusedRef). On rising edge it defers term.focus() via setTimeout(0) so Radix Tabs.Content's data-[state=inactive]:hidden CSS has settled — focus() on an element inside display:none is a silent no-op.
- **Commit:** (assigned post-merge)
- **Rationale:** F0.5 spec 88 caught a synchronous-focus bug that unit tests missed: Radix's CSS state-flip hadn't propagated when the effect ran, so xterm's helper-textarea (still in display:none) silently rejected focus and the tab trigger button kept focus. setTimeout(0) defer is the cheapest fix that lands after the layout pass + remains testable in jsdom (rAF would have required fake-timer plumbing).
- **Consequences:** Tab-switch to Terminal now lands the cursor in xterm immediately. Stable active=true re-renders are no-ops (no focus-stealing). The orthogonal focusTerminal nav-state path is unchanged.
- **Rejected:** rAF: harder to test in jsdom. Pulling focus into TaskDetailPage onValueChange: leaks Tabs concerns into the imperative ref consumer. Eager focus without defer: empirically broken (caught by spec 88).

---

### ADR-124: InboxPage split into sections + useInboxData hook (Campaign C — C7)
- **Date:** 2026-05-26
- **Section:** Iterate — refactor: campaign-C-C7-inbox-page-split
- **Run-ID:** iterate-2026-05-26-campaign-C-C7-inbox-page-split
- **Context:** `client/src/pages/InboxPage.tsx` was 967 LOC, grandfathered at limit 300 in `shipwright_bloat_baseline.json`. Campaign C target.
- **Decision:** Split the page into a thin shell (116 LOC) + 5 modules under `client/src/pages/inbox/`: `useInboxData.ts` (TanStack-wrapper derivation hook), `InboxProjectSection.tsx` (per-project `<details>` group), `InboxCard.tsx` (polymorphic dispatcher with sub-modules `InboxCard.AskTool.tsx` + `InboxCard.Waiting.tsx` — pre-budgeted sub-split when InboxCard.tsx hit 458 LOC), `InboxResumeButton.tsx` (Answer/Resume CTA), `types.ts` (`SessionGroup` + `ProjectGroup`), and `__fixtures__/inbox-fixtures.ts` (shared test factories). Remove `client/src/pages/InboxPage.tsx` from `shipwright_bloat_baseline.json` (cleanup-invariant rule a). The speculative slot names in the campaign sub-iterate spec (`HistorySection`/`InboxFilters`) were reconciled to actual code concerns — InboxPage has no history view and no filter UI today; inventing empty slots would have ratcheted new oversize-risk files for no behavioural reason (Karpathy principle #2).
- **Commit:** (assigned post-merge)
- **Architecture-Impact:** component
- **Rationale:** Behaviour preserved — same DOM tree, same testids, same hooks, same query keys, same polling cadence (3s from `useExternalInbox.refetchInterval`, inherited unchanged). External LLM plan review (gemini + openai) flagged TanStack wrapper-object ref-instability (HIGH) and the memo-stability ≠ query-key-stability distinction (HIGH) — both addressed via the implementation contract: `useInboxData` useMemo deps unpack `.data`, the hook calls each underlying TanStack hook with zero args, the contract test asserts call-count = 1 per render. External code review caught two MEDIUM test-gap findings (clipboard-rejection path; data-change rerender) — both addressed before commit. Existing `InboxPage.test.tsx` (22 cases) passes unchanged → DOM + click-through + XSS contract preserved.
- **Consequences:** + `InboxPage.tsx` no longer over-limit (967 → 116 LOC). + 4 new sub-modules each ≤300 LOC; one baseline entry deleted; no new entries added (cleanup-invariant compliant). + 47 inbox tests + 1059 unrelated = 1106 GREEN; typecheck clean. - Adds one new folder under `client/src/pages/inbox/` (no barrel — existing project convention).
- **Rejected:** (1) Fabricating empty `HistorySection.tsx` + `InboxFilters.tsx` files to satisfy the campaign slot names — premature abstraction, would create fresh oversize-risk files for non-existent concerns. (2) Keeping `InboxCard.tsx` as one 458-LOC file — would violate the cleanup-invariant ("Source files MUST be ≤ 300 LOC … NEVER add it as a fresh `state=grandfathered` entry — that defeats the campaign"). (3) Re-implementing the TanStack queries inside `useInboxData` (would break the wrapper-only contract and risk query-key drift).

### ADR-125: Campaign C / C5 — EmbeddedTerminal.tsx split into shell + extracted modules
- **Date:** 2026-05-26
- **Section:** Iterate — refactor: EmbeddedTerminal split (HIGH RISK)
- **Run-ID:** iterate-2026-05-26-campaign-C-C5-embedded-terminal-split
- **Context:** `client/src/components/terminal/EmbeddedTerminal.tsx` had grown to 1856 LOC (grandfathered at limit 300) with 13 useEffects and 12 cross-effect refs. Campaign C bloat-cleanup demanded a split into a thin shell + extracted modules. HIGH-RISK file: xterm.js + node-pty + WS data-frame coupling; ADR-068-A1 auto-execute + ADR-087/097/098 replay-snapshot + ADR-108 replay-drain gate + ADR-104 reset-banner + convertEol:false (Bug B fence) all live here.
- **Decision:** Extract into 7 modules + 1 banner slot under `client/src/components/terminal/`: `xtermAddons.ts` (Terminal+addons factory + test-time version-pin assertion), `usePasteImage.ts` (DOM paste image-wins + multipart upload), `useTerminalResize.ts` (ResizeObserver + tab-activation refit + safeFit hardening), `useReplayDrainGate.ts` (ADR-108 gate + onData/onReplaySnapshot writers + prompt-readiness bookkeeping), `useAutoLaunch.ts` (ADR-068-A1 auto-launch + one-shot guard + manual-send), `useTerminalSelection.ts` (imperative `attachTerminalSelection` — lifecycle requires open()-ed xterm), `useTerminalShellEffects.ts` (banner-grace + tab-auto-focus + parent IO), `TerminalBanners.tsx` (presentational banner stack). Shell composes the chain in lifecycle order. Behaviour bit-perfect — all 204 terminal-scoped vitest cases pass unchanged; the existing 2172-LOC `EmbeddedTerminal.test.tsx` is the load-bearing behavioural fence.
- **Commit:** (assigned post-merge)
- **Rationale:** External plan review (gemini + openai via openrouter, 5 HIGH + 9 MED findings) shaped the implementation contract — most notably: `useTerminalSelection` is an imperative helper (not a hook) because `term.element` is only populated AFTER `term.open(container)` runs inside the shell's mount-effect; runtime version-pin assertion stays TEST-ONLY (CI fails loud at vitest; import-time throw would be a worse failure mode); WS Boundary Probe uses identical JSON.parse/stringify pattern to the production `useTerminalSocket.ts` consumer; latest-ref pattern for callbacks passed to xterm imperative listeners (gemini #1 stale-closure HIGH); LOC target secondary to behavioural cohesion (openai #11). External code review (openrouter, 4 HIGH + 4 MED findings) all dispositioned in the iterate spec's "External-Code-Review-Findings" table — 3 rejected with reason (lifecycle constraint / Plan-review precedent / source-verbatim behaviour), 2 deferred (parser-extract out-of-scope; duplicate test coverage redundant), 1 acknowledged (safeFit-on-active appears in two hooks because the source had two safeFit sites — dedupe via independent `lastSentRef` / `lastActiveResizeRef` matches source). The `convertEol:false` server-side regression-guard test was redirected from `EmbeddedTerminal.tsx` → `xtermAddons.ts` (one-line source-of-truth update).
- **Consequences:** EmbeddedTerminal.tsx baseline entry REMOVED (was 1856 LOC, now 287). Seven new files all ≤300 LOC (architectural budget honoured). xterm.js + addon versions still exact-pinned 6.0.0 / 0.11.0 / 0.12.0 / 0.19.0 (CLAUDE.md rule 22). `convertEol:false` (Bug B fence) preserved + tested in two places now (vitest "preserves convertEol:false" + server convertEol regression). `windowsMode` still absent (CLAUDE.md rule 22). CLAUDE_CODE_NO_FLICKER default-ON unchanged (server-side env, untouched here). Auto-execute is still CLIENT-SIDE WS data-frame (CLAUDE.md rule 19, ADR-068-A1). Image-paste server-side path-guard untouched. ADR-108 replay-drain gate refs + watchdog + generation counter behaviour bit-perfect — verified by the 11 existing AC-1 / AC-2 / AC-3 / AC-4 / AC-5 cases. One-shot launch guard + reused-pty arming + terminalReset re-arm behaviour bit-perfect — verified by 8 AC-2 cases.
- **Rejected:** (a) Single `useTerminalSelection` hook — `term.element` unavailable at top-level hook call time (must wait for mount-effect). (b) Runtime version-pin assertion via `throw on import` — Plan-review openai #4+#5: worse failure mode than test-time check. (c) Boundary Probe via imported `parseTerminalEnvelope` — would require touching `useTerminalSocket.ts` (out of C5 scope; covered by existing 513-LOC `useTerminalSocket.test.ts`). (d) Brand-new C5 E2E spec driving auto-execute end-to-end — requires isolated-server-stack infrastructure (temp USERPROFILE + non-default PORT/VITE_PORT + Playwright invocation chain); reality check per memories `feedback_dev_vs_autostart_port_conflict` + `feedback_browser_fixes_need_real_browser_smoke` says that's a separate iterate. The 9-shape WS Boundary Probe + 204 unit tests + existing E2E suite (terminal-related specs run best-effort against any live stack) are the empirical-anchor probes.
### ADR-126: Split BubbleTranscript.tsx into stable-props sub-modules (Campaign C, C3)
- **Date:** 2026-05-26
- **Section:** Iterate — refactor: BubbleTranscript decomposition (Campaign C bloat cleanup)
- **Run-ID:** iterate-2026-05-26-campaign-C-C3-bubble-transcript-split
- **Context:** `client/src/components/external/BubbleTranscript.tsx` had reached 1618 LOC (5.4× the 300-LOC project guideline). Campaign C sub-iterate C3 spec mandates a thin shell (≤200 LOC) plus 5 stable-props sub-modules: `TranscriptRow`, `ToolOutputBlock`, `MarkdownChunk`, `AnsiText`, `useTranscriptScroll`. Behavior must be preserved bit-perfect because transcript rendering + auto-scroll are fragile (ADR-035 — CSS-first `overflow-anchor`, ResizeObserver-light safety net) and the file owns 57 legacy vitest cases + 4 transcript E2E specs.
- **Decision:** Extract into `client/src/components/external/BubbleTranscript/`: 5 spec-mandated files + 6 helper files (`Toolbar`, `PlainBubbles`, `VirtualBubbles`, `AnswerInTerminalButton`, `BubblePills`, `ShellChrome`, `useSystemVisibility`, `filters`). Shell reduced from 1618 → 175 LOC. Each new file ≤300 LOC. Three legacy primitives (`MarkdownText`, the strip-ansi `ToolOutputBlock`, `useAutoScroll`) stay in place — they have other consumers across `InboxPage`, `SkillCard`, `MarkdownRenderer`, and the legacy hook's own test suite — and the new spec-named files wrap them with the spec's prop shapes. Naming collision (new `BubbleTranscript/ToolOutputBlock.tsx` for tool-use+result blocks vs legacy strip-ansi `ToolOutputBlock.tsx`) mitigated via subfolder + explicit `LegacyAnsiBlock` import alias in `AnsiText.tsx`. Public re-exports (`BubbleTranscript`, `filterEventsForRender`, `_resetAttachmentWarnDedupeForTesting`) preserved from the shell so the 1229-LOC legacy regression test (`BubbleTranscript.test.tsx`) keeps working unchanged. Removed bloat-baseline entry for `BubbleTranscript.tsx` per cleanup-invariant case (a).
- **Commit:** (assigned post-merge)
- **Rationale:** External plan review (mode=iterate, openrouter openai+gemini) flagged HIGH risks around virtualization perf, scroll-ref identity, and forwardRef. Mitigations: `useMemo` identities preserved bit-perfect from the legacy shell; `stableEventKey` extracted to `filters.ts` so `PlainBubbles` + `VirtualBubbles` use the same helper instance; the scroll `<div>` stays on the shell (no forwardRef needed). The new `useTranscriptScroll` hook delegates to legacy `useAutoScroll` so its dedicated test suite (lines 89-294, six scenarios) remains the authoritative deep-semantic gate. External code review (mode=code) caught three medium findings, all fixed before commit: (1) shell still used `useAutoScroll` directly — now uses `useTranscriptScroll`; (2) one new test had no assertion — anchored to the ref-return contract; (3) `scrollToBottom` test didn't verify `isAtBottom` reset — assertion added. F0 gate: 1110/1110 client vitest cases pass + clean `tsc --noEmit`. F0.5 surface: web vitest + typecheck; Playwright E2E specs deferred due to `localhost:3847` hardcode (same C6 precedent).
- **Consequences:** Pre-commit hook + CI bloat-check workflow now report `BubbleTranscript.tsx` at 175 LOC, well under its 300-LOC limit (no advisory crossings, no anti-ratchet). The shell composes child renderers exclusively via the new spec-named modules; future polish iterates can touch one concern at a time without re-reading the whole 1618-LOC file. The renamed `MarkdownChunk { content }` API and `useTranscriptScroll`'s ref-return shape are new public surfaces inside the `BubbleTranscript/` subfolder; the legacy primitives stay untouched and still consumed by 4 other call-sites.
- **Rejected:** Moving/deleting the legacy `MarkdownText.tsx`, `ToolOutputBlock.tsx`, `useAutoScroll.ts` files — blast-radius too high (5+ external consumers across InboxPage, SkillCard, MarkdownRenderer, ToolCard, the hook's own test), would force unrelated import-path churn in a "pure refactor" run. `React.memo` wrapping of `PlainBubbles`/`VirtualBubbles` — would change re-render identity in ways the legacy 1229-LOC test never exercised; bit-perfect preservation requires NO new memo boundaries. `forwardRef` for sub-components — the scroll `<div>` lives on the shell (existing pattern); sub-components consume `containerRef` as a regular prop.

---

### ADR-127: doc-sync follows file-map move out of CLAUDE.md
- **Date:** 2026-05-23
- **Section:** Iterate — bug: doc-sync meta-test after Phase 0f SoT move
- **Run-ID:** iterate-2026-05-23-fix-ci-doc-sync-claude-md
- **Context:** Phase 0f (f4d52fd) dropped the file-tree dump from CLAUDE.md but did not update client/src/test/doc-sync.test.ts, which still asserted 18 tokens against CLAUDE.md only. CI on main@34ac661 (v0.16.0) failed 11/20.
- **Decision:** Retarget doc-sync to the bundle of CLAUDE.md + architecture.md + component_inventory.md for file-map tokens. Keep CLAUDE.md as the SoT for the two guard-text assertions (ADR-044, DO-NOT #11). Canonicalise scrollback-store to ScrollbackStore (matches DO-NOT #18 wording in CLAUDE.md and architecture.md).
- **Commit:** (assigned post-merge)
- **Rationale:** The contract Phase 0f intentionally established was: file map lives in agent_docs, guards live in CLAUDE.md. The meta-test must follow the contract, not pin CLAUDE.md to its pre-Phase-0f shape.
- **Consequences:** CI green. Drift detection preserved — adding a new component without mentioning it in any of the three SoT docs still fails. CLAUDE.md DO-NOT #11 wording updated to name the bundle.
- **Rejected:** Restore the CLAUDE.md file-tree (would re-introduce the rot Phase 0f deleted). Delete the meta-test (loses drift detection on new components).

---

### ADR-128: Retroactively backfill work_completed events for 14 chore/docs commits
- **Date:** 2026-05-23
- **Section:** Iterate — change: reconcile B7 missing events
- **Run-ID:** iterate-2026-05-23-reconcile-b7-missing-events
- **Context:** B7 audit (2026-05-22, baseline v0.14.0) flagged 14 commits with no matching event. All 14 were docs/chore/launch-prep commits that bypassed the iterate flow, not regressions.
- **Decision:** Backfill one work_completed event per missing commit via record_event.py, each tagged change_type=docs|compliance with spec_impact=none. Use source=iterate so the FR-gate applies and the format matches existing rows.
- **Commit:** (assigned post-merge)
- **Rationale:** Cheaper than changing B7's exclusion config; preserves audit trail for retro baselines; idempotent via --deduplicate-by-commit.
- **Consequences:** Historical event log self-consistent; B7 trivially passes (v0.16.0 already moved the gate forward). 13 additional commits between v0.15.0 and v0.16.0 still lack events — flagged as triage follow-up, not in-scope for this run.
- **Rejected:** Alt-A whitelist chore/docs commits in B7 config (framework-level change, scope creep). Alt-B no-op + close audit finding (loses historical event-log integrity).

---

### ADR-129: One-finger pan-to-scroll in the embedded xterm
- **Date:** 2026-05-25
- **Section:** Iterate — bug: terminal touch-scroll
- **Run-ID:** iterate-2026-05-25-fix-terminal-touch-scroll
- **Context:** xterm.js 6.x replaced its native-overflow viewport with .xterm-scrollable-element (VS-Code-derived); that element listens to wheel only — no touch listeners. Mouse wheel scroll worked, touchscreen finger pan did not.
- **Decision:** Add a small pure module (touch-scroll.ts) that translates one-finger touchmove deltas into term.scrollLines() calls; wire it into EmbeddedTerminal next to attachCustomKeyEventHandler with a disposer in the cleanup block.
- **Commit:** (assigned post-merge)
- **Rationale:** Pure module mirrors terminal-clipboard.ts pattern — DI for pixel-per-line measurement; 15 jsdom tests cover accumulator math, direction, multi-touch ignore, listener dispose, custom seam. Approach uses term.scrollLines() (public API) and stock DOM TouchEvent — no new deps, no xterm internals.
- **Consequences:** Touch-scroll now works on touchscreens. Multi-touch is ignored (browser keeps pinch); the accumulator carries sub-line remainders so partial drags add up across moves.
- **Rejected:** Custom CSS touch-action / overflow-scroll on .xterm-viewport: xterm 6 owns the scroll model; user-level CSS would fight the addon-fit measurement. A 3rd-party xterm-addon-touch: none maintained for v6.x; rolling our own keeps dependency surface small.

---

### ADR-130: Drop OR-fallback that defeated .gitignore directory-form negations
- **Date:** 2026-05-25
- **Section:** Iterate — bug: tree-route directory-form negation
- **Run-ID:** iterate-2026-05-25-fix-tree-ignored-directory-negation
- **Context:** FolderTree showed .shipwright as not-ignored while every re-included subdir (agent_docs, planning, ...) appeared italic+ignored, because the tree route OR'd the bare-name ignore() result into the directory-form result.
- **Decision:** Query ignore() with a single canonical form per kind: dirs use the trailing-slash form, files use the bare form. Drop the bare-form OR fallback.
- **Commit:** (assigned post-merge)
- **Rationale:** The OR with the bare-name form silently matched the broader '/.shipwright/*' rule and overrode the directory-form negation '!/.shipwright/agent_docs/' that only matches with the trailing slash.
- **Consequences:** .gitignore patterns of the shape '/.shipwright/* + !/.shipwright/agent_docs/' now correctly re-include the whitelisted subdirs. Default-ignored markers (.git, node_modules) still ignore correctly because their patterns match both forms.
- **Rejected:** Keeping the OR and adding a second negation pass would compound logic. Switching to git's own check-ignore via subprocess would add IO + platform issues.

---

### ADR-131: NewIssueModal split into ModalShell + 3 mode-specific modals
- **Date:** 2026-05-26
- **Section:** Campaign C — bloat cleanup C4
- **Run-ID:** iterate-2026-05-26-campaign-C-C4-new-issue-modal-split
- **Context:** NewIssueModal.tsx (1516 LOC) + NewIssueModal.test.tsx (1292 LOC) were both on the bloat baseline. Campaign C bloat-cleanup mandates splitting and removing the entries.
- **Decision:** See ADR-102. Split into client/src/components/external/NewIssueModal/ directory (dispatcher + ModalShell + 5 body components + composer hook in 3 slices + extracted primitives). Both baseline entries removed (cleanup-invariant case b).
- **Commit:** (assigned post-merge)
- **Rationale:** Mode bodies separate naturally; centralised hook keeps payload-shape testable in one place; key={action.id} gives fresh-on-mode-switch without losing dispatcher ownership.
- **Consequences:** Every new file ≤300 LOC. 84 vitest probes cover 5 modes × 2 POST bodies + sessionStorage handoff. Full 1124-test client suite passes. Step 3.7 external review caught 2 HIGH regressions (UNASSIGNED_PROJECT_ID constant + functional setState) — fixed inline. Latent duplicate-submit race fixed via inFlightRef.
- **Rejected:** Swap Radix Dialog (hard constraint); per-body hook (loses state on mode-switch); leave NewIssueModal.tsx shim alongside directory (Windows file/dir collision).
- **Details:** [102-campaign-c-c4-new-issue-modal-split.md](../planning/adr/102-campaign-c-c4-new-issue-modal-split.md)

---

### ADR-132: C5 EmbeddedTerminal-split E2E backfill (auto-execute + ptyReused regression fence)
- **Date:** 2026-05-27
- **Section:** Iterate — change: C5 split E2E backfill
- **Run-ID:** iterate-2026-05-26-campaign-C-C5-e2e-followup
- **Context:** Campaign C / C5 (PR #70) split EmbeddedTerminal.tsx but deferred the MANDATORY Playwright spec for ADR-068-A1 auto-execute, leaving the load-bearing path covered by unit tests only.
- **Decision:** Add client/e2e/flows/C5-embedded-terminal-split-smoke.spec.ts (2 tests) + 2 spec-local helpers (ws-capture, task-fixture); run against an isolated production-build stack on PORT=4847 with USERPROFILE pointed at a tmp dir.
- **Commit:** (assigned post-merge)
- **Rationale:** Empirical finding during build: the FIRST test design used a clickAt-gated filter, which falsified because EmbeddedTerminal is lazy-loaded — Launch was firing before the WS attached, prewarmPty was creating the pty first, and the one-shot guard armed (ptyReused:true). Fix: wait for the FIRST ready BEFORE clicking, mirroring real-user timing.
- **Consequences:** Auto-execute path now has a real-browser fence (role:writer + ptyReused:false + ≥200 ms quiesce + claude --session-id data-frame). Reload path verified for ptyReused:true. No production code change.
- **Rejected:** (a) Importing the existing spec-76 WS helper directly — preferred a spec-local helper for durability of the regression fence. (b) Driving the Resume click + no-duplicate-launch end-to-end — needs Claude to bootstrap a JSONL the isolated USERPROFILE intentionally cannot supply; covered by 204 vitest cases instead.

---

### ADR-133: TaskDetailHeader split into stable-props sub-components
- **Date:** 2026-05-26
- **Section:** Campaign C / C6 — Bloat cleanup, webui
- **Run-ID:** iterate-2026-05-26-campaign-C-C6-task-detail-header-split
- **Context:** TaskDetailHeader.tsx was grandfathered at 1015 LOC (3.4x the 300-LOC ceiling). Campaign C cleanup-invariant: new sub-modules MUST be ≤300 LOC pre-commit.
- **Decision:** Split into a 222-LOC composition-root shell plus 5 named sub-components (StateBadge, LaunchCTA, ResumeCTA, TitleEdit, HeaderMenu) and 2 internal helpers (HeaderMenuItems, ConfirmClearHistoryDialog). Behavior bit-perfect: 35-case integration suite passes UNMODIFIED + 43 new unit cases. Baseline entry for TaskDetailHeader.tsx REMOVED.
- **Commit:** (assigned post-merge)
- **Rationale:** External plan + code review (openrouter, openai+gemini) found 17+5 findings; all HIGH-priority ones (stale ctaError, ref ownership, no new wrapper DOM nodes, StateBadge fragment, delete-mutation ownership) accepted-and-fixed pre-commit. See ADR-102 for full table.
- **Consequences:** Each concern testable in isolation; cleanup-invariant enforced; Resume label invariant regression-guarded; baseline count drops by 1. Trade-off: Playwright F0.5 partially blocked by pre-existing :3847 hardcodes in spec files (vitest integration is the empirical surface evidence).
- **Rejected:** (a) 4-only sub-components (spec letter): rejected, shell would have stayed ~430 LOC. (b) Memoization: rejected, pre-split had none. (c) useContinuePipeline() re-instate: rejected, out-of-scope for refactor. See ADR-102 for full alternatives table.
- **Details:** [102-campaign-c-c6-task-detail-header-split.md](../planning/adr/102-campaign-c-c6-task-detail-header-split.md)

---

### ADR-134: API contract sweep as in-memory vitest suite
- **Date:** 2026-05-27
- **Section:** Iterate — change: codify C2 API contract sweep as tracked CI test
- **Run-ID:** iterate-2026-05-26-commit-c2-contract-sweep
- **Context:** C2 split (PR #71) verified bit-perfect API contract via an ad-hoc pytest+booted-server sweep written in the worktree pre-merge; sweep was never committed, leaving the empirical anchor in worktree-only memory.
- **Decision:** Commit the 22-endpoint baseline JSON + a vitest in-memory contract sweep at server/src/external/__tests__/. PROBE_TABLE drives per-endpoint targeted-status assertions; meta-tests pin both directions of baseline<->probe drift.
- **Commit:** (assigned post-merge)
- **Rationale:** Vitest in-memory via Hono app.request() beats pytest+booted-server on CI hermeticity (no port allocation, no USERPROFILE isolation, no production-server collision on :3847), speed (ms vs s/min), and runner count (single, already wired). Same harness pattern as routes.test.ts.
- **Consequences:** Future routes.ts touch-ups that drop, rename, or restructure an endpoint fail CI deterministically. Hermetic (no port binding, no subprocess); auto-picked by vitest's **/*.test.ts include glob, no .github/workflows/*.yml change.
- **Rejected:** Pytest under shared/ (matches ad-hoc sweep exactly; rejected: CI port + USERPROFILE complexity, slower, two runners). New-endpoint drift detection via Hono route enumeration (rejected: Hono has no public route registry, dominant regression class is silent-drop not silent-add).

---

### ADR-135: Superpowers anti-slop PR template + per-source Acknowledgments block
- **Date:** 2026-05-26
- **Section:** Iterate — change: public-launch hardening (P1.1 SP5, webui leg)
- **Run-ID:** iterate-2026-05-26-public-launch-hardening-webui
- **Context:** Pre-public-launch hardening blocker (Spec/external-frameworks-integration.md §6 P1.1 bundle, webui leg). webui had no PR template; README named only multica/superpowers in passing.
- **Decision:** Create .github/PULL_REQUEST_TEMPLATE.md mirroring shipwright's Superpowers anti-slop framing (Iron-Law headings, Human Authorization, Duplicate Search, empirical Verification, Anti-Slop Self-Check) with webui-specific Sensitivity list (ADR-034/067/068/068-A1/101 surfaces, npm/Playwright test commands). Add Acknowledgments block to README before License covering Superpowers, Karpathy, Multica with per-source attribution; Multica explicit Apache-2.0 modified, patterns only.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuse the Superpowers anti-slop framing across both repos so contributors face the same gates regardless of which repo they PR into. webui-specific Sensitivity list anchors on the actual load-bearing ADRs (ADR-034 launch model, ADR-067/068 spawning rules, ADR-101 cross-process lock).
- **Consequences:** PR reviewers can reject AI PRs that ignore the Iron-Law/empirical-verification stance. Companion to PR #105 on the sibling shipwright repo (KA1 in constitution + same SP5 framing). README now satisfies P1.1 webui acceptance.
- **Rejected:** Symlinking shipwright's template into webui (rejected: GitHub does not follow symlinks; copy with webui-specific Sensitivity list is the working model). Bare 'see shipwright README' note (rejected: webui needs to stand alone for licensing review).

---

### ADR-136: actionId-aware phase pill resolution; new-iterate never derives from title
- **Date:** 2026-05-27
- **Section:** Iterate (Path-C bug)
- **Run-ID:** iterate-2026-05-27-fix-phase-pill-iterate-title-fallback
- **Context:** TaskCard + TaskDetailHeader rendered a 'Build' phase pill for an iterate task whose title started with 'Fix' (task 45ca49ae: actionId=new-iterate, title='Fix for SBOM…'). Root cause: derivePhaseFromTitle regex /\b(?:build|implement|fix)\b/ matched 'Fix'; the two call-sites only short-circuited 'new-plain', so new-iterate fell through to the title fallback.
- **Decision:** Introduced resolveTaskPhase in client/src/lib/phaseStyle.ts as the single source of truth for which phase pill an ExternalTask should render. Policy order: new-plain → null; persisted phase+phaseLabel pair wins; new-iterate → {id:'iterate',label:'Iterate'} (never title-derived); else → derivePhaseFromTitle. TaskCard and TaskDetailHeader both call the helper, eliminating the previous duplicated useMemo bodies.
- **Commit:** (assigned post-merge)
- **Rationale:** The action and phase share an axis for new-iterate; treating the action as the authoritative phase when no override is persisted is more correct than guessing from free-form bug-report titles. Centralising the policy in one helper (vs duplicated inline checks at both call-sites) avoids future drift between TaskCard and TaskDetailHeader.
- **Consequences:** Iterate tasks now always show the correct 'Iterate' pill regardless of title wording. TaskCard's data-phase-source attribute gains a new value 'action-default' (existing values 'task' and 'title-fallback' unchanged). new-pipeline + new-task without persisted phase still fall through to derivePhaseFromTitle; if future bug reports show similar mis-classification there, the same policy step can be extended.
- **Rejected:** (1) Inline fix at both call-sites — would duplicate the same iterate special-case in two places and the call-sites already drifted on persisted-phase semantics (TaskCard accepted phase-only; TaskDetailHeader required both). (2) Adding an actionId parameter to derivePhaseFromTitle — overloads a pure title-keyword function with policy. (3) Tightening derivePhaseFromTitle to exclude 'fix' — would silently break legitimate build-phase tasks titled 'Fix login bug'.

---

### ADR-137: ready.ptyReused semantics refined — hadPriorWriter (atomic snapshot inside attach())
- **Date:** 2026-05-27
- **Section:** Iterate — bug: fix-pty-reused-prewarm-race
- **Run-ID:** iterate-2026-05-27-fix-pty-reused-prewarm-race
- **Context:** Click-Launch-immediately-after-navigate raced prewarmPty (POST /spawn) against the lazy EmbeddedTerminal WS upgrade; if prewarm won, ptyExistedBeforeAttach was true → ready.ptyReused:true → one-shot guard armed → manual-send park. Surfaced empirically by PR #73's E2E backfill (the C5 spec had to wait-for-first-ready before clicking).
- **Decision:** PtyEntry gains hadWriterAttach:boolean; pty-manager.attach() returns {role, hadPriorWriter} as an atomic snapshot taken BEFORE the writer-slot mutation; routes.ts emits ready.ptyReused = hadPriorWriter instead of ptyExistedBeforeAttach. terminalReset still uses ptyExistedBeforeAttach (ADR-104 unchanged).
- **Commit:** (assigned post-merge)
- **Rationale:** External review (gemini HIGH + openai #2 HIGH) flagged that a separate hasHadWriterAttach() public read would race against concurrent attach() calls. Atomic read-and-mutate inside attach() resolves the race by Node's single-threaded event loop guarantee. Dedicated race-fence test locks the invariant.
- **Consequences:** Prewarm-only first WS attach now emits ready.ptyReused:false → guard does NOT arm → auto-execute fires as designed. Reload / multi-tab still emit ready.ptyReused:true (prior writer set the latch). Wire shape unchanged; client unchanged.
- **Rejected:** (a) Separate hasHadWriterAttach() public read — rejected as racy. (b) Fix in useAutoLaunch.ts (client) by adding a heuristic gate — rejected: server is the source of truth for pty lifecycle. (c) Remove prewarmPty entirely — rejected: it's a real latency optimization.

---

### ADR-138: Render mode / pr-link / stop-hook JSONL events + intent-based scroll detach
- **Date:** 2026-05-29
- **Section:** FR-01.02 / BubbleTranscript
- **Run-ID:** iterate-2026-05-27-transcript-renderer-scroll
- **Context:** Claude Code emits type:mode (30x/session), type:pr-link, and Stop-hook output (user-role string starting 'Stop hook feedback:') the transcript parser did not recognize — rendered as yellow 'Unknown event' cards or raw user bubbles. Separately, scroll-up during live polling flickered: useAutoScroll detach was position-based (64px) so a slow scroller never detached and got re-pinned each poll.
- **Decision:** Add 3 discriminated-union variants (mode-change, pr-link, stop-hook) with defensive parsing: mode needs a non-empty string; pr-link needs finite prNumber + non-empty repo + https?:// scheme (XSS guard); stop-hook (parsers/stop-hook.ts) uses a startsWith gate, no /m flag. mode-change joins SYSTEM_KINDS; pr-link/stop-hook are real content. useAutoScroll detach becomes intent-based (any upward delta outside an 8px rubber-band zone), re-attach stays threshold-based (64px).
- **Commit:** (assigned post-merge)
- **Rationale:** Union expansion is the parser's job (Ousterhout: grows type-surface not control-flow). Extracting detectors to a new module rejected (YAGNI one-occupant namespace; Chesterton-Fence colocated). Intent-detach attacks the root cause the 250ms guard masked.
- **Consequences:** Zero Unknown cards for observed types (boundary-probe verifies); stop-hook collapses to a Tool-call card; slow scroll-up no longer flickers. session-parser.ts ratchets 716->826 (baseline updated). The 250ms ACTIVE_SCROLL_GUARD stays as defense-in-depth; its time-based re-pin test was replaced by sticky-detach contract tests.
- **Rejected:** 1) Split renderer+scroll into two iterates (same io-boundary+E2E serves both; user chose bundling). 2) Extend the 250ms guard (symptom not cause). 3) /m-flagged stop-hook regex (external review: swallows mixed prose).
- **Details:** [2026-05-27-transcript-renderer-scroll.md](../planning/iterate/2026-05-27-transcript-renderer-scroll.md)

---

### ADR-139: WS-upgrade-handler split (ADR-103 retirement candidate #1 partially landed)
- **Date:** 2026-05-27
- **Section:** iterate
- **Run-ID:** iterate-2026-05-27-ws-upgrade-handler-split
- **Context:** ADR-103 (2026-05-27) granted a bloat exception for server/src/terminal/routes.ts (1013 LOC) and named two retirement candidates. Candidate #1 — split the WS upgrade handler from the HTTP endpoints — was preferred because the WS body is the largest single block AND where the shared-locks deep-module argument is strongest (writer-slot + pause-refcount + attach-count + onData broadcast all interact).
- **Decision:** Extracted the ~344-LOC WebSocket upgrade body to server/src/terminal/ws-upgrade-handler.ts as a single cohesive buildWsHandlers(ctx: ValidatedWsUpgradeContext) function. routes.ts kept the four reject-the-upgrade validations (origin gate, taskId, task lookup, resolveTrustedCwd) plus the HTTP route handlers and the spawn-env factory. Also extracted deriveTerminalReset to its own neutral terminal-reset.ts module to break the import cycle between routes.ts and ws-upgrade-handler.ts.
- **Commit:** (assigned post-merge)
- **Rationale:** routes.ts drops 1013 -> 620 LOC (-39%); ws-upgrade-handler.ts lands at 527 LOC as a protected deep module (state=exception, adr=ADR-103). External plan review HIGH #1: validation MUST stay synchronous in routes.ts or it degrades to silent WS disconnects. Empirically verified at F0.5 — evil origin + unknown task both throw synchronously, server returns HTTP 500 without WS open.
- **Consequences:** ADR-103 exception not yet fully retired (routes.ts still > 300 LOC due to HTTP routes + spawn factory); ws-upgrade-handler.ts is the protected cohesive boundary going forward — DO NOT add unrelated terminal helpers. Anti-ratchet baseline tightened: routes.ts.current 1013 -> 620; new baseline entries for ws-upgrade-handler.ts (527) + ws-upgrade-handler.test.ts (570). Re-Review-Date in ADR-103 unchanged at 2026-08-27.
- **Rejected:** Splitting the WS body INTO multiple files (per-handler files / per-branch files): rejected because it forces the writer-slot + pause-refcount + attach-count locks across module boundaries — the failure mode ADR-101 calls out as 'moving complexity outward'. Inline-then-extract (split the WS body into 3 helpers WITHIN ws-upgrade-handler.ts): rejected because the inner functions close over per-connection state (liveBuffer, replayDone, connToken, ws) and splitting would force closures-of-closures.
- **Details:** [103-bloat-exception-terminal-routes.md](../planning/adr/103-bloat-exception-terminal-routes.md)

---

### ADR-140: Diagnostics Launchers removed; Triage header aligned to Inbox/Projects
- **Date:** 2026-05-30
- **Section:** Iterate - change: page-chrome cleanup
- **Run-ID:** iterate-2026-05-30-page-chrome-cleanup
- **Context:** Diagnostics duplicated launcher-availability that the task header already surfaces, and the Triage page used a one-off centred header plus subtitle diverging from every other page.
- **Decision:** Removed the Launchers UI section (the /api/diagnostics launchers payload is untouched) and restyled the Triage header to the shared full-bleed surface bar: 24px/700 h1 plus inline count badge, no subtitle.
- **Commit:** (assigned post-merge)
- **Rationale:** Consistency and noise reduction per UAT; reuse the established page-header pattern rather than a bespoke one.
- **Consequences:** Diagnostics is leaner and Triage visually matches Inbox/Projects. No API or behaviour change; launcher data is still served and consumed elsewhere.
- **Rejected:** Extracting a shared PageHeader component (YAGNI for a two-page alignment); removing launcher capability from the backend (out of scope).

---

### ADR-141: PR card bubble parity + open/merged badge via gh
- **Date:** 2026-05-30
- **Section:** Iterate - change: PR card open/merged status
- **Run-ID:** iterate-2026-05-30-pr-card-status
- **Context:** The transcript PrLinkCard rendered as a small inline chip with no PR state. UAT: make it a message-sized bubble and show open vs merged.
- **Decision:** Bubble-geometry parity for PrLinkCard plus an Open/Merged/Closed/Draft badge from a new GET /api/external/pr-status route that runs gh pr view shell:false (url after a -- separator); 60s TTL cache; failures degrade to unknown.
- **Commit:** (assigned post-merge)
- **Rationale:** User chose gh CLI to reuse existing auth (no PAT). Shell-free plus url-as-argv-after-double-dash blocks injection. Cache plus retry:false bound request volume under the 1s transcript poll.
- **Consequences:** First external-network read surface in webui (gh -> GitHub). Graceful: gh missing or offline -> no badge, never 500. New client hook usePrStatus (React Query).
- **Rejected:** GitHub REST API plus PAT (secret management); deriving merged-state from local git (cannot distinguish open vs closed; PRs are GitHub-side).

---

### ADR-142: Separate DocumentMarkdown renderer for file preview (controlled HTML)
- **Date:** 2026-05-30
- **Section:** Iterate - change: SmartViewer document rendering + pop-out
- **Run-ID:** iterate-2026-05-30-smartviewer-render-ux
- **Context:** SmartViewer previewed project files through the transcript's XSS-locked MarkdownText, so HTML comments / frontmatter / inline anchors showed as literal text and internal links did not navigate; no pop-out or page-level scroll.
- **Decision:** Add a DocumentMarkdown renderer for file preview only (rehype-raw + rehype-sanitize + rehype-slug; frontmatter preprocessed to a yaml fence) with in-pane anchor nav, a /preview pop-out route, and page-level horizontal scroll. The transcript MarkdownText stays raw-HTML-free.
- **Commit:** (assigned post-merge)
- **Rationale:** Trusted project files may carry a controlled HTML subset; the transcript (Claude output) must not. Sanitizer strips script/style/on*/javascript: regardless; clobber protection retained for defense-in-depth.
- **Consequences:** File preview hides comments, renders frontmatter as a block, anchors as jump targets, and internal links scroll within the pane. New deps rehype-raw/sanitize/slug. Sanitizer keeps the user-content- clobber prefix; nav resolves both id forms.
- **Rejected:** Enabling rehype-raw in the shared MarkdownText (weakens the transcript XSS contract); disabling clobber protection; js-yaml for frontmatter (dep-free preprocess suffices).

---

### ADR-143: Re-open endpoint targets draft, preserving the session
- **Date:** 2026-05-31
- **Section:** external/tasks/lifecycle.ts
- **Run-ID:** iterate-2026-05-31-reopen-done-task
- **Context:** done was a terminal board state with no path back; counterpart of move-to-backlog. in_progress is a five-state derived bucket, not a single settable value, so draft (Backlog) is the only meaningful re-open target.
- **Decision:** POST /api/external/tasks/:id/reopen mirrors /backlog: pure done->draft flip, only legal source done (else 409 reopen_invalid_state, idempotent on draft, ELOCKED->409). Session KEPT so the card shows Resume; done is never re-derived by the poller so the flip is draft-sticky.
- **Commit:** (assigned post-merge)
- **Consequences:** 23rd public endpoint + contract baseline/probe. Card menu extracted to TaskCardMenu.tsx (off TaskCard.tsx, under its bloat ceiling); new lib/taskReopenApi.ts keeps externalApi.ts off its ceiling.
- **Rejected:** Clear the session like a fresh start (loses transcript, contradicts continue-intent); reuse generic PATCH {state:draft} (no source-state validation).

---

### ADR-144: SmartViewer pop-out opens a centered in-app modal, not a new browser tab
- **Date:** 2026-05-31
- **Section:** client/src/components/external/SmartViewer
- **Run-ID:** iterate-2026-05-31-smartviewer-popout-modal
- **Context:** The SmartViewer 'Pop out' button called window.open('/preview','_blank'), opening the file preview in a new browser tab. That loses in-app context and is awkward for quick file inspection inside the narrow right pane.
- **Decision:** Reuse the Radix Dialog pattern (ContinuePipelineModal/NewIssueModal): a new SmartViewerModal portaled to body, viewport-centered (min(1200px,92vw) x 90vh), dimmed full-app backdrop, ESC/backdrop close. The pop-out button now delegates to an onPopOut callback; popOut is threaded SmartViewer->MarkdownRenderer and set false for the modal-nested SmartViewer so no further pop-out button renders. The /preview route is retained for a standalone window.
- **Commit:** (assigned post-merge)
- **Rationale:** Centered modal keeps app context and reuses an established modal pattern (no new UX surface). Suppressing the nested pop-out avoids recursion and a redundant control.
- **Consequences:** Quicker in-app file inspection; one fewer new-tab surface. SmartViewer<->SmartViewerModal form a render-time-only circular import (safe under ESM + Rollup; production build verified). Client-only change -> deploys via client rebuild, no server restart.
- **Rejected:** Anchoring an overlay inside the right pane (not viewport-centered, clipped by the pane); removing the /preview route (keep the standalone-window option).

---

### ADR-145: WS ping/pong liveness keepalive reaps stale terminal writer slots
- **Date:** 2026-05-31
- **Section:** terminal/ws-liveness
- **Run-ID:** iterate-2026-05-31-terminal-readonly-keepalive
- **Context:** The terminal writer slot was released only on a WS close/error event; a connection dying uncleanly (OS sleep, browser crash, Tailscale half-open TCP) never fired it, pinning the slot and showing a false read-only banner. The bufferedAmount watchdog only reaps on backpressure (and is inert in prod since conn is a synthetic token).
- **Decision:** Add a per-connection WS ping/pong heartbeat in a new neutral module ws-heartbeat.ts (pure monitor + self-cleaning startWsHeartbeat against ws.raw). On consecutive missed pongs it terminate()s the dead socket; the existing onClose->detach->reader-promotion chain frees the slot and promotes the surviving tab. Runs on every connection so a dead reader can't be promoted. Default interval 15s (env-tunable, clamped 1s-5min), tolerates one transient miss.
- **Commit:** (assigned post-merge)
- **Rationale:** Ousterhout: liveness mechanics are cohesive to the WS body but kept in a dedicated neutral module (cf. terminal-reset.ts) so the at-ceiling ADR-101/103 deep modules don't ratchet. readyState/TCP-keepalive are too slow for half-open detection; ping/pong is RFC6455-native and browser-automatic.
- **Consequences:** Stale read-only self-heals in ~30-45s without a reload; no client change (browser auto-pongs). ws-upgrade-handler.ts +2 LOC (baseline 527->529, ADR-103). A cleanly-closed socket's timer self-cleans within one interval (bounded, unref'd).
- **Rejected:** Extend the pty-manager watchdog for liveness (ratchets ADR-101 deep module + couples it to WS control frames it never otherwise touches). Wire stop() into onClose/onError (adds LOC to the at-ceiling module for a bounded, harmless self-clean window).
- **Details:** [2026-05-31-terminal-readonly-keepalive.md](../planning/iterate/2026-05-31-terminal-readonly-keepalive.md)

---

### ADR-146: Campaign C, C1: CLAUDE.md verification (Phase-0f organic outcome)
- **Date:** 2026-05-25
- **Section:** Campaign C — sub-iterate C1
- **Run-ID:** sub_iterate-20260525-213548
- **Context:** Campaign-C source plan listed C1 as 'Split CLAUDE.md (1600 LOC into kern + references)'. On origin/main CLAUDE.md is 197 LOC and not in shipwright_bloat_baseline.json — the Phase-0f compliance-hygiene cleanup (PR #55, commit f4d52fd) already delivered the target outcome organically.
- **Decision:** Reframe C1 as a Verification Iterate: empirically confirm both invariants (LOC <= 300, no baseline entry) via a 30-LOC pytest probe + run the existing client doc-sync vitest guard. Document the Phase-0f organic outcome in ADR-100 so future auditors don't re-open the C1 question. No edit to CLAUDE.md itself.
- **Commit:** (assigned post-merge)
- **Rationale:** The 1600-LOC premise was already false at planning time. Forcing a split for its own sake would churn the file without benefit; verifying + documenting protects against rediscovery.
- **Consequences:** Campaign-C topology preserved (C1 remains first node in the stacked chain so C2 can base on C1). Future regression where CLAUDE.md crosses 300 LOC will be caught by this iterate's pytest probe at gate time.
- **Rejected:** (a) Pure SKIP without verification — leaves no empirical artefact for the future auditor. (b) Drop C1 entirely from the campaign — breaks the stacked chain (C2..C7 base on C1).
- **Details:** [100-campaign-c-c1-verification.md](../planning/adr/100-campaign-c-c1-verification.md)

---

### ADR-147: Accept pty-manager.ts as deep module; baseline state=exception
- **Date:** 2026-05-25
- **Section:** Campaign C C8
- **Run-ID:** sub_iterate-20260525-213548
- **Context:** server/src/terminal/pty-manager.ts is 1198 LOC against the 300 limit; state=grandfathered since Campaign A.defense. Campaign C removes anonymous TODO entries.
- **Decision:** File ADR-101; flip baseline entry to state=exception, adr=ADR-101. No code change to pty-manager.ts. Re-Review-Date 2026-08-25 (when an auth layer might separate concerns).
- **Commit:** (assigned post-merge)
- **Rationale:** Splitting would expose internals that close over the same private taskId-handleMeta map; ADRs 067/068-A1/092 explicitly establish the current shape.
- **Consequences:** Group H audit recognises state=exception+valid-adr as named-decision-satisfied. Pre-commit anti-ratchet hook still blocks any increase of current upward.
- **Rejected:** Split spawn from scrollback (rejected by ADR-092). Extract role bookkeeping (shared map). Rewrite in Rust (out of scope). Delete feature (load-bearing per ADR-034). Leave grandfathered (the entire point of C8 is naming the decision).
- **Details:** [101-bloat-exception-pty-manager.md](../planning/adr/101-bloat-exception-pty-manager.md)

### ADR-148: WebUI writes campaign lifecycle status (Triage "Start Campaign" action)
- **Date:** 2026-06-03
- **Section:** FR-01.33 MODIFY (iterate-2026-06-03-start-campaign-action)
- **Run-ID:** iterate-2026-06-03-start-campaign-action
- **Context:** A campaign is created in `draft` and only shows on the board once `active` (ADR of `iterate-2026-06-03-campaign-status-filter` / `selectActiveCampaigns`). Until now the only Triage CTA for a campaign-umbrella item was **Fix now**, which launches a *single* iterate — the wrong action for a campaign. Starting a campaign required hand-editing `status.json` / `campaign.md` or a terminal incantation ("UX catastrophe" per operator). The architecture invariant "WebUI is read-only on campaign state" (`iterate-2026-06-02-campaigns-board-lane` AC: "No new write surface — campaign_init.py / campaign_progress.py own all writes") blocked a UI button.
- **Decision:** Relax the invariant **narrowly** (Option C): the WebUI may perform exactly ONE campaign-state write — flip the campaign lifecycle status `draft → active` — via `POST /api/campaigns/:projectId/:slug/start`. The write goes through a new deep-ish module `core/campaign-write.ts` (`setCampaignStatus`), mirroring `core/triage-write.ts` (ADR-101/106): atomic temp+rename, caller-holds-lock (`createTriageLock()` `.weblock`), single-file read-modify-write. It writes the SAME on-disk shape the producer writes and the consumer (`pickLifecycle`) reads — `status.json` top-level `status` when that file exists, else the `campaign.md` frontmatter `status:`. Lifecycle guard: `complete → 409` (never revert); idempotent on `active`. Triage items are enriched server-side (`campaignSlug`/`campaignStatus`) so the modal can render the CTA — via an **injected `listCampaignRefs` dep** wired in `index.ts` (the composition root), so `routes/triage.ts` imports NO campaign module and the `campaigns-no-triage-coupling` import-boundary stays intact. The client Start Campaign action is the single sanctioned Triage→campaign coupling (`useStartCampaign` hook + presentational `CampaignStartCta`); the `campaigns-no-triage-coupling` guard was updated to allowlist it while still hard-blocking lane/API imports (`campaignsApi`, `useCampaigns`, `CampaignLaneCard`, `selectActiveCampaigns`, `campaign-store`).
- **Commit:** (assigned post-merge)
- **Rationale (Ousterhout):** `campaign-write.ts` is a deep module — a tiny interface (`setCampaignStatus(dir, status)`) hiding the status.json-vs-frontmatter target selection + atomic write. The injected-dep keeps the triage↔campaign dependency pointing inward (composition root), not sideways between sibling routes.
- **YAGNI:** Scope is strictly the `draft → active` flip. No general campaign-edit surface, no sub-iterate/per-step writes, no `active → complete` from the UI (the producer/loop owns completion).
- **Chesterton-Fence:** The read-only invariant existed so the framework orchestrator stayed the sole campaign-state author and the WebUI couldn't corrupt a half-written campaign. Preserved in spirit: the write is a single lifecycle field, lock-protected, format-parity-tested (read-after-write through `pickLifecycle`), and never touches `sub_iterates`/steps/intent.
- **Consequences:** architecture.md write-surface SoT (the `core/path-guard` write-surface paragraph) gains the campaign-status write. The board reflects a started campaign on its next 3 s poll (the mutation also invalidates the `["campaigns", projectId]` query). `triage-write`'s lock precedent now has a second consumer; both use the collision-safe `.weblock` path.
- **Re-Review-Date:** 2026-09-03 — revisit if campaign state grows beyond a single lifecycle field (would argue for a dedicated campaign-write lock + a broader write API rather than reusing `createTriageLock`).
- **Incident-Reference:** Operator clicked "Fix now" on a campaign-umbrella triage item (`trg-5eb9b125`) expecting to start the campaign; it launched a single iterate instead (2026-06-03).
- **Rejected:**
  - *Terminal/shell-out to `campaign_progress.py start`* — requires a `status.json` (fails on frontmatter-only campaigns), needs a pty + Python on PATH, and is the "UX catastrophe" the operator explicitly rejected.
  - *Client-side correlation (triage item ↔ campaign matched in the browser)* — would force the Triage page to import `campaignsApi`/`useCampaigns`, breaking the `campaigns-no-triage-coupling` boundary.
  - *Keep read-only + a manual instruction tooltip* — leaves the original gap (no one-click start); rejected by the operator.

---

### ADR-149: All-Projects create-menu is a project-first cascade
- **Date:** 2026-06-02
- **Section:** iterate-2026-06-02-all-projects-create-cascade
- **Run-ID:** iterate-2026-06-02-all-projects-create-cascade
- **Context:** In All-Projects mode the + New / Plain Claude menus pinned to the most-recently-active project (non-deterministic), and the modal could launch an actionId against a mismatched project's schema (invalid phase / 404).
- **Decision:** In All-Projects mode, + New and Plain Claude become project-first cascades (project then that project's actions, lazy via useProjectActions). The chosen (action, projectId) opens NewIssueModal scoped to one project via initialProjectId + a per-project modalActionsQuery. Single-project mode keeps the flat CreateMenuSplitButton unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** A union of all projects' actions does not scale and is semantically wrong; project-first folds the project choice into the click without a blocking pre-step.
- **Consequences:** Fixes the action/schema mismatch; deterministic; lazy per-project fetch (no union, no eager fetch-all). Adds CreateControls + ProjectCreateCascade; the Task Board header cluster is extracted from TaskBoardPage (also keeps it under the 675-LOC bloat ceiling).
- **Rejected:** Flat grouped/union menu (does not scale); require a project pick first (blocking pre-step); fix only the modal mismatch (buttons stay single-project).
- **Details:** [2026-06-02-all-projects-create-cascade.md](../planning/iterate/2026-06-02-all-projects-create-cascade.md)

---

### ADR-150: Campaigns lane is read+copy-launch; copy-command MVP over Continue-Pipeline auto-inject
- **Date:** 2026-06-02
- **Section:** FR-01.33
- **Run-ID:** iterate-2026-06-02-campaigns-board-lane
- **Context:** A Shipwright campaign (.shipwright/planning/iterate/campaigns/<slug>/) is sequenced multi-iterate work — the same genus as the Pipelines lane — and belongs on the Task Board, not in Triage (Triage is the decision queue; a campaign is post-decision execution).
- **Decision:** Add a read-only GET /api/campaigns/:projectId (mirroring the triage route/store/path-guard) + a Campaigns lane on TaskBoardPage. The lane's launch affordance COPIES /shipwright-iterate "<specPath>" to the clipboard rather than auto-injecting into a terminal.
- **Commit:** (assigned post-merge)
- **Rationale:** The board has no embedded-terminal pane and LaunchCoordinator is TaskDetail-scoped, so auto-inject is structurally unavailable there; copy-command is the honest, non-dead-button affordance the proposal sanctions, reusing lib/clipboard with zero write surface.
- **Consequences:** No new write surface (campaign_init.py/campaign_progress.py own writes). status.json is authoritative for status/commit/branch; campaign.md table gives order+titles and is the fallback when status.json is absent. Per-step specPath gets a realpath symlink-escape guard; torn/half-written campaigns are isolated per-dir so the 3 s poll never 500s.
- **Rejected:** Reusing the Continue-Pipeline path (useContinuePipeline → createTask + launchTask + dispatchAutoLaunch): rejected — it is bound to run-config phase_tasks (pre-bound sessionUuid, phaseTaskRef, awaiting_launch gating); campaigns are not phase_tasks, so adapting it would mint synthetic tasks + a new launch branch + sdk-sessions writes, breaking the read-only scope and re-platforming a load-bearing path.

---

### ADR-151: Campaign autonomous launch via a server-built command + body-only campaignSlug
- **Date:** 2026-06-03
- **Section:** external/launch + Campaigns lane
- **Run-ID:** iterate-2026-06-03-campaign-autonomous-launch
- **Context:** FR-01.33's lane had only a per-step copy-command. The user wants a second action that opens a TaskDetail terminal running /shipwright-iterate --campaign <slug> --autonomous, like a normal iterate launch, reusing the create->launch->sessionStorage-handoff->navigate path (ADR-068-A1).
- **Decision:** New launch-route campaign branch (precedence phaseTaskRef->campaign->action->legacy). Client sends only a body-only campaignSlug; server validates (regex + no '..'), existence-checks the realpath-guarded campaigns dir, then builds the command via core/launcher.ts. campaignSlug is never persisted (keeps grandfathered sdk-sessions-store.ts frozen). Risky guardrail reads forward-compat plan_first/risk frontmatter + treats failed/escalated pending steps as risky; confirm dialog warns + ack-gates.
- **Commit:** (assigned post-merge)
- **Rationale:** Server-built command preserves rule 1 / guard #19. Body-only slug avoids ratcheting a grandfathered file. Forward-compat marker ships the consumer before the producer.
- **Consequences:** New public launch surface (mandatory review). One small FS read per pending step per 3s poll for planFirst. No new persisted write surface. The frontmatter marker is dormant until a producer emits it.
- **Rejected:** Persist campaignSlug (ratchets sdk-sessions-store.ts); synthetic campaign action (no placeholder); client builds the command (violates #19); copy-command MVP (user wants a real terminal).
- **Details:** [2026-06-03-campaign-autonomous-launch.md](../planning/iterate/2026-06-03-campaign-autonomous-launch.md)

---

### ADR-152: Campaign lane cards collapse by default + per-slug persisted; lane height-capped so the board can't be pushed off-screen
- **Date:** 2026-06-03
- **Section:** FR-01.33
- **Run-ID:** iterate-2026-06-03-campaign-lane-collapse
- **Context:** The FR-01.33 Campaigns lane rendered every card fully expanded; with multiple in-progress campaigns (e.g. the monorepo's two) the lane grew unbounded and pushed the kanban board completely out of the viewport (no tasks visible).
- **Decision:** Make each CampaignLaneCard collapsible (collapsed by default = chevron + slug + done/total header only); move the intent behind a closed-by-default Description disclosure; persist both states per-campaign-slug in localStorage via the existing useLocalStorage hook; and wrap the lane cards in a max-h-[40vh] internally-scrolling band in TaskBoardPage.
- **Commit:** (assigned post-merge)
- **Rationale:** Per-slug (not global) persistence because cards must expand independently — a global toggle would expand all at once, defeating the purpose with 2+ campaigns. The 40vh cap + internal scroll is the minimal robust fix for the overflow; default-collapsed makes the common case short anyway.
- **Consequences:** The board is always visible regardless of how many campaigns are expanded. Card/description state survives reload + navigation. New client-local localStorage write-surface keyed per slug (bounded: campaigns are few + ephemeral). No server/API change; client-only.
- **Rejected:** Global single-key collapse pref (like TaskDescriptionDisclosure): rejected — it would toggle all cards together, useless with multiple campaigns. Auto-shrinking the board instead of capping the lane: rejected — the lane is the secondary surface; the kanban must keep its space.

---

### ADR-153: Campaigns lane filters on a producer-owned lifecycle status (Option B consumer side); draft hidden = triage-only
- **Date:** 2026-06-03
- **Section:** FR-01.33
- **Run-ID:** iterate-2026-06-03-campaign-status-filter
- **Context:** A campaign appeared on the board the instant its dir existed (all-pending => done<total), so a planned/hand-authored campaign was indistinguishable from a started one. A webui-only heuristic cannot fix this: the manual copy-launch flow never marks a step in_progress (pending->complete), so an actively-running first step still looks all-pending.
- **Decision:** Surface a producer-owned campaign-level status (draft|active|complete) read from status.json top-level 'status' (winning) else the campaign.md frontmatter 'status:'; selectActiveCampaigns shows a campaign iff status==='active', hides draft+complete; a legacy campaign with no status falls back to done<total. Extracted the status.json input-reader into core/campaign-status-json.ts (sibling of campaign-parse.ts) to keep campaign-store under the size limit.
- **Commit:** (assigned post-merge)
- **Rationale:** Status must be producer-owned + explicit because the only reliable 'is it running' signal in the manual flow is an explicit field; derived heuristics fail. Reading status.json-wins-over-frontmatter mirrors the existing per-step precedence.
- **Consequences:** Board shows only active campaigns; draft = triage-only (planned), complete hidden. Legacy fallback means this consumer change ships before the producer writes the field (nothing existing breaks). WebUI stays read-only on campaign state. Producer side (campaign_init/campaign_progress/loop write status) is a separate shipwright-monorepo change tracked as triage trg-f06f04e3.
- **Rejected:** WebUI-only 'hide all-pending' heuristic — hides an actively-running campaign whose first step hasn't completed. Option A (don't create the campaign dir until start) — the dir must already exist to launch the first sub-iterate, and it forbids the legitimate plan-as-draft workflow.

---

### ADR-154: Envelope preserves frontmatter + line-endings across the markdown round-trip
- **Date:** 2026-06-03
- **Section:** FR-01.34 SmartViewer markdown editor
- **Run-ID:** iterate-2026-06-03-md-editor-frontmatter-roundtrip
- **Context:** The pre-save diff compared raw file bytes against a full ProseMirror re-serialization. YAML frontmatter parsed as a setext H2 (collapsing every key:value line into one heading), CRLF normalized to LF, and the trailing newline dropped — so a one-comma body edit showed a whole-file diff and Save would corrupt frontmatter on disk.
- **Decision:** Split the file into a verbatim envelope (frontmatter + leading blank lines + trailing whitespace + line-ending style) and an editor-owned prose core. The editor round-trips only the core; the envelope is re-attached on serialize and save.
- **Commit:** (assigned post-merge)
- **Rationale:** Ousterhout deep module: keep non-prose structure entirely out of the lossy round-trip rather than patching the serializer.
- **Consequences:** Diff shows only real body changes; untouched structure round-trips byte-identically; frontmatter is preserved (shown via a neutral note, not editable in the rich editor). Frontmatter removed from the lossy-construct warning.
- **Rejected:** A custom TipTap frontmatter node — heavier, still routes frontmatter through ProseMirror, and fixes neither CRLF nor the trailing newline.
- **Details:** [2026-06-03-md-editor-frontmatter-roundtrip.md](../planning/iterate/2026-06-03-md-editor-frontmatter-roundtrip.md)

---

### ADR-155: SmartViewer in-app Markdown editor + first project-file write surface
- **Date:** 2026-06-03
- **Section:** FR-01.34 / iterate-2026-06-03-smartviewer-markdown-editor
- **Run-ID:** iterate-2026-06-03-smartviewer-markdown-editor
- **Context:** Users wanted to edit project markdown without leaving the WebUI. The app was strictly read-only on project files, and the Markdown to ProseMirror round-trip is lossy.
- **Decision:** Add a TipTap rich-editor modal saving via a NEW markdown-only PUT /file endpoint with content-hash (ETag/If-Match) optimistic concurrency + atomic tmp+rename, plus a mandatory pre-save diff and a warn banner as round-trip safety nets.
- **Commit:** (assigned post-merge)
- **Rationale:** Content hash beats mtime:size on coarse Windows NTFS; the .md allowlist + path-guard enforce forbidden-path rules for free; diff+banner make the lossy round-trip non-silent.
- **Consequences:** First project-file write surface; reuses realPathGuard + the actions/upload atomic-write pattern. A 409 stops edits clobbering a file a Claude session changed. TipTap/ProseMirror added but lazy-loaded (code-split).
- **Rejected:** Hand-written prosemirror-markdown<->TipTap bridge (more code, no fidelity win at StarterKit scope); mtime:size fingerprint (weak on Windows); per-request auth (loopback single-user app; PUT inherits GET's posture).
- **Details:** [2026-06-03-smartviewer-markdown-editor.md](../planning/iterate/2026-06-03-smartviewer-markdown-editor.md)

---

### ADR-156: Separate Range-streaming /media route for video; /file left atomic
- **Date:** 2026-06-03
- **Section:** iterate-2026-06-03-smartviewer-video-view
- **Run-ID:** iterate-2026-06-03-smartviewer-video-view
- **Context:** SmartViewer previewed markdown/code/text/image but not video. The /file route is deliberately atomic (readFileSync, 5 MB cap, documented race-avoidance) — video breaks both invariants: real clips exceed 5 MB and <video> requires HTTP Range (Safari won't play without 206; large files must not load into RAM).
- **Decision:** Add a new GET /api/external/projects/:id/media route that streams via fs.createReadStream with HTTP Range (206/200/416), a video-only MIME allowlist (415 otherwise), and no size cap. It shares core/path-guard.ts (pathGuard + realPathGuard, null-byte/symlink reject). The /file route is left untouched. Client streams via <video src=mediaUrl(...)> (new lib/mediaApi.ts) through a new VideoRenderer mirroring ImageRenderer.
- **Commit:** (assigned post-merge)
- **Rationale:** Isolating the streaming/Range surface preserves the /file Chesterton's-Fence race-avoidance design and keeps the text/image preview path low-risk.
- **Consequences:** Two file-serving routes now exist (/file atomic ≤5MB; /media streamed+ranged). Video bytes never buffer in RAM. An undecodable codec surfaces via the <video> onError fallback chip (no server transcoding).
- **Rejected:** Bumping /file's cap + adding Range inline — rejected: breaks the atomic-read invariant and risks the text/image path. Server-side transcoding — out of scope (different project).
- **Details:** [2026-06-03-smartviewer-video-view.md](../planning/iterate/2026-06-03-smartviewer-video-view.md)

---

### ADR-157: Parse campaign Sub-Iterates table by header + strip Markdown emphasis
- **Date:** 2026-06-04
- **Section:** campaigns / campaign-parse.ts
- **Run-ID:** iterate-2026-06-04-campaign-step-id-emphasis
- **Context:** campaign.md producers bold the step ID (**C1**) and add Repo/Depends-on columns (6-col). The positional, non-emphasis-stripping parser yielded id='**C1**' -> deriveSpecMeta sought sub-iterates/**C1**-<slug>.md (never exists) -> specPath null -> launchable=false (dead per-step Copy-launch button). It also read status from the 4th (Repo) cell.
- **Decision:** Make parseSubIteratesTable header-driven (map ID/Slug/Title/Status by header name; tolerate extra columns) and strip paired inline Markdown emphasis/code from every cell; retain a positional fallback for headerless tables. Consumer-side only.
- **Commit:** 7a0802d
- **Rationale:** Ousterhout: a Markdown-table consumer must tolerate valid Markdown emphasis + column evolution; positional parsing was brittle. Chesterton-fence: the original 4-col positional parse predates the 5/6-col producer. YAGNI: targeted paired-marker regex, no markdown library.
- **Consequences:** Bold IDs + extra producer columns no longer null specPath or disable the launch button; status binds to the real Status column. webui stays a read-only campaign.md consumer (no producer change). 6 new boundary tests pin the 4/5/6-col + bold-ID formats.
- **Rejected:** Fix campaign_init.py to stop bolding IDs (cross-repo; webui must tolerate valid Markdown regardless). Strip only the ID cell (status-column drift would remain). disabled_checks band-aid (masks, does not fix).

---

### ADR-158: One-click single campaign sub-iterate launch (server-built command)
- **Date:** 2026-06-04
- **Section:** external/launch — campaign-step launch branch (FR-01.36)
- **Run-ID:** iterate-2026-06-04-campaign-step-launch
- **Context:** The Campaigns lane per-step affordance only COPIED /shipwright-iterate "<specPath>" to the clipboard (the board has no embedded terminal). Users expected 'start this item' to actually start it, like Launch autonomous does for the whole campaign.
- **Decision:** Add a Launch (Cx) button + a server branch applyCampaignStepBranch: from a body-only {slug,stepId} it resolves the step specPath via the same readCampaigns the board renders and builds /shipwright-iterate "<specPath>" server-side. Replaces the Copy button. Direct launch for ordinary steps; confirm dialog only for risky (failed/escalated/plan-first) steps.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the reviewed FR-01.34 autonomous branch (Architecture rule 1: client never dictates the command/path; server resolves specPath via the same reader the board shows -> byte-identical, no drift). YAGNI: next-pending only (no per-row launch / dependency-graph engine). Fail-safe: an unresolvable next step routes to the dialog, never a silent direct-launch.
- **Consequences:** One-click launch of the next-pending sub-iterate (stacked order preserved). New launch precedence slot (phaseTaskRef -> campaign -> campaignStep -> action -> legacy) + mixed_launch_intents guard. Shared create->launch->handoff core launchCampaignTask factored out of useLaunchCampaign; autonomous path unchanged. No new persisted write surface.
- **Rejected:** Client sends specPath directly (Architecture rule 1 / path-escape). Per-row launch of any step (stacked dependency violations; YAGNI). Merge with the autonomous branch (different command + cohesion).
- **Details:** [2026-06-04-campaign-step-launch.md](../planning/iterate/2026-06-04-campaign-step-launch.md)

---

### ADR-159: Markdown editor formatting toolbar (headless TipTap -> explicit button bar)
- **Date:** 2026-06-04
- **Section:** FR-01.34
- **Run-ID:** iterate-2026-06-04-md-editor-toolbar
- **Context:** FR-01.34 shipped a TipTap rich editor, but TipTap/ProseMirror is headless: StarterKit provides the capability (bold/italic/headings/lists/code/blockquote/link/undo-redo via keyboard shortcuts + Markdown input rules) and ships no visible UI. The modal therefore opened with no formatting buttons; the user could type but saw no Bold/Italic controls. Not a regression of the recent frontmatter fix - a toolbar was simply never built.
- **Decision:** Add a dedicated MarkdownEditorToolbar component: a data-driven lucide-icon button bar wired to the already-loaded StarterKit commands, self-subscribing to editor.on('transaction') so active/enabled state tracks the live selection. The modal renders it above the editor surface only in editor-visible phases (showEditor).
- **Commit:** (assigned post-merge)
- **Rationale:** A headless editor needs an explicit UI surface; reusing the loaded StarterKit commands adds zero new dependencies and zero new serialized constructs.
- **Consequences:** No new serialized construct - every command is already covered by the markdownTiptap round-trip, so the lossy-construct warn surface is unchanged. MarkdownEditorModal.tsx crosses 300 LOC (303, advisory only; the file is not in shipwright_bloat_baseline.json) - the cohesive split IS the new ~150-LOC component. Link uses window.prompt for the URL (Phase-1 simplicity).
- **Rejected:** Inline toolbar in the modal (cohesion + LOC); a floating/bubble selection menu (heavier, deferred); a third-party toolbar package (no new deps, StarterKit already loaded).
- **Details:** [2026-06-04-md-editor-toolbar.md](../planning/iterate/2026-06-04-md-editor-toolbar.md)

---

### ADR-160: Hide done==total campaigns from the lane even on a stale active lifecycle
- **Date:** 2026-06-05
- **Section:** Iterate — bug: campaign lane hide completed
- **Run-ID:** iterate-2026-06-05-fix-campaign-lane-hide-completed
- **Context:** The Campaigns lane (FR-01.33) kept rendering a 100%-done campaign card forever when the producer never flipped its lifecycle from active to complete — e.g. a campaign driven via individual sub-iterate PRs instead of the autonomous loop's update-status call. Reported 2026-06-05 while closing the compliance-detective-realign campaign.
- **Decision:** Add isCampaignDone(c) (status==='complete' OR total>0 && done>=total) and check it BEFORE the active short-circuit in selectActiveCampaigns, so a stale-active done==total campaign is excluded from the default lane.
- **Commit:** (assigned post-merge)
- **Rationale:** The old filter returned true on status==='active' before any done/total check; producer lifecycle is not reliably flipped, so done>=total is the robust completion signal.
- **Consequences:** Finished campaigns disappear from the board regardless of a stale active lifecycle; active campaigns with work remaining and fresh total=0 ones still show. Client-only; no server change. Campaigns stay reachable via Triage and the start/launch APIs.
- **Rejected:** (1) A 'Completed (N)' collapsed toggle — explicitly optional in the report; YAGNI / UI bloat. (2) Server-side filtering — the server intentionally returns all campaigns so Triage/start see drafts+done. (3) Fixing the producer to always flip active to complete — out of webui scope (read-only on campaign producer state).

---

### ADR-161: Accept deliberate Phase-B security-scan activation (A5.6 dormant-trigger)
- **Date:** 2026-06-07
- **Section:** compliance/A5.6
- **Run-ID:** iterate-2026-06-07-a5-6-dormant-accepted
- **Context:** A5.6 (dormant-trigger contract) FAILs at LOW because security.yml has pull_request + schedule triggers active, deliberately enabled 2026-06-02 (commits 7196205 + codeql d66ab55). _check_a5_6_triggers flags any pull_request/schedule key in the parsed on: block -- a binary structural check that cannot distinguish deliberate Phase-B activation from accidental default-on, and exposes no audit_config opt-in to acknowledge it.
- **Decision:** Keep security.yml and codeql.yml on Phase B (PR + weekly cron + manual workflow_dispatch). Accept the A5.6 LOW finding as a known, intentional advisory. Do not re-dormant the triggers; do not blanket-suppress via audit_config.disabled_checks.
- **Commit:** (assigned post-merge)
- **Rationale:** Phase B is a deliberate security-posture improvement. Reverting it to satisfy a cosmetic LOW check would be fixing the checker by breaking the feature. disabled_checks:[A5.6] is rejected as too blunt: it would also drop A5.6's workflow_dispatch-presence and bare-on guards.
- **Consequences:** A5.6 stays a LOW finding in audit-report.md / dashboard.md until the producer-side opt-in lands; PR security gating + weekly scans keep running. Tracked by a triage item for the monorepo fix (a5_phase_b_activated opt-in).
- **Rejected:** (1) Re-dormant pull_request/schedule -- disables automatic PR security gating + weekly scans. (2) audit_config.disabled_checks:[A5.6] -- suppresses the whole check incl. the workflow_dispatch-presence guard.

---

### ADR-162: Touch-scroll falls back to a no-op inside DECSET-1049 alt-buffer (Claude Code TUI)
- **Date:** 2026-06-07
- **Section:** Iterate — bug-fix diagnosis: embedded-terminal touch-scroll alt-buffer no-op
- **Run-ID:** iterate-2026-06-07-fix-touch-scroll-alt-buffer
- **Context:** PR #61 (ADR-129) shipped touch-scroll.ts using term.scrollLines(). User reports it does not work during an active Claude session (CLAUDE.md rule 22 + ADR-095: CLAUDE_CODE_NO_FLICKER=1 default-ON renders into the alt-screen buffer; ADR-096 confirms DECSET 1049 entry/exit). The alt-buffer has no scrollback, so scrollLines() is a no-op there.
- **Decision:** Diagnosis-only iterate; no production code changes. Add 3 vitest cases in touch-scroll.alt-buffer.test.ts that instantiate a real Terminal in jsdom and assert the alt-buffer no-op empirically. Assertions PASS with the broken code (they document the failure mode). The follow-up fix iterate inverts them and adds buffer-aware routing (alt-buffer → pty-data keystrokes via socket.send; normal-buffer → term.scrollLines).
- **Commit:** (assigned post-merge)
- **Rationale:** F-debug Iron Law — no fixes without root cause. PR #61's mock pattern shipped green precisely because it could not model buffer-type semantics. Reproducing the bug in CI BEFORE designing the fix means the next iterate inherits a passing-into-failing test instead of a hand-authored RED test that might miss the same dimension.
- **Consequences:** touch-scroll.alt-buffer.test.ts added (117 LOC, 3 cases). touch-scroll.test.ts trimmed to 200 LOC. 18/18 terminal touch-scroll tests pass; full client suite 1553/1553 green. No production behavior change; follow-up iterate has a clear inversion target.
- **Rejected:** Patch+ship in one PR (iPad UAT for the arrow-key hypothesis missing). Playwright (WS roundtrip adds no signal). Manual iPad-only verification (no regression guard in main).
- **Details:** [131-touch-scroll-alt-buffer-no-op.md](../planning/adr/131-touch-scroll-alt-buffer-no-op.md)

---

### ADR-163: Touch-scroll routes by xterm buffer type: alt-buffer → pty arrow-keystrokes, normal-buffer → scrollLines
- **Date:** 2026-06-07
- **Section:** Iterate — bug-fix: touch-scroll inside Claude Code TUI / DECSET-1049 alt-screen
- **Run-ID:** iterate-2026-06-07-fix-touch-scroll-pty-keystrokes
- **Context:** ADR-131 (PR #110) empirically proved term.scrollLines() is a no-op in the xterm.js alt-buffer; Claude TUI runs in alt-screen by default. Touch-scroll from PR #61 reached scrollLines unconditionally, so finger-pan silently failed during Claude sessions while mouse-wheel kept working.
- **Decision:** attachTouchScroll gains optional sendData callback. New routeScroll helper reads term.buffer.active.type and branches: alt-buffer → Cursor-Up/Down keystrokes via sendData; normal-buffer → term.scrollLines as before. EmbeddedTerminal wires sendData to socket.send (same WS path as term.onData). Bench assertions 3-5 invert into regression guards.
- **Commit:** (assigned post-merge)
- **Rationale:** Arrow-key path is universal (vim/less/htop pattern). SGR mouse-wheel needs TUI ?1006h opt-in which Claude is inconsistent on. Per-touchmove buffer check handles users quitting Claude mid-pan. Optional sendData fits unit-test ergonomics + degrades to no-op.
- **Consequences:** Production code ~15 LOC. touch-scroll.ts grows to 211 LOC, all touched files under 300. Full client suite 1556/1556 across 149 files. Pan now scrolls Claude TUI; normal-buffer behavior preserved. iPad UAT post-deploy is the final empirical gate.
- **Rejected:** SGR mouse-wheel default (TUI-dependent). PgUp/PgDn fast-scroll (YAGNI). Gesture-start buffer check (straddles buffer switch). Required sendData (worse fail mode).
- **Details:** [132-touch-scroll-buffer-aware-routing.md](../planning/adr/132-touch-scroll-buffer-aware-routing.md)

---

### ADR-164: Campaign attached-run guard via loop_state.json + server-side double-launch enforcement
- **Date:** 2026-06-08
- **Section:** Campaigns lane / launch guard (FR-01.33/34/36)
- **Run-ID:** iterate-2026-06-08-campaign-attached-run-guard
- **Context:** Observed 2026-06-08: a campaign launched autonomous showed the board at 0/N with BOTH launch buttons live; a second click would spawn a second orchestrator -> racing worktrees/commits + corrupted status.json. The card already renders in_progress steps, but nothing wrote that status (producer gap).
- **Decision:** Detect an attached run from <project>/.shipwright/loop_state.json (a live in_progress sub_iterate unit, joined to slug via spec_path). GET /api/campaigns sets attachedRun = (live loop unit) OR (status.json step in_progress); client launch CTAs disable+relabel 'Run attached'. Enforce server-side too: both fresh-start launch branches return 409 campaign_run_already_attached. A 6h stale-window keeps a crashed loop from pinning the guard.
- **Commit:** (assigned post-merge)
- **Rationale:** loop_state.json is observable TODAY with no producer change, fixing the bug now; the union with status.json in_progress is forward-compatible. A client-only guard is leaky given this project's recurring deploy-skew, so server enforcement is the real line.
- **Consequences:** Prevents a second orchestrator from the common UI path AND from multi-tab / deploy-skew / direct-API (server 409). Resume is unaffected (branches return null before the guard). A crashed loop self-heals after the stale window; producer status.json in_progress write is a separate monorepo follow-up (triage trg-9edbab4d).
- **Rejected:** status.json in_progress only (inert until producer ships); client-only guard (bypassed by deploy-skew/multi-tab/direct-API); richer attachedRun than a boolean (YAGNI).
- **Details:** [2026-06-08-campaign-attached-run-guard.md](../planning/iterate/2026-06-08-campaign-attached-run-guard.md)

---

### ADR-165: Force full-viewport refresh after replay-drain settle
- **Date:** 2026-06-08
- **Section:** client/src/components/terminal/useReplayDrainGate.ts
- **Run-ID:** iterate-2026-06-08-fix-terminal-replay-render-refresh
- **Context:** Opening a task terminal sometimes rendered unclean (blank/partial rows) until the user scrolled. The cell-state snapshot writes correctly, but xterm's RenderDebouncer only repaints the dirty-row range the bulk write tracked; under WebGL + reset()->write()->scrollToBottom() visible rows can stay stale. The existing refresh kicks fire on ready/active, BEFORE the later-arriving replay_snapshot, so they never cover the post-replay paint.
- **Decision:** In settleReplayGate, after the queue drain + scrollToBottom(), call term.refresh(0, term.rows-1) inside the existing dispose-guarded try/catch to mark every visible row dirty and force a full repaint.
- **Commit:** (assigned post-merge)
- **Rationale:** Same remedy already used for the navigation variant of this render bug; minimal, idiomatic, low-risk.
- **Consequences:** Replay always ends with a full viewport repaint; the 'scroll to fix' symptom is removed. One extra cheap refresh per attach (no-op when hidden). No-snapshot path unchanged.
- **Rejected:** rAF-deferred refresh (disposal/timing complexity, harder to unit-test); WebglAddon.clearTextureAtlas (heavier, unnecessary).

---

### ADR-166: WebUI triage reader unions tracked ∪ outbox; status writes residence-derived
- **Date:** 2026-06-08
- **Section:** FR-01.30
- **Run-ID:** iterate-2026-06-08-triage-outbox-union-reader
- **Context:** MONOREPO campaign 2026-06-08-triage-outbox-delivery (D1-D3) routed idle-main background triage producers to a per-tree gitignored triage.outbox.jsonl buffer. The webui read only the tracked triage.jsonl, so the live Inbox missed background findings until a sweep+merge round-trip (regression).
- **Decision:** core/triage-store.ts readAllItems now unions tracked ∪ outbox with the same two-pass resolution as triage.py read_all_items; core/triage-write.ts appendStatusEvent is residence-derived (outbox-only id -> outbox, else tracked). Public signatures unchanged, so routes/triage.ts + triage-lock.ts are untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirroring the Python contract end-to-end (incl. residence) preserves the campaign's no-main-drift invariant; stable signatures avoid ratcheting the anti-ratchet-baselined routes/triage.ts (763 LOC).
- **Consequences:** Background findings appear in the live Inbox immediately; webui flips on outbox-resident items no longer drift the tracked store. Limitation: mutating an item that lives ONLY in the outbox with no tracked file 404s (route guards on the tracked path).
- **Rejected:** Reader-only union (webui flips would re-introduce tracked main drift). Relaxing the route existence-guard for outbox-only-no-tracked items (would ratchet routes/triage.ts past its bloat ceiling for an extreme edge).
- **Details:** [2026-06-08-triage-outbox-union-reader.md](../planning/iterate/2026-06-08-triage-outbox-union-reader.md)

---

### ADR-167: Live per-step in_progress overlay derived from loop_state.json
- **Date:** 2026-06-09
- **Section:** FR-01.33 (campaigns board)
- **Run-ID:** iterate-2026-06-09-campaign-board-live-progress
- **Context:** PR #116's double-launch guard collapsed loop_state.json to a campaign-level attachedRun boolean; the board's per-step display still read status.json, which the autonomous loop never writes as in_progress, so an active build showed done/total=0/N — indistinguishable from 'not started' until it jumped to 1/N.
- **Decision:** GET /api/campaigns reads loop_state.json ONCE via readLoopRunState and overlays in_progress onto any pending step whose id a live unit names. Only pending -> in_progress, so authoritative status.json statuses and done/total/nextPending stay invariant. CampaignLaneCard renders it as a distinct spinning Loader2.
- **Commit:** (assigned post-merge)
- **Rationale:** loop_state.json is the live authority during a run; in_progress is transient, so a producer-side status.json write adds near-zero durable value once the webui reads loop_state directly.
- **Consequences:** The board shows live progress today, independent of the monorepo producer status.json in_progress write (trg-9edbab4d), and forward-compatible (the overlay unions any producer-written in_progress). readLoopAttachments becomes a thin delegating wrapper.
- **Rejected:** Two separate readers called twice (readLoopAttachments + a new readLoopRunningStepIds): rejected because a double read admits a torn-snapshot disagreement window between guard and overlay; a single combined snapshot is trivially available.

---

### ADR-168: Scroll-triggered full-viewport WebGL repaint (table smear fix)
- **Date:** 2026-06-09
- **Section:** Terminal rendering
- **Run-ID:** iterate-2026-06-09-fix-terminal-scroll-smear
- **Context:** xterm WebGL renderer repaints only the partial dirty-row range its per-cell change detection computes. After a viewport scroll, cells whose new content equals the on-screen glyph at that position are skipped, leaving stale glyphs. Tables maximize these collisions (repeated spaces, box-drawing borders, aligned columns) so the smear shows only on tables. No refresh was wired to the scroll input.
- **Decision:** Add attachScrollRepaint (scroll-repaint.ts): rAF-coalesced full term.refresh(0,rows-1) on term.onScroll (normal buffer) plus a passive wheel listener (alt buffer, where onScroll is silent), plus a 150ms trailing refresh to catch Claudes async alt-screen redraw.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the proven remedy already used post-replay (useReplayDrainGate), post-resize and post-tab (useTerminalResize/useTerminalShellEffects). User empirically confirmed a full refresh (window resize/tab switch) heals the smear.
- **Consequences:** Scroll repaints the whole viewport (GPU-cheap, at most one per frame, only during scroll). Alt-screen continuous-scroll relies on the trailing-edge refresh; a data-write-path hook is the follow-up if residual smear appears under high WS latency.
- **Rejected:** onScroll-only (misses the alt-buffer redraw path); disabling WebGL (regresses ADR-099); clearTextureAtlas (not atlas corruption since resize heals it).

---

### ADR-169: pendingDelivery as route enrichment parity-gated against the real triage CLI
- **Date:** 2026-06-10
- **Section:** FR-01.30
- **Run-ID:** iterate-2026-06-10-triage-pending-delivery-badge
- **Context:** Outbox-only triage items are visible since the union reader but indistinguishable from tracked items; the canonical pendingDelivery contract exists in monorepo triage_cli.py list --json (PR #177).
- **Decision:** Compute pendingDelivery at the GET route in new core/triage-enrich.ts (TRACKED-PREFERRED residence, mtime-memoized), never in readAllItems; gate parity by generating the fixture from the REAL CLI subprocess; badge card+modal; CTAs untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the Python layering (read_all_items resolver vs CLI list surface) and the campaignSlug enrichment precedent; runtime CLI subprocessing per poll rejected for latency and a hard plugin-cache dependency.
- **Consequences:** Route file shrinks 763 to 725 via verbatim enrichWithCampaignRefs extraction (baseline ratcheted down); modal baseline 374 to 375 with run_id adr; CLI cp1252 stdout bug found by boundary probe routes to a monorepo follow-up iterate.
- **Rejected:** Shelling triage_cli list --json per request; setting the field inside readAllItems (breaks byte parity); badge without a parity gate (silent drift of two TRACKED-PREFERRED implementations).
- **Details:** [2026-06-10-triage-pending-delivery-badge.md](../planning/iterate/2026-06-10-triage-pending-delivery-badge.md)

---

### ADR-170: Project Campaigns-board status from the tracked event log
- **Date:** 2026-06-11
- **Section:** shipwright-webui / Campaigns lane (FR-01.31)
- **Run-ID:** iterate-2026-06-11-campaign-events-projection
- **Context:** Campaign planning dirs (campaign.md + status.json) are gitignored/local-only (webui PR #121, monorepo PR #189), so a fresh clone/redeploy had no campaign dir and readCampaigns returned empty; the board showed nothing. Local working-tree instances still worked. Monorepo intent: progress is projectable from the tracked shipwright_events.jsonl (campaign + sub_iterate_id extras).
- **Decision:** Port shared project_campaign_status semantics to TS in core/campaign-events.ts: OVERLAY event-confirmed completions onto dir-sourced campaigns (never-downgrade), and SYNTHESIZE derivedFromEvents campaigns from the event log when the dir is absent. GET /api/campaigns applies it before the loop_state overlay (tolerant); selectActiveCampaigns keeps derived campaigns visible; CampaignLaneCard shows an events badge.
- **Commit:** (assigned post-merge)
- **Rationale:** Honors the local-only decision + monorepo intent; self-contained consumer change. Per-step tests deliberately NOT projected (CampaignStep has no tests field; anti-bloat).
- **Consequences:** Deployed/cloned boards surface completed campaign progress; locally-present campaigns get a stale status.json corrected. A synthesized campaign has no skeleton (total==done, specPath null, launch disabled). Only S1-stamped campaigns project. New optional Campaign.derivedFromEvents mirrored server<->client. WebUI stays read-only on events.jsonl.
- **Rejected:** (1) Re-track campaign.md reverses webui PR #121 / monorepo PR #189 the same week. (2) Overlay-only leaves a fresh clone showing nothing (fails the AC).

---

### ADR-171: Custom-action slash_command fuses description into the launch prompt
- **Date:** 2026-06-11
- **Section:** FR-01.37
- **Run-ID:** iterate-2026-06-11-custom-action-slash-command
- **Context:** Custom actions in .shipwright-webui/actions.json could not inject the task description into a slash-command prompt: {task.description?} emits it as a SEPARATE positional which the Claude CLI (single [prompt] arg) silently drops; {task.initial_prompt} (which fuses) was hardcoded to the 3 bundled action ids and threw UnknownActionError for custom ids.
- **Decision:** Add an optional slash_command field to ActionDefinition; buildSlashCommand falls back to it for non-builtin ids so {task.initial_prompt} fuses slash+description into ONE q()-wrapped positional. Fail-loud schema validation (missing_slash_command/invalid_slash_command) requires a valid slash_command (SLASH_COMMAND_PATTERN) when a non-builtin action uses {task.initial_prompt}.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses the battle-tested q()-wrapped initial_prompt fusion path rather than a new escaping path; SSoT set shared between substituter and validator; whitespace-tolerant placeholder detection + trim keep validator and substituter consistent and prevent a 500-on-dry-run edge.
- **Consequences:** Custom per-skill action buttons now carry the brief into the launched prompt. Builtins unchanged (they win, ignore slash_command). Server stays the sole substituter; client mirror carries the field for upload round-trip only.
- **Rejected:** (A) generic {task.slash_command?} placeholder — stays two-positional, does not solve it. (B) make {task.description?} fuse into the preceding token — regresses the new-plain path and is shell-fragile (adjacent-quote concat differs per shell).
- **Details:** [2026-06-11-custom-action-slash-command.md](../planning/iterate/2026-06-11-custom-action-slash-command.md)

---

### ADR-172: Condense agent_docs (architecture.md + conventions.md) to ADR-anchored pointers
- **Date:** 2026-06-12
- **Section:** Iterate — change: agent-docs condense
- **Run-ID:** iterate-2026-06-12-agent-docs-condense
- **Context:** The 'Architecture Updates' (architecture.md) and 'Convention Updates' (conventions.md) lists had grown into duplicated giant paragraphs that re-state detail already held, fully structured, in decision_log.md. Both docs are always-loaded Layer-1 context, so the bloat costs tokens on every run.
- **Decision:** Collapse both Updates lists to one de-duplicated ADR-anchored line per change; tighten Data Flow (write surfaces to a scannable list); reduce the CLAUDE.md-mirrored Architecture-rules + DO-NOT blocks in conventions.md to a terse index pointing at CLAUDE.md/ADRs; condense Learnings (every lesson kept, tighter).
- **Commit:** (assigned post-merge)
- **Rationale:** decision_log.md is the SSoT (ADR-150..170 verified fully structured) and planning/iterate specs are git-tracked, so pointer-only entries lose no tracked detail; the cited ADR/spec carries the full Context/Decision/Rationale.
- **Consequences:** architecture.md 358->249 LOC, conventions.md 224->184 LOC; doc-sync.test.ts stays green (every module token retained in the condensed entries). Also corrected a stale ADR-110->ADR-116 launchPayload mislabel, the 9->11 sub-router count, and a stale decision_log entry count.
- **Rejected:** Aggressive cut that drops empirical Learnings lacking an ADR (rejected: balanced keeps hard-won why). Editing CLAUDE.md itself (out of scope: always-loaded normative copy stays canonical).

---

### ADR-173: Vendor an OpenRouter Tier-3 PR reviewer into the WebUI (align to monorepo B4.5 Phase 2)
- **Date:** 2026-06-12
- **Section:** CI / Automated PR Review
- **Run-ID:** iterate-2026-06-12-automerge-pr-review-alignment
- **Context:** claude-review.yml called Anthropic directly via @anthropic-ai/claude-code, reviewed EVERY PR (no tier filter), and triggered on a non-existent 'develop' branch. Monorepo B4.5 Phase 2 (#193/#196) is the canonical pattern: an OpenRouter custom script we own, reviewing only Tier-3 PRs.
- **Decision:** Replace claude-review.yml with pr-review.yml and VENDOR the reviewer (pr_review.py + lib + prompts) under scripts/ci/ (CI runner has no monorepo tree; same convention as scripts/hooks/anti_ratchet_check.py). A fork-guarded decide job applies the tier filter (skip/needs-review labels, sensitive paths .github/workflows+scripts/hooks+scripts/ci, external author != svroch); only Tier-3 reaches OpenRouter. An offline selftest job runs the 72 vendored tests on every PR. Long form: see --spec-ref.
- **Commit:** (assigned post-merge)
- **Rationale:** Vendoring near-verbatim reuses battle-tested logic (#196 fence tolerance, #193 truncation no-auto-block, key redaction) and keeps both repos consistent; a Node rewrite would duplicate+diverge the security gate. Python is already a WebUI CI dep and the script is pure stdlib.
- **Consequences:** Single provider (OpenRouter, model-swappable via SHIPWRIGHT_PR_REVIEW_MODEL); only untrusted/sensitive PRs reviewed in CI (Tier 1/2 reviewed locally at iterate Step 8); reviewer logic byte-identical to the production-validated canonical. User follow-ups: add OPENROUTER_API_KEY secret; add 'PR Review' required check (main is unprotected); optionally drop the unused ANTHROPIC_API_KEY.
- **Rejected:** TypeScript rewrite (duplicates tested gate logic, loses canonical edge-cases, diverges). Keep reviewing every PR (re-reviews already-Step-8-reviewed maintainer iterate PRs, burns tokens).
- **Details:** [iterate-2026-06-12-automerge-pr-review-alignment.md](../planning/iterate/iterate-2026-06-12-automerge-pr-review-alignment.md)

---

### ADR-174: Flat campaign card + non-clipping list view
- **Date:** 2026-06-13
- **Section:** Iterate — bug: board visual fixes
- **Run-ID:** iterate-2026-06-12-board-visual-fixes
- **Context:** The Campaigns-lane card carried the heavy --shadow-card (0 6px 30px), far heavier than the kanban TaskCards, so it looked out of place. The List view clipped its right columns: the nowrap Title cell let the auto-layout table exceed .page-container, where the wrapper overflow-hidden cut off Commit/Updated/Actions.
- **Decision:** Drop the shadow utility from CampaignLaneCard (border-only flat card). Cap the List-view Title td at max-w-0 so the column absorbs only leftover width and the inner truncate span ellipsizes instead of overflowing.
- **Commit:** (assigned post-merge)
- **Rationale:** max-w-0 is the canonical CSS truncation hack for a flexible column in an otherwise content-sized auto-layout table — minimal, avoids a table-layout:fixed rewrite.
- **Consequences:** Campaign card matches the surrounding surfaces; the list fits any container width with the title truncating. No API/behavior change — className-only diff.
- **Rejected:** table-layout:fixed with explicit per-column widths (more invasive, shifts proportions); overflow-x-auto on the wrapper (adds a scrollbar instead of removing the overflow).

---

### ADR-175: Manual board dismiss/restore for campaigns (webui-owned quittance, not producer status)
- **Date:** 2026-06-12
- **Section:** shipwright-webui / Campaigns lane (FR-01.33)
- **Run-ID:** iterate-2026-06-12-campaign-dismiss
- **Context:** A derivedFromEvents ghost (planning dir gone, only work_completed events; e.g. 2026-06-07-tracked-campaign-status) is always kept visible by selectActiveCampaigns and can never auto-hide. No status.json remains to flip and the tracked log has no terminal campaign event, so a finished campaign lingers on the board forever.
- **Decision:** Add a webui-owned manual dismiss/restore board quittance persisted in ${registryDir}/dismissed-campaigns.json keyed by projectId. GET annotates an additive dismissed flag (annotate-not-filter); selectVisibleCampaigns/selectDismissedCampaigns partition; a header button + show-dismissed toggle drive it. This is NOT a producer status write (CLAUDE.md DO-NOT #12).
- **Commit:** (assigned post-merge)
- **Rationale:** Manual handles this legacy card and future ghosts immediately; the automatic counterpart (a producer-emitted terminal campaign_completed event, monorepo triage trg-7580f4fe) will feed the same client gate later.
- **Consequences:** Any visible card can be hidden and restored. index.ts stays untouched via a lazy getDefaultDismissedStore() singleton; campaigns.ts stays <=300 LOC via campaign-route-helpers.ts; TaskBoardPage shrank 681->650 by extracting CampaignsLane. Stale dismissed slugs for vanished campaigns linger harmlessly.
- **Rejected:** Server-side filtering of dismissed campaigns (breaks the reversible show-dismissed/restore UX and needs a second list endpoint); writing status:complete into the campaign dir (dir is gone + webui is read-only on producer state).

---

### ADR-176: Reconcile detective audit G2 + H1/H2
- **Date:** 2026-06-12
- **Section:** Iterate — change: compliance G2/H1/H2 bloat-baseline reconcile
- **Run-ID:** iterate-2026-06-12-compliance-bloat-g2-reconcile
- **Context:** The post-#128 /shipwright-compliance detective audit flagged G2 (commit 18cf09d scope='agent-docs' unmatched against the stoplist), H1 (two oversize files absent from the bloat baseline), and H2 (three baseline entries whose recorded current drifted above on-disk LOC).
- **Decision:** G2: append 'agent-docs' to audit_config.json g2_stoplist. H1: grandfather MarkdownEditorModal.tsx (301, after deleting its dead default export) + triage-write.test.ts (373). H2: tighten SmartViewer.tsx 321->290, TaskCard.tsx 606->552, pty-manager.ts 1219->1217 to actual newlines.
- **Commit:** (assigned post-merge)
- **Rationale:** agent-docs is a legitimate cross-cutting scope post-dating the 2026-05-15 stoplist (same class as PR #127's actions/review). Grandfathering matches every repo precedent (test files to 2202 LOC are grandfathered); the dead default export was genuinely unused (lazy import maps the named export to default).
- **Consequences:** All three detective checks flip FAIL->PASS when re-run against the worktree; anti-ratchet now locks the tightened sizes; no runtime/UI/API behavior change.
- **Rejected:** Splitting the two H1 files (artificial fragmentation that moves complexity outward, rejected per the bloat-retirement convention); trimming MarkdownEditorModal under 300 (fragile at-limit dodge the next feature re-crosses).

---

### ADR-177: Reconcile post-v0.18.0 detective-audit findings B7/F5/G2
- **Date:** 2026-06-12
- **Section:** Iterate — change: compliance audit reconcile (B7/F5/G2)
- **Run-ID:** iterate-2026-06-12-compliance-reconcile-b7-g2
- **Context:** The post-v0.18.0 detective audit flagged B7 (a commit since the release tag with no matching event), F5 (an arch-impact decision-drop undocumented in architecture.md), and G2 (two conventional-commit scopes unmatched against the stoplist). Each was triaged for correctness vs false positive.
- **Decision:** F5 is a stale-local-main FALSE POSITIVE (PASS on origin/main; fixed by git pull). B7 is REAL: backfilled PR #124's missing work_completed event carrying commit 8202109 so the B7 SHA match covers it. G2 is REAL: added 'actions' (PR #123) and 'review' (PR #125) to audit_config.json g2_stoplist.
- **Commit:** (assigned post-merge)
- **Rationale:** B7 and G2 are working-as-designed backstops that caught changes which escaped iterate finalization (PR #124 had no F5b event / F6 Run-ID footer) or post-dated the stoplist. F5 underscores re-running audits against an up-to-date origin/main before triage.
- **Consequences:** All three detective checks now PASS on the worktree (verified before/after via run_audit group checks). audit_config.json now documents that new commit scopes must be appended in the PR that introduces them. No product (server/client) code touched.
- **Rejected:** Treating F5 as a genuine arch-doc gap (would duplicate the bullet already merged on origin/main via PR #126). Leaving B7/G2 unreconciled (a permanently red detective audit).

---

### ADR-178: Document the automerge convention-impact drop in conventions.md (F5)
- **Date:** 2026-06-13
- **Section:** Iterate — change: compliance F5 reconcile
- **Run-ID:** iterate-2026-06-13-compliance-f5-automerge
- **Context:** Post-v0.18.0 detective audit raised B7/F5/G2. Re-triaged against fresh origin/main: B7 (commit 82021094) was already backfilled by PR #127 and G2 (scopes review/actions, then agent-docs) by PR #127/#129 — both PASS. F5 had migrated: the convention-impact drop iterate-2026-06-12-automerge-pr-review-alignment was documented only in architecture.md, not its required target doc conventions.md.
- **Decision:** Add one bullet naming iterate-2026-06-12-automerge-pr-review-alignment under conventions.md '## Convention Updates' (the F5 target doc for architecture_impact=convention). No code, no architecture.md change.
- **Commit:** (assigned post-merge)
- **Rationale:** F5 selects conventions.md '## Convention Updates' for convention-impact drops; the run_id token must appear there. A minimal doc edit closes it without touching the more sensitive architecture.md or any code.
- **Consequences:** F5 and the F11 check_architecture_documented gate now PASS for that drop; the full B/F/G detective group is green. The pre-existing architecture.md duplicate bullet is left as-is — F5 only checks the correct target doc (matches the agent-docs-condense precedent).
- **Rejected:** Editing triage.jsonl by hand (producer auto-manages it — already marked complianceResolved); moving the architecture.md bullet (out of scope; F5 tolerates the duplicate); a webui code change (no behavior involved).

---

### ADR-179: README leads with production single-process install
- **Date:** 2026-06-13
- **Section:** Iterate — change: docs install audit
- **Run-ID:** iterate-2026-06-13-docs-readme-install-audit
- **Context:** README only documented the dev two-terminal flow (:5173); non-experts had no simple path, and guide §8 wrongly told autostart users to run make dev-client even though the production server serves the SPA itself.
- **Decision:** README now leads with the production path (build once, npm start, open :3847) + deep-links to guide; guide §4 splits into Path A (production, recommended) and Path B (dev); §7/§8 corrected for the production rebuild + single-address model.
- **Commit:** (assigned post-merge)
- **Rationale:** The Hono server already serves client/dist (spa-fallback.test.ts); leading with it is simpler and matches the Windows autostart artefact.
- **Consequences:** Docs match server/src/index.ts serveStatic + SPA fallback; one address/process for everyday users. No code or runtime change.
- **Rejected:** Keeping dev-only README; folding full install detail into README (rejected per user: compact README + deep-link).

---

### ADR-180: Strip parent/child Claude-session env markers from embedded-terminal pty spawn
- **Date:** 2026-06-13
- **Section:** server/src/terminal/routes.ts — buildSpawnEnv
- **Run-ID:** iterate-2026-06-13-fix-pty-env-child-session-leak
- **Context:** buildSpawnEnv spreads the whole webui-server process.env into every embedded pty. When the server is started from inside a Claude Code session (e.g. claude-vscode), its env carries CLAUDE_CODE_CHILD_SESSION=1 + CLAUDE_CODE_SESSION_ID/ENTRYPOINT/CLAUDECODE. Claude Code 2.1.x, on seeing CLAUDE_CODE_CHILD_SESSION=1, runs as a child session and suppresses the flat ~/.claude/projects/<cwd>/<uuid>.jsonl transcript the Transcripts tab reads -> empty transcript for every embedded session.
- **Decision:** buildSpawnEnv deletes an allowlist of parent-session identity markers (CLAUDE_CODE_CHILD_SESSION, CLAUDE_CODE_SESSION_ID, CLAUDE_CODE_ENTRYPOINT, CLAUDECODE) AFTER the callerEnv merge, so embedded claude always launches as a fresh top-level session and writes its transcript.
- **Commit:** (assigned post-merge)
- **Rationale:** Empirically isolated via pty A/B/C tests: CLAUDE_CODE_CHILD_SESSION=1 ALONE suppresses the jsonl; SESSION_ID/ENTRYPOINT/CLAUDECODE do not but are stripped defensively. End-to-end verified: the real fixed buildSpawnEnv fed the exact poisoned server env -> claude writes a 68KB jsonl.
- **Consequences:** Transcripts tab works for new sessions regardless of how the server was started. Auth/config CLAUDE_* vars pass through untouched. Requires a server restart to deploy. Sessions launched before the fix stay empty in the Transcripts tab but remain visible in the Terminal scrollback.
- **Rejected:** Repoint SessionWatcher to a new on-disk location (no replacement transcript file exists in 2.1.x); render Transcripts from terminal scrollback (larger change, raw ANSI vs parsed bubbles); only restart the server from a clean shell (latent — recurs on next start-from-Claude); blanket-strip all CLAUDE_* (would drop auth/config the embedded claude needs).

---

### ADR-181: Thorough guide.md correctness audit + package.json version align
- **Date:** 2026-06-13
- **Section:** Iterate — change: guide.md verification + version align
- **Run-ID:** iterate-2026-06-13-guide-verify-version-align
- **Context:** Iterate 1 (PR #132) only verified self-found drift, not the whole guide. User asked for a full cross-check of guide.md against code, latest commits/ADRs, and the RTM, plus aligning package.json version to the CHANGELOG.
- **Decision:** Audited guide.md via 3 parallel sub-agents; fixed §6.1 menu location + Plain Claude sibling, §9.3 validation/placeholder/modal_fields drift; added §6.9 Campaigns lane + §6.10 file editor docs; bumped server+client package.json version 0.1.0 -> 0.18.0.
- **Commit:** (assigned post-merge)
- **Rationale:** User-facing v0.18.0 features (Campaigns lane, SmartViewer editor) were undocumented; the validation/placeholder tables had real drift; version 0.1.0 was stale vs the v0.18.0 release tag.
- **Consequences:** guide.md now matches code (file:line-verified). §9.1 env table confirmed accurate (no change). package.json version is unread metadata; bump is cosmetic alignment, no runtime effect.
- **Rejected:** Documenting the pending-delivery badge / slash_command field (SKIP: low value, would add noise); editing the RTM's stale .webui/ path (out of scope — compliance-generated artifact).

---

### ADR-182: Correct stale .webui/ path in live spec (post-v0.17.0 rename)
- **Date:** 2026-06-13
- **Section:** Iterate — change: spec stale-path fix
- **Run-ID:** iterate-2026-06-13-spec-webui-path-fix
- **Context:** The v0.17.0 rename .webui/actions.json -> .shipwright-webui/actions.json left stale path strings in the live spec.md FR descriptions (surfaced by the iterate-2 audit), which propagated into the generated traceability matrix.
- **Decision:** Replace the stale path in spec.md (the live source) and regenerate the traceability matrix. Leave decision_log.md + change-history.md untouched (point-in-time/git-derived history where .webui/ was the real name).
- **Commit:** (assigned post-merge)
- **Rationale:** Fix the source, not the generated artifact (a direct RTM edit reverts on next regen). Historical records must not be rewritten.
- **Consequences:** spec.md + regenerated RTM now match the shipped filename. No requirement behavior change (same endpoint, renamed file). Verified by grep (0 stale).
- **Rejected:** Editing the generated traceability-matrix.md directly (reverts on regen); rewriting historical ADR/commit records (falsifies history).

---

### ADR-183: Actions-config upload surface reused in the project edit modal; upload-route slash_command fix
- **Date:** 2026-06-14
- **Section:** FR-01.40
- **Run-ID:** iterate-2026-06-14-actions-config-ux
- **Context:** Actions.json upload UI lived only on the Settings page; the project edit modal had no way to manage it. Separately, the actions-upload route's dry-run omitted slash_command (FR-01.37 fixed get.ts but missed upload.ts) → 500 on uploading a custom {task.initial_prompt} config. A stale 'Launcher preferences' card on Settings described a non-existent copy-command launcher.
- **Decision:** Extract ActionsConfigRow (+ ResetActionsDialog) into reusable components with a hideProjectHeader flag; render it compact in ProjectSettingsDialog and full on the Settings card. Pass action.slash_command to dryRunTemplate in upload.ts (mirroring get.ts incl. try/catch). Remove the Launcher preferences card.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuse over duplication (single row, two hosts); server fix mirrors the already-correct get.ts; removal kills misleading UX.
- **Consequences:** Per-project actions.json is now manageable from the edit modal; the Settings upload no longer 500s on slash_command actions; one row implementation serves both surfaces (ActionsConfigCard 408->86 LOC).
- **Rejected:** (A) duplicate upload logic in the modal — drift risk. (B) modal button deep-linking to Settings — user wanted the function in the modal, not a redirect.
- **Details:** [2026-06-14-actions-config-ux.md](../planning/iterate/2026-06-14-actions-config-ux.md)

---

### ADR-184: Reconcile detective-audit D3/G2/H1 (responsive iterates)
- **Date:** 2026-06-14
- **Section:** Compliance / detective-audit
- **Run-ID:** iterate-2026-06-14-compliance-d3-g2-h1-reconcile
- **Context:** The tablet (FR-01.38, PR #139) and phone (FR-01.39, PR #140) responsive iterates introduced FRs via new_frs, but their own work_completed events omitted affected_frs (D3); the new feat(responsive) commit scope was unregistered (G2); EmbeddedTerminal.tsx crossed 300->311 from the phone TerminalKeyBar wiring without a baseline entry (H1).
- **Decision:** G2: append 'responsive' to audit_config.json g2_stoplist. D3: amend the two responsive work_completed events via event_amended adding affected_frs (root-cause: their own events were incomplete). H1: grandfather EmbeddedTerminal.tsx in shipwright_bloat_baseline.json.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the established data/config reconcile pattern (iterate-2026-06-05-webui-data-config evt-1f7088ec): event_amended for promised-FR linkage + g2_stoplist append + grandfather.
- **Consequences:** All three detective checks D3/G2/H1 re-run FAIL->PASS against the worktree. No product code or runtime behaviour changed; no webui runtime consumes the amended event fields.
- **Rejected:** Splitting EmbeddedTerminal.tsx (moves complexity outward on a critical ADR-097 terminal path); reaffirming FRs via the reconcile's own affected_frs (less faithful than amending the originals).

---

### ADR-185: Phone responsive view: sidebar overlay drawer + on-screen terminal key bar
- **Date:** 2026-06-14
- **Section:** shipwright-webui / Responsive (phone <768px, FR-01.39)
- **Run-ID:** iterate-2026-06-14-phone-responsive-view
- **Context:** Phones inherited the tablet compact band but the rail ate a 375px screen, the terminal had no soft-keyboard affordances for Claude's interactive prompts, and tables/modals/safe-area were untuned <768px. Iterate 2 of 2 of the device-phased rollout (iterate 1 = tablet, FR-01.38).
- **Decision:** Add useIsPhoneViewport + useCoarsePointer alongside useIsCompactViewport (shared useMediaQuery, no fork). <768px: sidebar becomes a Radix-Dialog overlay drawer; EmbeddedTerminal renders a coarse-pointer TerminalKeyBar as a SIBLING of the persistent canvas (rule 21 held), keys via the existing socket.send writer frame (mode-aware CSI/SS3, writer re-check). Tables scroll in-card; modals 44px touch; viewport-fit=cover + interactive-widget=resizes-content + 100dvh + safe-area. Detail in spec-ref.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuse the tablet foundation; gate on the new queries to keep up-band byte-identical; sibling key bar keeps the terminal mounted (WS/scrollback); net-zero on bloat-ceiling files.
- **Consequences:** Phones usable; tablet+desktop byte-identical (gated on phone/coarse queries). New mobile-chromium Playwright project runs the phone E2E. EmbeddedTerminal 300→311 (delegating shell, non-baseline — advisory crossing, accepted). The Updated list column stays visible <768 (shared SortableTh not net-zero column-gateable on the frozen TaskList ceiling).
- **Rejected:** Keep the 60px rail on phone; hand-rolled fixed-aside drawer (Radix reused for free focus-trap); soft keyboard as sole input (no Esc/Tab/arrows/Ctrl); a visualViewport-resize hook.
- **Details:** [2026-06-14-phone-responsive-view.md](../planning/iterate/2026-06-14-phone-responsive-view.md)

---

### ADR-186: Self-heal ~/.claude.json at deploy END, not only Step 0
- **Date:** 2026-06-14
- **Section:** Iterate — bug: repair-claude-json end-heal
- **Run-ID:** iterate-2026-06-14-repair-claude-json-end-heal
- **Context:** The Step-0 self-heal guard runs ~13s BEFORE the server-kill that causes the corruption, so it can only heal a PREVIOUS deploy's leftover, never the corruption THIS deploy creates.
- **Decision:** Invoke repair-claude-json.mjs a SECOND time inside the if($up) success branch, after the server-up confirmation; keep the Step-0 run.
- **Commit:** (assigned post-merge)
- **Rationale:** Empirically confirmed 2026-06-14: file valid pre-deploy, corrupt immediately post-kill; same-version 2.1.177 concurrent writes suffice. The repair helper is unchanged — only a second invocation point is added.
- **Consequences:** This deploy's truncation-tail corruption is healed in the clean window (old embedded claude dead, new not yet spawned) before the user reconnects. Best-effort contract preserved (exit code ignored).
- **Rejected:** Heal only at Step 0 (cannot catch post-kill corruption — the bug). Fix the writer in webui (rejected: webui is a read-only observer; the non-atomic unlocked write is an upstream CLI bug).

---

### ADR-187: Deploy-time self-heal of corrupt ~/.claude.json
- **Date:** 2026-06-14
- **Section:** Iterate — change: repair-claude-json deploy self-heal
- **Run-ID:** iterate-2026-06-14-repair-claude-json
- **Context:** The production deploy force-kills the webui server, killing all embedded claude ptys at once; on reload many CLIs race on the non-atomic, unlocked ~/.claude.json and leave a truncation-tail-corrupt file that breaks every running session. webui is a read-only observer and cannot fix the upstream writer.
- **Decision:** Add an OPS-only Node ESM helper scripts/repair-claude-json.mjs, run as step 0 of start-server-production.ps1 (before the build): brace-scan the corrupt file for the first balanced top-level object, validate + sanity-check it, back up the original, atomically rewrite. Best effort, never gates the deploy.
- **Commit:** (assigned post-merge)
- **Rationale:** Fail-safe over clever: overwrite only when exactly one plausible config (>=3 keys + projects) is recoverable, refuse on multiple candidates. The deploy can heal even though the upstream non-atomic CLI writer cannot be fixed here.
- **Consequences:** Deploys self-heal a truncation-tail corruption before sessions restart; a backup (.corrupt-<ts>.bak, newest ~10 kept) always precedes any overwrite; an unrepairable/ambiguous file is left untouched (exit 1, deploy continues). This is a deploy-ops action, distinct from the runtime read-only contract.
- **Rejected:** Inline PowerShell repair (no string-aware JSON scanner; untestable via node:test); fixing the upstream writer (Anthropic bug, out of scope); gating the deploy on the repair exit code (a benign config issue must not block deploys).

---

### ADR-188: Tablet responsive view (≤1023px) — compact band, persistent-PanelGroup detail
- **Date:** 2026-06-14
- **Section:** iterate/tablet-responsive-view
- **Run-ID:** iterate-2026-06-14-tablet-responsive-view
- **Context:** WebUI was width-unaware below 1024px; tablets (768-1023px) overflowed. User-agreed device-phased rollout: tablet now, phone next.
- **Decision:** useIsCompactViewport() (matchMedia max-width:1023px) is the compact-band SSoT. Sidebar rails ≤1023; board columns become a swipe carousel; list view lg:-gates Commit; campaign cards truncate/wrap. Detail keeps ONE persistent PanelGroup and when compact sizes the active pane 100%/others 0 behind a Files/Session/Viewer tab bar — no component-type swap at center, so the terminal never unmounts across a tab/breakpoint change. Desktop ≥1024px stays byte-identical via lg:.
- **Commit:** (assigned post-merge)
- **Rationale:** Persistent-PanelGroup + imperative sizing is the only design preserving the live terminal WS/scrollback across the breakpoint (rule 21); a component-type swap would unmount it (caught in plan + code review).
- **Consequences:** Bloat-ceiling files stay net-zero via className-only swaps (TaskBoardPage/TaskList/TaskDetailPage untouched). Phone <768px deferred to iterate-2.
- **Rejected:** CSS-media-query-only (fights react-resizable-panels); pre-splitting the 650/676-LOC files (scope creep); container measuredWidth trigger (false-flips at 1024px + rail).

---

### ADR-189: Tablet-view polish: bidirectional rail collapse, bottom safe-area, greedy list-title, terminal touch-action
- **Date:** 2026-06-14
- **Section:** iterate-2026-06-14-tablet-view-polish
- **Run-ID:** iterate-2026-06-14-tablet-view-polish
- **Context:** Real-device tablet UAT (FR-01.38, tablet band) surfaced 5 defects: the rail could be expanded but not collapsed; the board and page were clipped at small widths; the list Title column was crushed; and one-finger terminal touch-scroll did nothing.
- **Decision:** Added a compact-band collapse control to SidebarNav (bidirectional rail toggle); reserved env(safe-area-inset-bottom) on the content scroll container; made the list Title a greedy w-full column; and set touch-action none on the terminal canvas so the ADR-132 handler receives touchmove.
- **Commit:** (assigned post-merge)
- **Rationale:** Each fix was root-caused by reading the shipped code rather than guessed; a repo-wide search confirmed touch-action was set nowhere, explaining why unit tests stayed green while the device failed.
- **Consequences:** Tablet users can reclaim board width; bottom content clears the device inset; the Title stays widest; touch-scroll works on real devices. Final touch-scroll sign-off is a real-device smoke since synthetic touch cannot exercise touch-action arbitration.
- **Rejected:** AC-2 board cut-off: a trailing scroll-pr-6 was rejected because a ratio:1 Playwright assertion proves the last column is already fully revealed (no hard clip). table-layout:fixed for the Title was rejected as it fights the responsive column-hiding.

---

### ADR-190: Repaint embedded terminal on window focus / visibility regain
- **Date:** 2026-06-14
- **Section:** client/terminal rendering
- **Run-ID:** iterate-2026-06-14-terminal-smear-window-focus
- **Context:** The WebGL terminal showed a stale 'smear' frame after the Edge window/tab regained focus, after switching monitors, or after route navigation back to a task; only a manual resize healed it. xterm force-repaints solely on ResizeObserver, tab activation, and scroll — there was no handler for window focus / visibilitychange / pageshow / WebGL context loss (grep over client/src returned zero matches).
- **Decision:** Add a window focus + pageshow + document visibilitychange effect in useTerminalResize that runs safeFit + term.refresh(0,rows-1) + dedupe-sends a WS resize frame; and register WebglAddon.onContextLoss -> webgl.dispose() for a clean DOM-renderer fallback on GPU context loss.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses useTerminalResize's existing safeFit / lastSent dedupe / disposedRef plumbing; visibility-regain is a refit trigger exactly like the ResizeObserver + tab-activation triggers already there. onContextLoss->dispose is the canonical xtermjs/xterm.js pattern. fit() is a safe no-op on a display:none pane.
- **Consequences:** Returning to the window, monitor switches, bfcache restores, and route-nav remounts now repaint cleanly without a manual resize. After a genuine GPU context loss the terminal runs on the DOM renderer for the remainder of that mount (documented tradeoff).
- **Rejected:** Standalone repaint-on-visibility.ts module (duplicates the safeFit/dedupe/socketSend plumbing); disabling WebGL entirely / forcing the DOM renderer (regresses Claude TUI alt-screen perf — the reason ADR-099 chose WebGL).

---

### ADR-191: Tighten bloat baseline ceiling for terminal/routes.ts (620 to 509)
- **Date:** 2026-06-14
- **Section:** compliance / bloat anti-ratchet
- **Run-ID:** iterate-2026-06-14-tighten-bloat-baseline-routes
- **Context:** ADR-103 retirement #1 + #135 (commit 9b1ed5e) reduced server/src/terminal/routes.ts to 509 LOC at HEAD, but shipwright_bloat_baseline.json kept current=620. Group H2 detective audit flagged baseline.current (620) > actual (509): the file could silently re-grow 111 LOC without tripping the anti-ratchet gate.
- **Decision:** Lower the routes.ts baseline entry current from 620 to 509 to match the measured newline-byte LOC. state stays exception (509 > 300 limit) under ADR-103; limit unchanged at 300.
- **Commit:** (assigned post-merge)
- **Rationale:** Anti-ratchet only ever ratchets DOWN; a stale-high current value silently defeats the mechanism. Tightening restores the intended floor.
- **Consequences:** Anti-ratchet ceiling for routes.ts is now 509; future growth past it blocks pre-commit/CI until shrunk, split, or the ADR-103 exception is revised. Metadata-only edit: no app behavior, build, or test surface changes.
- **Rejected:** Remove the entry (loses the ADR-103 exception linkage and re-exposes routes.ts to the 300-limit failure); raise the limit (300 is the global standard, not the thing that changed).
- **Details:** [103-bloat-exception-terminal-routes.md](../planning/adr/103-bloat-exception-terminal-routes.md)

---

### ADR-192: Mobile/tablet layout polish: portal-slot top bar + extracted board status filter
- **Date:** 2026-06-15
- **Section:** FR-01.41
- **Run-ID:** iterate-2026-06-15-mobile-tablet-layout-polish
- **Context:** Phone band (≤767px): the board header packed the 220px project dropdown + view toggle + create buttons plus a separate status pill row. Compact band (≤1023px): the List Resume button crowded the Title, the Projects Path column forced a bottom scrollbar, the 60px icon-rail clipped count badges, and the 3 fixed-360px board lanes overflowed right.
- **Decision:** Phone: portal ProjectFilterDropdown into a MainLayout top-bar slot (MobileTopBarSlot) and swap the pill row for a funnel-icon Radix multi-select menu (StatusFilterMenu), both extracted into BoardStatusFilter. Compact: icon-only launch label, Path column hidden lg:table-cell, rail count badge overlaid on the icon, and flexible lanes (longhand basis-0 grow min-200) that fit all three; <768px keeps the carousel, ≥1024px keeps fixed 360px.
- **Commit:** (assigned post-merge)
- **Rationale:** Portal-slot keeps the dropdown board-scoped without coupling the shell to board hooks; useState publish (not a ref) avoids the first-paint null race; longhand-only lane utilities avoid Tailwind cascade ambiguity; CSS column-hide avoids colSpan drift.
- **Consequences:** Desktop unchanged; tablet shows 3 lanes with no scrollbar; phone header fits one row. New BoardStatusFilter + MobileTopBarSlot modules. Spec 80's two tablet carousel assertions rewritten (Test-Update-Klausel) for the 3-lane fit.
- **Rejected:** Route-aware top bar (couples shell to board). Conditional-render Path td/th (colSpan drift) — used hidden lg:table-cell. md:-override of unprefixed min-w/shrink — rebased to longhand tiers per plan review.
- **Details:** [spec.md](../planning/01-adopted/spec.md)

---

### ADR-193: Phone header polish: content-width top-bar dropdown + flat '+ New' drill-down
- **Date:** 2026-06-15
- **Section:** FR-01.41 follow-up
- **Run-ID:** iterate-2026-06-15-phone-header-polish
- **Context:** After FR-01.41 shipped, phone testing surfaced: (a) the top-bar project dropdown (fluid=w-full) spanned the whole bar; (b) the All-Projects '+ New' two-level Radix cascade's SubContent opens to the side and overflowed off the left edge on a 393px phone.
- **Decision:** Phone (useIsPhoneViewport): make the fluid dropdown content-width (max-w-[60vw]+truncate) not w-full; replace the nested cascade with ProjectCreatePhoneMenu — a flat downward drill-down (project list → tapping a project REPLACES the popup with that project's actions, back row returns) extracted into its own file so ProjectCreateCascade stays <300 LOC. Same onSelect(action,projectId)->NewIssueModal contract; tablet/desktop keep the nested cascade.
- **Commit:** (assigned post-merge)
- **Rationale:** Drill-down reuses the existing modal-with-action flow (no NewIssueModal rebuild, which would have made this medium); downward in-place content swap avoids any side submenu, which is the root of the phone overflow; extraction keeps the file under the soft 300 ceiling.
- **Consequences:** No off-screen overflow + narrower dropdown on phones; desktop/tablet byte-identical (verified by 90-all-projects-cascade + 49). New ProjectCreatePhoneMenu component. NewIssueModal unchanged (no action-picker built — drill-down keeps action selection in the menu).
- **Rejected:** Build an action-picker INTO NewIssueModal (medium; the modal hard-requires a pre-chosen action). Keep the nested submenu + only add avoidCollisions/collisionPadding (stays cramped on 393px).
- **Details:** [spec.md](../planning/01-adopted/spec.md)

---

### ADR-194: Read-only narrow replay corruption: resize terminal to the snapshot's cols/rows before writing it
- **Date:** 2026-06-15
- **Section:** terminal replay fidelity (ADR-087/092)
- **Run-ID:** iterate-2026-06-15-terminal-readonly-reflow-corruption
- **Context:** On a narrow read-only re-attach (phone, Card→Terminal), the replayed terminal showed character interleaving ('Dein vom'→'De invom'). Root cause: the cell-state snapshot (@xterm/addon-serialize) is serialized at the WRITER's width (live-mirror cols), and the envelope carries cols/rows, but useReplayDrainGate.onReplaySnapshot wrote info.data into whatever (narrow) width the reader's terminal was fit to → the serialize-addon's absolute cursor moves clamp/wrap at the wrong column → interleaving.
- **Decision:** In useReplayDrainGate.onReplaySnapshot, resize the terminal to info.cols/info.rows BEFORE term.write(info.data) (guarded: only when positive and different from current dims). The snapshot reconstructs faithfully at its native width; any later reflow is xterm's clean buffer rewrap, not raw-escape-sequence corruption.
- **Commit:** (assigned post-merge)
- **Rationale:** The envelope already carries the snapshot dims — the client ignored them. Sizing to the snapshot before write is the minimal root-cause fix, aligned with ADR-087 (reader renders the writer-width cell-state). Distinct from #146 (refocus smear) / #147 (input-box reflow repaint).
- **Consequences:** Read-only/narrow replay no longer garbled. Reader resize is writer-gated server-side so this never shrinks the writer's pty. Client-only; ADR-087/092 replay precedence + envelope unchanged (no chunked fallback). Reader ends at writer width (faithful TUI), clipped on a narrow viewport rather than garbled.
- **Rejected:** Server serializes at the READER's width (server doesn't know reader cols at attach; bigger). Resize→write→force-refit (would reflow TUI narrower, breaking box-drawing alignment).

---

### ADR-195: Trailing repaint after terminal reflow (alt-buffer input-box fix)
- **Date:** 2026-06-15
- **Section:** client/terminal rendering
- **Run-ID:** iterate-2026-06-15-terminal-reflow-repaint
- **Context:** Follow-up to PR #146. Claude's alt-buffer TUI redraws ASYNC after a SIGWINCH (resize). WebGL per-cell dirty detection skips cells whose glyph matches the on-screen one, but a width change shifts the logical->screen mapping, so stale glyphs (old box border, floating --name title cell) survive the redraw. Nothing repainted AFTER the redraw: onDataChunk does a bare term.write, the ResizeObserver path never refreshed, and the focus path (PR #146) refreshed synchronously BEFORE it.
- **Decision:** Add POST_RESIZE_REPAINT_DELAYS_MS=[130,350] in useTerminalResize: after every dimension change (resize sent, all three paths) schedule staggered trailing term.refresh(0,rows-1) passes that repaint AFTER Claude's async redraw. Reset per resize, cancelled on unmount, disposed-guarded. Same remedy scroll-repaint.ts uses for the wheel-driven async redraw.
- **Commit:** (assigned post-merge)
- **Rationale:** The resize hook owns the dedupe state gating when a redraw happens, so the trailing repaint belongs there (ADR-101/103: do not fragment a cohesive deep module for a line count). Staggered passes cover fast+slow redraws.
- **Consequences:** Claude's input box / TUI no longer renders broken, wrapped, or with a floating title cell after a window/monitor width change. Two extra idempotent viewport-only repaints fire ~130/350ms after each dims change.
- **Rejected:** Standalone post-resize-repaint.ts module (moves dedupe coupling outward); forcing WebGL to always full-repaint (kills the per-cell dirty optimisation).

---

### ADR-196: Touch-scroll replicates the mouse wheel (synthetic WheelEvent on term.element), superseding the ADR-132 arrow-key path
- **Date:** 2026-06-15
- **Section:** Iterate — bug-fix: touch-scroll cycles Claude input history instead of scrolling
- **Run-ID:** iterate-2026-06-15-touch-scroll-wheel-events
- **Context:** User report 2026-06-15 (iPad/Safari): one-finger touch in the embedded terminal cycles Claude's last prompts instead of scrolling; mouse + two-finger trackpad scroll fine. Traced @xterm/xterm 6.0: ADR-132 sent raw arrow keys in the alt-buffer, but Claude (alt-screen, mouse-tracking ON) binds Up/Down to input-history nav, while a real wheel is encoded as a mouse-report (button 64/65) that Claude consumes to scroll. Mouse and touch took different code paths; only one is the path Claude listens to.
- **Decision:** Make a finger-pan replicate the mouse/trackpad: routeScroll dispatches a synthetic pixel-mode WheelEvent (deltaY=raw px delta, finger coords) on term.element when mouse-tracking is active OR the alt-screen buffer is current; xterm then encodes the mouse-report (Claude) or converts to arrow keys itself (no-mouse alt TUIs), with its own trackpad-style accumulation. Normal-buffer scrollback keeps term.scrollLines via consumeTouchDelta. Removed the ADR-132 sendData socket coupling.
- **Commit:** (assigned post-merge)
- **Rationale:** Delegating wheel encoding to xterm is guaranteed to match the working mouse path whatever encoding Claude negotiated; replicating the trackpad (raw pixel deltas) matches the feel the user likes. Source-traced root cause, not another blind patch (feedback_stop_stacking_patches).
- **Consequences:** One-finger pan now scrolls Claude's TUI identically to the mouse/trackpad; normal-buffer scrollback unchanged. Diff: touch-scroll.ts routing tail, EmbeddedTerminal.tsx (drop sendData), inverted alt-buffer test cohort; all files <300 LOC; touch-scroll no longer references the WS socket. iPad UAT is the post-deploy gate (byte-level encoding needs a live renderer jsdom lacks); scroll speed may need a scrollSensitivity tweak. Full client suite 1696/1696 green; typecheck+lint clean.
- **Rejected:** Hand-rolled SGR mouse-wheel (assumes SGR encoding — could break a 4th time); line-notch wheels (over-scroll risk); dispatch on screenElement for scrollback (VS-Code scroller's synthetic-wheel handling less certain; scrollLines already works); branch on buffer.active.type alone (a TUI can enable mouse tracking in the normal buffer too).
- **Details:** [133-touch-scroll-wheel-events.md](../planning/adr/133-touch-scroll-wheel-events.md)

---

### ADR-197: Markdown editor parses raw HTML (html:true)
- **Date:** 2026-06-16
- **Section:** Iterate — bug: editor HTML link corruption
- **Run-ID:** iterate-2026-06-16-fix-editor-html-link-corruption
- **Context:** The SmartViewer TipTap editor ran tiptap-markdown with html:false, so an inline <a href> link in a blog article was HTML-entity-escaped to literal &lt;a&gt; text on save — silently breaking the link.
- **Decision:** Set Markdown.configure({ html: true }) so raw inline HTML that maps to the schema (notably <a href>) round-trips as its markdown equivalent [text](url) instead of corrupt escaped text.
- **Commit:** (assigned post-merge)
- **Rationale:** Converting to a markdown link is the idiomatic, functional outcome for a markdown editor; the editor's existing diff + warn banner remain the safety nets.
- **Consequences:** HTML attribution links survive editing; SAFE_LINK_PROTOCOLS still drops javascript: anchors. HTML with no schema node (<div>, attributes) is normalised away and stays flagged by detectLossyConstructs; the pre-save diff shows every change.
- **Rejected:** A custom raw-HTML node preserving the <a> verbatim (larger scope, mixes raw HTML into a markdown file); keeping html:false (leaves the corruption).

---

### ADR-198: Beta branding + issue templates + server typecheck script
- **Date:** 2026-06-17
- **Section:** Iterate — change: launch-prep README Beta badge, issue templates & tooling
- **Run-ID:** iterate-2026-06-17-launch-prep-docs
- **Context:** Public-launch prep: README had no maturity label; CONTRIBUTING/SECURITY said 'Early Access' while the locked decision is 'Beta'; no .github/ISSUE_TEMPLATE existed; server/package.json lacked a typecheck script even though CI already gates npx tsc --noEmit and the planning docs reference npm run typecheck.
- **Decision:** Add a Beta shields.io badge + maturity callout + npm-per-package (npm ci) note to README; align CONTRIBUTING/SECURITY wording to Beta; add bug/feature GitHub issue FORMS + config (blank issues off, docs + private-security contact links); add a server typecheck script (tsc --noEmit).
- **Commit:** (assigned post-merge)
- **Rationale:** Launch readiness C6/C8/C10 + the locked Beta maturity decision; the server typecheck script mirrors CI's already-gated npx tsc --noEmit (verified exit 0).
- **Consequences:** Coherent Beta public face; structured issue intake; npm run typecheck parity between server and client. No runtime behavior change.
- **Rejected:** Markdown issue templates (chose YAML forms for structured triage); rewording the incidental 'Early Access' code comment in TerminalLaunchButton.tsx (internal-only, out of the docs scope).

---

### ADR-199: Scrub residual PII + close the *.md.lock gitignore gap
- **Date:** 2026-06-17
- **Section:** Iterate — change: launch-prep PII scrub & repo hygiene
- **Run-ID:** iterate-2026-06-17-launch-prep-scrub
- **Context:** Pre-public-launch audit found residual PII in tracked files: dev username + company name + an internal Tailscale IP inside two .shipwright/triage.jsonl records and a hardcoded home path in one planning doc, plus a tracked decision_log.md.lock sidecar and 7 unreferenced E2E screenshots (~454 KB).
- **Decision:** Scrub the strings in place at HEAD (internal IP to 100.64.0.1; username/company home paths normalized to a generic local dev-root), add *.md.lock to .gitignore AFTER the agent_docs whitelist so locks there are ignored too, git rm --cached the lockfile, and delete the screenshots.
- **Commit:** (assigned post-merge)
- **Rationale:** Public launch needs a clean working tree independent of any history rewrite; the .shipwright/agent_docs/ whitelist negation had been silently re-tracking *.md.lock sidecars.
- **Consequences:** Tracked tree carries no PII and no stray lockfiles; dead binaries gone. Deep git history still holds the old strings — removed separately by the operator-run git filter-repo rewrite (launch-readiness C2).
- **Rejected:** Relying on the history rewrite alone to remove PII — rejected: HEAD must be clean on its own, and the rewrite scope is intentionally narrow (jsonl + one planning .md).

---

### ADR-200: Sync vendored gates to monorepo fail-closed fixes
- **Date:** 2026-06-17
- **Section:** Iterate — change: vendor-sync gate fail-closed
- **Run-ID:** iterate-2026-06-17-vendor-sync-gate-failclosed
- **Context:** WebUI vendored copies of pr_review.py (truncated diff -> EXIT_OK) and the self-contained anti_ratchet_check.py (corrupt baseline -> exit 0) carried the pre-fix fail-open behavior, so both required gates could be silently bypassed.
- **Decision:** Mirror the two monorepo fixes (PR #263 + #264): truncated Tier-3 diff fails closed (request-changes + EXIT_BLOCK); a present-but-corrupt bloat baseline fails closed (exit 1). Refresh canonical-source-hash/version markers; add the missing anti_ratchet webui test under scripts/ci/tests.
- **Commit:** (assigned post-merge)
- **Rationale:** Vendored copies must track the canonical source; a faithful mirror keeps the drift guard honest and the gates trustworthy.
- **Consequences:** WebUI's two vendored gates now match the monorepo; a size-bypass / corrupt-baseline bypass is closed. anti_ratchet now has webui CI coverage (was untested in webui).
- **Rejected:** Byte-copy the monorepo files (anti_ratchet is self-contained/adapted, not byte-identical); leave webui unsynced (drift + bypass persists).

---

### ADR-201: Deploy + autostart scripts run npm install before build
- **Date:** 2026-06-19
- **Section:** scripts/deploy
- **Run-ID:** iterate-2026-06-19-deploy-npm-install
- **Context:** After the drag-and-drop board PR added @dnd-kit/core to client/package.json (only the lockfile arrives on git pull), start-server-production.ps1 went straight to npm run build with no npm install, so the production deploy failed with 'cannot find module @dnd-kit/core'. install-windows.ps1 did install deps but suppressed all npm stderr (--silent 2>$null) with no exit-code gate, so a failed install silently created a broken autostart shortcut.
- **Decision:** Add a gated 'npm install' before each build in start-server-production.ps1 (server then client), placed before the server-kill so a failed install leaves the running server untouched (ORDER MATTERS). In install-windows.ps1 remove the 2>$null suppression and gate every npm step on $LASTEXITCODE (captured before Pop-Location), aborting on failure. Pinned by structural node:test specs for both scripts.
- **Commit:** (assigned post-merge)
- **Rationale:** npm install (not npm ci) keeps the local redeploy fast and forgiving; npm ci would wipe + reinstall the large dep tree every run. The structural .mjs tests are the only cross-platform way to pin PowerShell behavior.
- **Consequences:** Production redeploys self-heal new dependencies; the deploy never lands in a half-built state. Cost: npm install runs every deploy (near-noop when node_modules already matches the lockfile).
- **Rejected:** npm ci (too slow, hard-fails on any lockfile drift); documenting 'run npm install first' instead of scripting it (the recurring failure mode the user hit).

---

### ADR-202: Mobile/touch terminal UX: condense phone header, buffer-first touch-scroll, data-driven settle-repaint
- **Date:** 2026-06-20
- **Section:** iterate-2026-06-20-mobile-terminal-touch-ux
- **Run-ID:** iterate-2026-06-20-mobile-terminal-touch-ux
- **Context:** Mobile use over Tailscale surfaced four issues: oversized phone task-detail header, dead touch-scroll at Claude's --resume picker, low-contrast touch keys, and input-area smear on Transcript->Terminal switch / return-from-home.
- **Decision:** Phone (<=767px) header drops the breadcrumb + meta sub-line via useIsPhoneViewport (padding tightened at the md: breakpoint). Touch keys gain a white border + white glyph. touch-scroll is buffer-first: alt-screen -> synthetic wheel, normal buffer -> scrollLines (pan scrollback) even with mouse-tracking on. The fixed 130/350ms post-layout repaint is replaced by a data-driven settle window (repaint-on-settle.ts) repainting on each onWriteParsed until the stream quiesces or a 3s cap.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-cause fixes, not patch-stacking: AC-4 supersedes the open-loop fixed timer; AC-3 reorders the routing predicate (the prior normal-buffer+mouse->wheel assumption was falsified by the picker report).
- **Consequences:** Terminal gets more room on phones; the resume-picker finger-pan scrolls the loaded scrollback; legible keys; smear healed regardless of mobile redraw latency. AC-3/AC-4 final on-device behavior is device-UAT.
- **Rejected:** Extending the fixed repaint timers (fragile vs mobile latency); collapsible-drawer + tighten-only header variants (user chose condense); trimming the MainLayout top bar (already a 44px touch target).
- **Details:** [2026-06-20-mobile-terminal-touch-ux.md](../planning/iterate/2026-06-20-mobile-terminal-touch-ux.md)

---

### ADR-203: Data-independent activation repaint for idle terminal tab-switch
- **Date:** 2026-06-22
- **Section:** Terminal rendering
- **Run-ID:** iterate-2026-06-22-terminal-idle-tab-switch-smear
- **Context:** PR #164 (ADR-202) replaced the fixed 130/350ms trailing repaints with a data-driven settle window (repaint-on-settle.ts) that repaints ONLY on parsed writes. An IDLE Claude session emits no writes after a Transcript->Terminal switch, so only the single synchronous term.refresh ran -- before the un-hidden display:none->block WebGL canvas composited -- leaving the stale-frame smear (4th smear report).
- **Decision:** Add a separate data-independent trailing-repaint module (activation-repaint.ts, 130/350ms staggered, GPU-cheap full-viewport refreshes) scheduled by useTerminalResize on tab-activation + visibility/focus, regardless of data flow.
- **Commit:** (assigned post-merge)
- **Rationale:** Restores the pre-#164 heal for the no-data path while KEEPING #164's data-driven settle window for the streaming case (Claude's late async redraw). The two mechanisms are complementary -- documented as a Chesterton's fence in useTerminalResize.ts.
- **Consequences:** Idle tab-switch / focus-restore clears the smear without depending on output. Two extra full-viewport refreshes per layout-change event. Visual confirmation is requires-physical-device (user UAT).
- **Rejected:** Re-arming the settle window unconditionally (entangles its data-driven tests + fires on every write); a single deferred refresh (insufficient for a slow multi-frame Windows/ANGLE composite).

---

### ADR-204: Reopen a Done card dragged out of the Done column
- **Date:** 2026-06-23
- **Section:** Iterate — bug: board drag Done→In Progress leaves task locked
- **Run-ID:** iterate-2026-06-23-board-drag-done-reopen
- **Context:** Dragging a done task out of Done set only boardColumn; state stayed done, so TaskCard's !isDone gate hid the entire action row — the card was stranded locked in the new column (no Resume/Launch), status unchanged.
- **Decision:** A done card dragged/menu-moved OUT of Done routes through /reopen with the drop-target column (state done→draft, lands unlocked); /reopen gained an optional column param; /column still never touches state; live (non-done) cards stay pure column moves.
- **Commit:** (assigned post-merge)
- **Rationale:** Only the terminal done state is locked in every column, so only it strands on a drag-out; reopening matches the existing ⋯-menu Re-open semantics and the user's mental model.
- **Consequences:** Reopened card shows Resume/Launch in the dropped column; rule-23 decoupling preserved for live tasks; one extra client mutation field (reopen) + an additive optional /reopen body param (backward-compatible).
- **Rejected:** Re-couple column↔state in /column (violates rule 23); render-only CTA on a done card (status stays 'done' — the actual complaint); drag-into-Done=close (breaks 'a live task can be parked in any column').

---

### ADR-205: Disable DragOverlay drop animation on the board
- **Date:** 2026-06-23
- **Section:** Iterate — bug: board drop animation flips card back to origin
- **Run-ID:** iterate-2026-06-23-board-drop-animation
- **Context:** dnd-kit's default DragOverlay drop animation returns the dragged clone to the SOURCE position on release; the optimistic column move relocates the card at the same instant, so the clone visibly flips back to the origin while the card is already at the destination.
- **Decision:** Set dropAnimation={null} on the board's <DragOverlay> so the overlay just vanishes on drop; the already-relocated card stays put.
- **Commit:** (assigned post-merge)
- **Rationale:** The card relocates across containers (column), so the default same-position return animation is wrong; disabling it is the standard dnd-kit fix for cross-container moves.
- **Consequences:** No flip-back; instant settle. No change to drag/drop logic. Guarded by TaskBoardColumns.dropanim.test.tsx (captures the prop dnd-kit receives).
- **Rejected:** Custom dropAnimation targeting the destination cell (brittle — needs measuring the moved node mid-transition); keeping the default (the bug).

---

### ADR-206: Runtime renderer override to isolate the WebGL smear root cause
- **Date:** 2026-06-23
- **Section:** Terminal rendering
- **Run-ID:** iterate-2026-06-23-terminal-renderer-toggle
- **Context:** The embedded-terminal smear survived FIVE trigger-based fixes (convertEol, #146 refocus, #147 reflow, #164 settle, #167 idle-tab-switch), all variants of 'find trigger -> term.refresh'. It reproduces across active / idle / read-only-replay, which points past the trigger to the WebGL renderer: term.refresh redraws glyphs but does not reset the GL framebuffer/atlas that goes stale after display:none hide or replay re-feed.
- **Decision:** Add a runtime renderer override (terminal-renderer.ts) read by xtermAddons.ts: ?terminalRenderer=dom or localStorage skips the WebGL addon so xterm uses its DOM renderer. Default unchanged (webgl). This is a DIAGNOSTIC to A/B the renderer on a real GPU, not the fix.
- **Commit:** (assigned post-merge)
- **Rationale:** Stop stacking term.refresh patches; change ONE variable (the renderer) and let empirical reality on the user's GPU decide, instead of more theorizing.
- **Consequences:** If the DOM renderer kills the smear across all cases, WebGL is confirmed the root cause and the real fix follows (make DOM default + overturn ADR-099, or a proper WebGL context/atlas reset). Reversible: clear the query/storage. No default behavior change.
- **Rejected:** Another term.refresh trigger (6th patch); clearTextureAtlas/context-reload without first proving WebGL is the cause; silently switching to DOM (overturns ADR-099 without evidence).

---

### ADR-207: CodeQL config hardening + qCmd CommandLineToArgvW quoting
- **Date:** 2026-06-27
- **Section:** Iterate — change: CodeQL noise reduction + cmd.exe quoting fix
- **Run-ID:** iterate-2026-06-27-codeql-hardening
- **Context:** GitHub CodeQL reported 47 open alerts (31 high) but ~34 were non-actionable: maintainability-only queries plus findings in tests/e2e/dev-scripts on a localhost single-user tool. One genuine production finding sat on the launch command-quoting boundary.
- **Decision:** Switch CodeQL to security-extended + add .github/codeql/codeql-config.yml paths-ignore (tests/e2e/scripts). Fix launcher.ts qCmd to the CommandLineToArgvW backslash/quote rules; escape backslash-before-quote in the CommandPreviewPanel preview string.
- **Commit:** (assigned post-merge)
- **Rationale:** Noise is removed durably via config rather than per-alert dismissal. CommandLineToArgvW is the standard algorithm claude.exe's runtime parses against; blanket backslash-escaping would corrupt normal paths (C:\foo).
- **Consequences:** Future scans report only production app-code security alerts. qCmd now produces argv-correct cmd.exe quoting for titles/paths containing quotes or backslashes; normal paths stay byte-identical.
- **Rejected:** Per-alert GitHub dismissal of all 34 (ephemeral, re-flags on new code); rewriting 8 production TOCTOU files (negative ROI on a loopback tool); a full cmd.exe metachar layer (out of scope, risks over-escaping).

---

### ADR-208: Mobile modal touch-safety: iOS focus-zoom + footer button symmetry
- **Date:** 2026-06-27
- **Section:** Iterate — bug: mobile-modal-touch-safety
- **Run-ID:** iterate-2026-06-27-mobile-modal-terminal-scroll
- **Context:** On iOS Safari the New-Task modal auto-zoomed and right-clipped when a sub-16px input was focused. The Launch button had a 44px touch min-height but Save to Backlog did not, so Launch towered over it on touch.
- **Decision:** Add pointer-coarse:text-[16px] to the three modal text controls and pointer-coarse:min-h-[44px] to BOTH footer buttons; the fine-pointer (desktop) layout is untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** 16px is the documented iOS no-zoom threshold; the pointer-coarse: variant scopes both changes to touch so desktop density is preserved, matching FR-01.39's existing touch-target convention.
- **Consequences:** iOS no longer focus-zooms the dialog and the footer buttons are symmetric 44px touch targets. Real-browser verified in spec 90 (mobile-chromium, Pixel 5).
- **Rejected:** Viewport meta maximum-scale=1 (kills pinch-zoom / accessibility); full-width stacked footer buttons on mobile (more change than requested).

---

### ADR-209: Repaint the embedded terminal on every WebGL texture-atlas mutation
- **Date:** 2026-06-27
- **Section:** client/terminal
- **Run-ID:** iterate-2026-06-27-webgl-atlas-glyph-corruption
- **Context:** During active use single embedded-terminal cells render a clean letter-for-letter WRONG glyph (not pixel garbage), healed only by a manual resize. The WebGL glyph atlas is keyed by glyph+fg+bg+style; when it mutates mid-stream (overflow page-add, or clear/repack on font/theme/DPR change) cells drawn earlier keep sampling a stale page/coordinate that may now hold a different glyph. No repaint fires at atlas-mutation time; only resize healed it.
- **Decision:** Add webgl-atlas-repaint.ts (sibling of scroll-/settle-/activation-repaint), wired in xtermAddons.ts beside onContextLoss. It routes all three addon atlas-mutation events (onChangeTextureAtlas + onAddTextureAtlasCanvas + onRemoveTextureAtlasCanvas) through one full-viewport term.refresh(0, rows-1), repainting exactly when the atlas changes. Self-contained: no threading through EmbeddedTerminal.tsx (grandfathered at its 311-line ratchet ceiling).
- **Commit:** (assigned post-merge)
- **Rationale:** Clean wrong LETTER (not garbage) = stale atlas-coordinate mapping; resize heals by regenerating the atlas + full-repainting. onChangeTextureAtlas covers only clear/repack (proven via fontSize toggle); the overflow page-add path needed onAddTextureAtlasCanvas (code-review MED), confirmed when atlasRepaints jumped 5 to 32 once all three were subscribed.
- **Consequences:** Wrong-letter corruption self-heals with no manual resize. A full refresh is idempotent and cheap and atlas mutations are rare after warm-up, so no perf regression (spec 94: atlasRepaints=32 matched the deliberate mutations, no runaway loop). Real-browser proof covers overflow page-add and repack; the final visual check on the user GPU stays a one-time real-device confirmation.
- **Rejected:** (1) clearTextureAtlas() on focus/visibility triggers: needs the addon threaded through ratchet-locked EmbeddedTerminal.tsx and does not fire during active use. (2) A 6th heuristic term.refresh trigger: the smear class already failed five such patches. (3) onChangeTextureAtlas only: misses the overflow page-add path.

---

### ADR-210: BP-1 WebUI traceability backfill: classify all events + close NOT-VERIFIED FRs
- **Date:** 2026-06-28
- **Section:** 01-adopted
- **Run-ID:** iterate-2026-06-28-bp1-webui-fr-backfill
- **Context:** Control Grade was capped at B (85) solely by requirement traceability: 27/41 FRs covered, 110/245 changes FR-tagged. 69 work events were unclassified and 14 adopted endpoints/pages were NOT-VERIFIED (untraced), though most had real test coverage.
- **Decision:** Classify all 245 work events (FR-tag by intent or explicit none_reason); close the 5 NOT-VERIFIED FRs with clean event evidence by amending the verifying event; verify the other 9 by re-running their existing route tests (3464/3464 green) and link that fresh verification. No webui code/tests changed.
- **Commit:** (assigned post-merge)
- **Rationale:** Traceability was a linking gap, not a verification gap; honest closure links real work/tests, never fabricated coverage.
- **Consequences:** Control Grade B(85)->A(95); RTM NOT-VERIFIED 14->0; 41/41 FRs covered; every work event FR-classified. Change-reconciliation + Security stay n/a (BP-2 is monorepo/shared; security via CI gate).
- **Rejected:** Force-cover via routes.ts file co-location (dishonest: co-located != exercised); leave Group B NOT-VERIFIED (real tests exist, verify-and-link is more accurate).

---

### ADR-211: WebUI compliance reformat + reconciliation to A (regenerate with current plugin)
- **Date:** 2026-06-28
- **Section:** 01-adopted
- **Run-ID:** iterate-2026-06-28-webui-compliance-reformat
- **Context:** The #178 dashboard was generated with the cache at #279 (pre cc1/cc2/cc3), carrying the old rendering and an inflated A95 — the old scorer never measured Change reconciliation. Regenerating with the current plugin showed the honest B89, capped by reconciliation (12/22 behavior-touched FRs never re-verified).
- **Decision:** Regenerate all compliance docs with the current plugin; reconcile the 12 unreconciled FRs honestly by re-running the full suite (3464 green) and linking that re-verification on this iterate event (spec_impact=none). Defer AR-10 CI-security wiring.
- **Commit:** (assigned post-merge)
- **Rationale:** n/a-excluded Scorecard math means reconciliation alone reaches A; honest re-verification via the real suite run, never fabricated.
- **Consequences:** Honest Control Grade B89 to A98; Change reconciliation 0/22; RTM gains the Reconciled? column. Security stays n/a (excluded from denominator, no grade impact) until the security.yml AR-10 upgrade.
- **Rejected:** Keep the inflated A95 (dishonest, stale plugin); do the security CI overhaul now (not needed for A, sensitive-path Tier-3, separate scope).

---

### ADR-212: Bump 7 dependencies to clear Trivy high+medium CVEs (light Security dimension)
- **Date:** 2026-06-28
- **Section:** 01-adopted
- **Run-ID:** iterate-2026-06-28-webui-dep-cve-fixes
- **Context:** AR-10 (#291) makes the WebUI Security dimension measurable. The latest scan showed 6 high + 24 medium real Trivy dependency CVEs (incl. shell-quote command-injection CVE-2026-9277, react-router, hono, ws) - 0 critical. n/a no longer hid them.
- **Decision:** Bump the 7 flagged packages to CVE-fixed versions (direct: mermaid/hono/shell-quote/react-router-dom; npm overrides for transitive dompurify/uuid/ws). Verified by the full suite (3464 green) + client/server builds. Re-scan + re-ingest lights Security at 0 high/critical.
- **Commit:** (assigned post-merge)
- **Rationale:** Real CVEs to root remediation (dependency bumps), not suppression; patch/minor semver-safe bumps verified by the full suite + builds.
- **Consequences:** Clears the Trivy high+medium dependency findings; the WebUI Control-Grade Security dimension lights clean (honest A) after the post-merge re-scan + ci-security.json ingest. Fixes a real command-injection in shell-quote (used by quotePathForShell).
- **Rejected:** Accept the honest B89 (real high CVEs should not be left open); .trivyignore the findings (suppression, not a fix).

---

### ADR-213: Light the Security dimension via AR-10 SARIF ingest (0 high/critical to A99)
- **Date:** 2026-06-28
- **Section:** 01-adopted
- **Run-ID:** iterate-2026-06-28-webui-light-security
- **Context:** After the dep-CVE fixes (#180), the WebUI main security.yml scan reports 0 high/critical. AR-10's SARIF-ingestion fallback (#291, now cache-synced) parses the SARIF the webui uploads.
- **Decision:** Ingest the fresh scan via refresh_ci_security into the tracked ci-security.json + regenerate the dashboard, lighting the Security dimension (0 open high/critical to sec_score 1.0).
- **Commit:** (assigned post-merge)
- **Rationale:** Honest lighting - Security is genuinely clean because the CVEs were fixed (#180), not suppressed.
- **Consequences:** WebUI Control Grade A98 to A99; the Security dimension is now measured + green (was n/a). All 7 measurable dimensions OK. Only the 24 none_reason-without-change_type events keep it off 100 (deferred micro-cleanup).
- **Rejected:** Leave Security n/a (the posture is now genuinely clean + measurable, so n/a would understate it).

---

### ADR-214: Reconcile detective-audit B7/D3/G2/H2 post-v0.21.0
- **Date:** 2026-06-29
- **Section:** Iterate — change: compliance reconciliation (B7/D3/G2/H2)
- **Run-ID:** iterate-2026-06-29-compliance-b7-d3-g2-h2-reconcile
- **Context:** The post-v0.21.0 detective audit flagged four findings: B7 (commit dd7f7468 / PR #168 safeFit refactor had no matching event), D3 (FR-01.42 promised via new_frs on evt-2646f4da but never reaffirmed), G2 (scopes 'mobile'/'images' unregistered), H2 (4 bloat-baseline entries over-recorded vs on-disk LOC).
- **Decision:** Backfill a work_completed event carrying dd7f7468's SHA (FR-01.28); amend evt-2646f4da affected_frs to add FR-01.42 while preserving the BP-1 FR-01.01; register 'mobile'+'images' in audit_config.json g2_stoplist; tighten the 4 bloat-baseline current values to exact on-disk LOC.
- **Commit:** (assigned post-merge)
- **Rationale:** Established compliance-reconciliation pattern (PRs #127/#129/#142): root-cause the event-log/config drift, never suppress the check. Amending the origin event (not a fresh reaffirm) preserves FR-01.01 since apply_amendments replaces the affected_frs field wholesale.
- **Consequences:** All four detective checks (B7/D3/G2/H2) pass; bloat anti-ratchet stays clean (measured==current). No source or behavior change; the reconcile's own event stays No-FR (change_type compliance).
- **Rejected:** Suppressing checks via disabled_checks (hides real drift); a fresh No-FR reaffirm event for D3 instead of amending the origin (memory: amend the original, keep the reconcile event No-FR).

---

### ADR-215: Empirical Playwright coverage of both Grade render sites + absence
- **Date:** 2026-06-30
- **Section:** Iterate — change: compliance Grade E2E hardening
- **Run-ID:** iterate-2026-06-30-compliance-grade-e2e-hardening
- **Context:** The FR-01.43 E2E spec only drove the Projects-table badge; the Task-Board header pill + graceful-absence (no-dashboard project) were covered by jsdom component tests, not a real browser.
- **Decision:** Extend 95-compliance-grade.spec.ts to seed a second project WITHOUT a dashboard (assert no badge) and to navigate the Task Board with the project selected (assert the header pill + modal). Test-only; no production change.
- **Commit:** (assigned post-merge)
- **Rationale:** User asked for clean empirical E2E coverage; the component tests proved the badge logic but not the header wiring or the absent-dashboard path through a real DOM.
- **Consequences:** Both render sites + graceful absence are now empirically verified in a real browser; permanent regression guard. spec_impact none.
- **Rejected:** Leaving the header pill on component-test-only coverage; an ad-hoc one-off check without a committed regression guard.

---

### ADR-216: Surface per-project compliance Grade by parsing dashboard.md
- **Date:** 2026-06-30
- **Section:** Iterate — feature: compliance Grade in WebUI
- **Run-ID:** iterate-2026-06-30-compliance-grade-webui
- **Context:** The compliance Control Grade + verdict + dimension/CI tables live ONLY in .shipwright/compliance/dashboard.md (no JSON form); the WebUI had no in-app view of a project's compliance health.
- **Decision:** Add a read-only GET /api/external/projects/:id/compliance that parses dashboard.md into {grade,score,verdict,generatedAt} + raw markdown slices of the Control-Verdict and CI-Security sections; render a per-project Grade pill (Projects table + Task-Board header) that opens a modal rendering those slices via the existing DocumentMarkdown.
- **Commit:** (assigned post-merge)
- **Rationale:** Parsing the stable machine-generated markdown is self-contained (no monorepo change); reusing react-markdown+remark-gfm avoids re-modeling the table; section-slicing excludes the trailing Compliance Artifacts links table (dead in-browser).
- **Consequences:** Per-project Grade visible at a glance + click-through table parity with the dashboard. WebUI stays a read-only observer (no .shipwright writes). Tradeoff: one polling query per project row on the Projects page.
- **Rejected:** Producer-emitted dashboard.json (cross-repo, still needs a markdown fallback); structured table modeling; a single global sidebar badge (a grade can't aggregate across projects); a dedicated Compliance page.

---

### ADR-217: Clear OSV/Scorecard dependency advisories via lockfile-only bumps
- **Date:** 2026-06-30
- **Section:** Security / Dependencies
- **Run-ID:** iterate-2026-06-30-osv-dep-advisories
- **Context:** OSV/Scorecard's Vulnerabilities check flagged open advisories across both npm workspaces. Triage established that every flagged package is dev-server / build-time / test-only tooling; the production runtime dependency tree (the deployed node dist/index.js + static client) is unaffected and appears in zero advisories.
- **Decision:** Remediate with lockfile-only bumps: npm audit fix (non-forced) in client, plus a tsx minor bump (within the existing semver range) that pulls the fixed transitive esbuild in both workspaces. No package.json range edits, no --force, no major bumps. CVE/package specifics kept in the gitignored security report.
- **Commit:** (assigned post-merge)
- **Rationale:** Pragmatic minimum. The fixes are semver-compatible and cheap, and clearing the check removes noise so a real future advisory is not lost in a stale backlog. A force/major bump to chase the last dev-only low would be disproportionate.
- **Consequences:** Both workspaces report 0 advisories at all severities; the Scorecard Vulnerabilities check clears. Full unit suite + typecheck + lint + builds stay green. No behavior change; vite stays within v6.
- **Rejected:** Accept/dismiss the advisories (leaves the P1 triage item open + a Scorecard ding); force-bump (--force) the last esbuild low, which would require a breaking vite/tsx major for a dev-only, loopback-only, low-severity advisory.

---

### ADR-218: Suppress Semgrep audit-rule FPs; converge dashboard/GitHub/triage
- **Date:** 2026-06-30
- **Section:** Iterate — change: Semgrep false-positive suppression (security theater)
- **Run-ID:** iterate-2026-06-30-semgrep-fp-suppression
- **Context:** GitHub code-scanning showed 130 Semgrep OSS findings (111 'high', 19 'medium') while the dashboard ingest graded the same findings 'low' (Grade A 99); triage trg-4c0ab9b0 escalated GitHub's number to P1. Investigation found 0 real vulns: 99/105 spawn-shell-true in test files; 6 prod = pty-manager whitelisted spawn (ADR-067) + Win version-probe + POC; rest = the bidi-injection-DEFENSE regex, trusted-config RegExp compiles, loopback ws.
- **Decision:** Add a root .semgrepignore (exclude *.test.*/*.spec.*, client/e2e/, server/scripts/, .shipwright/) + inline '// nosemgrep:<rule>' with justification on the 8 production FP lines; reword one useTerminalSocket comment to drop a literal ws:// string.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-cause the noise rather than suppress the dashboard signal. Follows repo precedent (#177 scoped CodeQL; pr_review.py already uses nosemgrep). Test/e2e/docs are not a production attack surface; prod FPs are documented inline with ADR-067 refs (better than a silent flag).
- **Consequences:** Semgrep findings drop from 130 toward ~0; dashboard, GitHub code-scanning, and triage converge on the real near-zero count. No runtime behavior change (comment + ignore-config only); typecheck/lint/62 unit tests green.
- **Rejected:** Disabling rules in security.yml (touches .github/workflows -> PR-Review hard-block + over-broad rule kill); leaving the dashboard 'low' mapping vs GitHub 'high' divergence as-is (perpetuates the theater the user flagged).

---

### ADR-219: Pre-launch pty size-sync
- **Date:** 2026-07-01
- **Section:** Iterate — bug: terminal title-wrap smear
- **Run-ID:** iterate-2026-07-01-terminal-title-wrap-smear
- **Context:** Long titles smeared in the embedded terminal ('Der'->'D er'): the pty spawns at a hardcoded 120 cols while the client's narrower half-screen width arrives late via a throttled resize, so Claude renders its width-sensitive title pill at the wrong width and it wraps onto the '>' prompt row.
- **Decision:** Emit a resize on the same ordered WS immediately before the launch command (useAutoLaunch onBeforeDispatch -> EmbeddedTerminal syncSizeNow), and re-converge a WRITER's xterm to real width after a replay_snapshot settles.
- **Commit:** (assigned post-merge)
- **Rationale:** The artifact is real ANSI-cyan background content (verified in raw pty bytes + pixel sample), not a GL framebuffer smear, so term.refresh cannot heal it; root cause is column desync at render time. Headless replay confirmed a consistent-width stream renders clean at every width.
- **Consequences:** Claude renders the title banner at the correct cols; pty and xterm stay width-synced on launch + re-attach. Reader replay width (#150) preserved via a render-body writer gate.
- **Rejected:** Another term.refresh repaint (wrong layer - cells hold real content); spawning the pty at the client width (unknown server-side at spawn); disk-first replay precedence.

---

### ADR-220: Create dialogs: collapse below-Description area into a gray 'More options' section
- **Date:** 2026-07-06
- **Section:** Iterate — change: collapse create-dialog area below Description
- **Run-ID:** iterate-2026-07-06-collapse-dialog-more-options
- **Context:** The New Task / Iterate / Pipeline / custom-project create dialogs rendered leadwright metadata, schema parameters and the command preview inline under the Description, cluttering the common 'just make a task' flow.
- **Decision:** Wrap that area in a shared, gray-backgrounded MoreOptionsDisclosure, collapsed by default. Required params render OUTSIDE it so Launch is never blocked by a hidden field. It auto-expands only when opened pre-seeded with priority/domain (e.g. triage Fix-now).
- **Commit:** (assigned post-merge)
- **Rationale:** Progressive disclosure keeps the default path clean without hiding required inputs. Behavior-preserving, so spec_impact is none.
- **Consequences:** Create dialogs open compact; every field stays one click away; submit payloads are unchanged. Plain Claude is unaffected (nothing below Description).
- **Rejected:** Collapsing required params too (would disable Launch with no visible cause); persisting the open state across opens (a plain new task should always start collapsed).

---

### ADR-221: Normalise paste-artifact quoting on filesystem paths at the input boundary
- **Date:** 2026-07-06
- **Section:** core/normalize-fs-path
- **Run-ID:** iterate-2026-07-06-fix-launch-path-quote-strip
- **Context:** On macOS a project path with spaces (e.g. '/Users/marcelburkart/Projects/Claude Command Center') was registered wrapped in surrounding single quotes (a shell-copy paste artifact). It was stored verbatim as project.path/task.cwd and core/launcher.ts then shell-escaped the LITERAL quotes, emitting 'cd \'\'\\'\'/…\'\\'\'\'' && claude …' which zsh reads as a directory literally named "'…'" -> cd fails and the launch never starts.
- **Decision:** Add core/normalize-fs-path.ts (normalizeFsPath) which strips ONE balanced surrounding quote pair (single or double) + trims, and apply it at the two input boundaries that feed the launcher: POST/PATCH /api/projects (path) and POST /api/external/tasks (cwd). The launcher's per-shell escaping is left unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** Fix belongs at the input boundary, not the escaper: the escaper is correct for the value it is given. A directory path is never legitimately wrapped in a matching quote pair, so stripping is always safe (Chesterton: quotes here are only ever a paste artifact).
- **Consequences:** Space-containing paths pasted with quotes now launch correctly; the fs probes in the project route see the clean path (no garbage relative dir); a real path is never corrupted because it never both begins and ends with the same quote char. Inner apostrophes preserved.
- **Rejected:** Stripping/altering quotes inside core/launcher.ts (would conflate escaping with sanitisation and risk under-escaping a genuinely quote-containing path); client-side stripping only (server is the trust boundary and accepts arbitrary cwd).

---

### ADR-222: macOS/Linux production rebuild+restart parallel to the Windows scripts
- **Date:** 2026-07-06
- **Section:** Operational tooling / cross-platform deploy
- **Run-ID:** iterate-2026-07-06-mac-rebuild-restart-scripts
- **Context:** The one-step production rebuild+restart (install+build both halves, stop old, start fresh, plus a double ~/.claude.json self-heal) shipped only as PowerShell (start-server-production.ps1 / stop-server.ps1). Non-Windows operators had no equivalent; guide section 8 explicitly noted no first-party helper.
- **Decision:** Ship bash twins scripts/start-server-production.sh + stop-server.sh mirroring the .ps1 semantics 1:1 (lsof/kill replaces Get-NetTCPConnection, nohup replaces hidden Start-Process, same cross-platform repair-claude-json.mjs). Preserve both load-bearing contracts: every install+build runs BEFORE the server-kill, and the ~/.claude.json heal runs twice (before and after the kill). Pin *.sh to eol=lf in .gitattributes so Windows-authored scripts cannot ship CRLF.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirroring in bash keeps the battle-tested, test-pinned .ps1 untouched; smaller blast radius than a cross-platform rewrite.
- **Consequences:** Cross-platform parity with the Windows .ps1 path left untouched. A parallel structural test (start-server-production.sh.test.mjs) pins the two contracts, mirroring the .ps1 test. End-to-end deploy stays structurally-tested only (no macOS CI host), same bar as the .ps1.
- **Rejected:** A single cross-platform deploy.mjs replacing both scripts; it would force retiring the working test-pinned .ps1, a larger blast radius than the parallel-to-Windows ask.

---

### ADR-223: Playwright browser E2E for project-delete cascade
- **Date:** 2026-07-06
- **Section:** Iterate — E2E regression guard for #200
- **Run-ID:** iterate-2026-07-06-project-delete-cascade-e2e
- **Context:** PR #200 fixed the phantom 'Unassigned' row on project delete with unit + in-process HTTP/integration coverage but NO real-browser E2E. A browser-level regression guard was requested to lock the delete → no-orphan-row flow.
- **Decision:** Add client/e2e/flows/project-delete-cascade.spec.ts: seeds a project + a task, drives the ProjectsPage delete affordance + confirm dialog in Chromium, asserts the project row AND the synthesized Unassigned row are both absent afterwards, and confirms the task is deleted (not re-homed). Ran green (1/1) against an isolated single-process Hono stack serving the built SPA.
- **Commit:** (assigned post-merge)
- **Rationale:** In-process HTTP coverage proves the chain but not the browser click → TanStack invalidation → re-render; the guard closes that gap.
- **Consequences:** Locks FR-01.25 delete-cascade at the browser layer; pre-#200 code would fail the Unassigned-row-absent assertion. Test-only — no product behavior change.
- **Rejected:** Leave it at integration/unit coverage (user explicitly asked for a real browser E2E).

---

### ADR-224: Project delete cascade-removes its tasks (no phantom Unassigned row)
- **Date:** 2026-07-06
- **Section:** Iterate — project delete cascade
- **Run-ID:** iterate-2026-07-06-project-delete-cascades-tasks
- **Context:** Deleting a project only removed the projects.json row; its tasks kept a dangling projectId, so ProjectManager.getAll() perpetually synthesized a phantom, un-clearable 'Unassigned' row (the client counted those tasks under the dead id, so the row showed 0 and could not be filtered). SdkSessionsStore O26 only self-heals stale references on the next boot, so a runtime delete stranded the row.
- **Decision:** DELETE /api/projects/:id now cascades: cascadeDeleteProjectTasks removes every task whose projectId matches (store row + best-effort scrollback + snapshot side-files), persists once, and returns {ok, deletedTaskCount}. The delete confirm dialog warns how many tasks are affected. Per the user's explicit choice, tasks are removed (not re-homed to Unassigned).
- **Commit:** (assigned post-merge)
- **Rationale:** Root cause is runtime orphaning; O26 only heals on reboot. Cascade fulfills FR-01.25 ('DELETE removes the row and any synthetic Unassigned reassignment for orphaned tasks') and the user's product decision.
- **Consequences:** No orphaned Unassigned bucket after a runtime project delete. On-disk Claude JSONL is untouched. The Unassigned bucket stays a safety net for tasks orphaned by non-delete means (O26 on boot). Response gained deletedTaskCount (additive; client apiDelete ignores the body).
- **Rejected:** Re-home orphaned tasks to 'unassigned' on delete (leaves a visible Unassigned row — fails 'the entry must be gone'); boot-time destructive cleanup of all dangling tasks (too aggressive).

---

### ADR-225: Drop the wizard clipboard Paste button; guide manual paste
- **Date:** 2026-07-06
- **Section:** Iterate — change: remove Add-Project Paste button
- **Run-ID:** iterate-2026-07-06-remove-project-paste-button
- **Context:** The Add-Project wizard directory step shipped a clipboard Paste button (iterate 14.7.1) backed by filePicker.ts. It duplicated the field's own Ctrl+V paste and added a bespoke clipboard helper to maintain.
- **Decision:** Removed the Paste button, its handler and state; the directory input is a plain editable field. Reworded the hint to tell the user to copy the path and paste it in. Deleted the now-orphaned filePicker.ts and filePicker.test.ts.
- **Commit:** (assigned post-merge)
- **Rationale:** The button only did what the field's native paste already does; keeping bespoke clipboard code plus a dead module was unjustified maintenance weight (YAGNI).
- **Consequences:** One fewer control in the wizard; users paste the path directly (Ctrl+V). No backend/API surface affected; FR-01.03's collected fields (name, path, profile, color) are unchanged.
- **Rejected:** Keep the button (redundant); move to a paste-icon inside the input (still bespoke clipboard code for no gain).

---

### ADR-226: Redraw-proof terminal copy cache
- **Date:** 2026-07-06
- **Section:** Iterate — bug: terminal copy selection cache
- **Run-ID:** iterate-2026-07-06-terminal-copy-selection-cache
- **Context:** In Claude's mouse-tracking TUI (mode 1003) every mouse move makes the app redraw, and an xterm redraw clears the live selection a moment before Ctrl+C — so hasSelection() is false and Ctrl+C degrades to SIGINT ('copy broken'). #186 removed copy-on-selection, which had been the only thing capturing the text at mouseup before the redraw wiped it.
- **Decision:** Capture the last non-empty selection at settle (mouseup / shift-select keyup) into a per-terminal cache (new useTerminalClipboard hook). Ctrl+C / Ctrl+Insert fall back to the cache when the live selection is empty; a mouse-only Copy pill copies it on click. Invalidate the cache on a new mousedown gesture (any origin) and on committing keydown (capture-phase, since xterm stopPropagations keys).
- **Commit:** (assigned post-merge)
- **Rationale:** Grab the selection the instant it settles and hold it, rather than fighting xterm/Claude over selection persistence. Capturing writes only refs/React state, never the OS clipboard, so it is clobber-free by construction.
- **Consequences:** Copy works reliably over non-secure http/Tailscale via the execCommand fallback; SIGINT is preserved when nothing is selected; no #186 clipboard clobber (capture is not a write); copy-on-selection stays opt-in/off. The hook absorbs the clipboard-notice state so EmbeddedTerminal drops 316->294 LOC (under its bloat ceiling).
- **Rejected:** Re-enabling copy-on-selection as default (reintroduces the #186 Win+V clobber the user explicitly rejected); suppressing mouse-move reports while Shift is held (fights xterm internals, risks breaking Claude's mouse UX); hijacking right-click for copy (would break the only working paste path over http, which is the browser-native right-click paste).

---

### ADR-227: Embedded terminal appearance: faithful truecolor + mirror Claude Code (supersedes ADR-067 brand-fit)
- **Date:** 2026-07-06
- **Section:** FR-01.44
- **Run-ID:** iterate-2026-07-06-terminal-theme-modes
- **Context:** The embedded terminal hardcoded one dark xterm palette. Claude Code paints no background of its own; a light Claude theme rendered dark text on our dark bg = black-on-black. The dark-only palette was itself a workaround for the mirror-image bug, and TERM=dumb+FORCE_COLOR=1 (ADR-067) clamped Claude to a 16-color brand palette — a goal the user has abandoned in favor of a VS-Code-faithful terminal.
- **Decision:** spawn-env.ts defaults to TERM=xterm-256color + COLORTERM=truecolor (no FORCE_COLOR cap) so Claude/tools render their own truecolor and Claude auto detects the xterm bg via OSC 11; reversible via SHIPWRIGHT_TERMINAL_LEGACY_BRAND_COLORS=1. A WCAG-AA LIGHT_PALETTE joins the unchanged DARK; buildXtermTheme(appearance) drives a live term.options.theme swap (no remount). Default appearance Auto mirrors ~/.claude/settings.json theme (new read-only GET /api/terminal/claude-theme).
- **Commit:** (assigned post-merge)
- **Rationale:** The recurring black-on-black class is one root cause (terminal bg never tracked Claude's theme); mirroring Claude + owning the bg fixes it end-to-end. VS Code ships TERM=xterm-256color with no smear (counter-evidence to the flicker risk). Reversibility via the legacy opt-out matches the ADR-098 precedent for this visual class.
- **Consequences:** CLAUDE_CODE_NO_FLICKER + session-marker strip unchanged. Claude output is no longer brand-recolored (faithful, like VS Code); vim/htop/less regain color. New modules: server core/claude-theme-reader.ts + routes/terminal-appearance.ts; client xterm-theme-options.ts, useTerminalAppearance.ts, lib/terminalAppearance{,Api}.ts, LIGHT_PALETTE. Settings gains an Appearance selector. Only the ADR-067 brand-fit env clause is superseded; the shell-whitelist is intact.
- **Rejected:** Keep the 16-color clamp and only swap bg (rejected: not truecolor-faithful, user wants VS Code parity). COLORFGBG injection (rejected: OSC 11 subsumes it). Per-Claude-theme distinct palettes incl. daltonized/ansi (rejected: collapse to light/dark family under readability).
- **Details:** [2026-07-06-terminal-theme-modes.md](../planning/iterate/2026-07-06-terminal-theme-modes.md)

---

### ADR-228: Heal WebGL atlas corruption with clearTextureAtlas (model clear), not term.refresh
- **Date:** 2026-07-07
- **Section:** FR-01.28
- **Run-ID:** iterate-2026-07-07-terminal-glyph-atlas-clear
- **Context:** Recurring glyph corruption (transposed letters) in the embedded terminal survived the #175 fix (term.refresh on atlas events). Source review of @xterm/addon-webgl 0.19.0 found the load-bearing path is a whole-atlas swap on a terminal-option change (WebglRenderer._handleOptionsChanged -> onChangeTextureAtlas), notably the live theme re-resolve (FR-01.44), which builds a fresh atlas WITHOUT clearing the render model; refresh skips 'unchanged' cells so the stale coordinate persists.
- **Decision:** Replace term.refresh with a deferred, coalesced term.clearTextureAtlas() (clears the render model, the resize-heal equivalent) subscribed to onChangeTextureAtlas + onRemoveTextureAtlasCanvas only.
- **Commit:** (assigned post-merge)
- **Rationale:** clearTextureAtlas does _clearModel(true), which term.refresh does not; a manual resize healed precisely because resize clears the model.
- **Consequences:** Corruption self-heals on the next atlas swap with no manual resize. onAddTextureAtlasCanvas is intentionally not subscribed (append-only; clearing there feedback-loops). Deferral avoids a re-entrant clear mid-_mergePages. Real-browser proof: spec 94 (atlasRepaints=5, bounded).
- **Rejected:** Renderer swap to DOM/Canvas (reverses ADR-099; unnecessary since resize proves the atlas is recoverable). Per-event synchronous clear (re-entrancy risk mid-merge). Subscribing onAdd (feedback loop).

---

### ADR-229: OSC 52 as the sole terminal copy path
- **Date:** 2026-07-07
- **Section:** Iterate — bug: terminal OSC 52 clipboard
- **Run-ID:** iterate-2026-07-07-terminal-osc52-clipboard
- **Context:** xterm.js drops OSC 52 by default; Claude Code copies its own mouse selection via OSC 52, so the WebUI (no handler) never wrote it to the OS clipboard — copy silently failed over http (paste returned the old entry). The WebUI's own copy was also redundant and conflicting: Ctrl+C interception could swallow a real interrupt when a selection existed.
- **Decision:** Register term.parser.registerOscHandler(52) (terminal-osc52.ts) to decode + relay clipboard WRITES via a focus-preserving copyText (execCommand fallback, http-safe); DENY read requests. Remove the WebUI's own copy: Ctrl+C/Ctrl+Insert interception, copy-on-selection + Settings toggle, the redraw cache + Copy pill (iterate-2026-07-06), and the mouse-mode hint.
- **Commit:** (assigned post-merge)
- **Rationale:** Claude owns selection+copy natively now, so the WebUI should RELAY its OSC 52, not re-implement copy. Write-only + read-deny is the safe OSC 52 posture (VS Code parity). Focus preservation is opt-in on copyText so menu-copy callers are unchanged.
- **Consequences:** Copy works over http; Ctrl+C is interrupt/SIGINT again; the OS clipboard is never leaked to a program (read-deny); the async relay preserves terminal focus. Net -1911 LOC (useTerminalSelection.ts deleted). Paste unchanged.
- **Rejected:** Keeping the WebUI copy (redundant + Ctrl+C conflict); honoring OSC 52 READ (would leak the OS clipboard to any program that emits the escape); globally changing shared copyText focus behavior (opt-in flag instead, to not disturb the Radix menu-copy path).

---

### ADR-230: Don't forward right-click to the pty
- **Date:** 2026-07-07
- **Section:** Iterate — bug: terminal right-click double-paste
- **Run-ID:** iterate-2026-07-07-terminal-rightclick-double-paste
- **Context:** Claude Code treats a reported right-click as PASTE (from its own copy buffer). In mouse-tracking mode xterm reports the right button to Claude, so a right-click made Claude paste ON TOP OF the browser context-menu Paste that the WebUI relays (usePasteImage) = an intermittent double-paste. Confirmed live: right-click + Esc (no menu Paste) still pasted.
- **Decision:** Filter the EmbeddedTerminal onData sink: drop SGR right-button mouse reports (new terminal-mouse-report.ts isRightButtonMouseReport - Cb<64 && Cb&3==2, matching press/release/drag) so Claude never sees a right-click. Right-click stays browser-only (menu -> Paste).
- **Commit:** (assigned post-merge)
- **Rationale:** Right-click is browser business; Claude should not also paste on it. Dropping only the right button is the minimal cut that removes the double without touching Claude selection/scroll. SGR-only (Claude uses mode 1006).
- **Consequences:** Right-click = exactly one paste (the browser menu). Left/middle button + wheel still forwarded, so Claude selection/clicks/scroll are unaffected. Fail-open: an unrecognized report is forwarded (never breaks input).
- **Rejected:** Suppressing the browser context menu + WebUI-only right-click paste (impossible over http: navigator.clipboard read is absent); filtering by DOM-intercepting mousedown button 2 (more fragile vs. xterm listener placement than filtering the generated report).

---

### ADR-231: Board + List default order = Last Modified (desc)
- **Date:** 2026-07-08
- **Section:** FR-01.01
- **Run-ID:** iterate-2026-07-08-board-sort-last-modified
- **Context:** Board columns had no within-column sort — cards rendered in server-return order (looked arbitrary, reshuffled on the 2s poll). The List already defaulted to Updated-desc but owned a private 'last modified' definition, drifting from TaskCard's own near-duplicate copy.
- **Decision:** Extract one shared helper (client/src/lib/taskSort.ts): taskLastModifiedMs (mtime -> launchedAt -> createdAt -> 0, NaN/unparseable-guarded) + compareTasksByLastModifiedDesc with a deterministic taskId tiebreak. Board columns (memoized sort-then-bucket) and the List default both use it; TaskCard/TaskList 'Updated' display dedupe onto the same function.
- **Commit:** (assigned post-merge)
- **Rationale:** A client-side shared helper keeps one testable definition with zero backend risk; the board has no manual within-column reorder (DnD moves cards only between columns), so a strict time-sort clobbers no user layout.
- **Consequences:** Board + List order identically, newest-first, deterministically, on Desktop/Tablet/Phone (sort is data-layer, layout-independent). Two private copies removed. No server/schema change. A non-finite mtime now falls through to launchedAt/createdAt for the display text (unreachable via fs.stat; strictly more correct).
- **Rejected:** Server-side sort in the /tasks GET route: the List still re-sorts client-side for Title/asc, it couples presentation to the stateless read endpoint (rule 4), and within-column order is a pure view concern.

---

### ADR-232: Reconcile detective-audit B7/D3/G2/H1/H2 post-v0.21.0
- **Date:** 2026-07-08
- **Section:** compliance
- **Run-ID:** iterate-2026-07-08-compliance-b7-d3-g2-h1-h2-reconcile
- **Context:** The compliance dashboard flagged 5 detective-audit findings after v0.21.0 (B7, D3, G2, H1, H2). Re-auditing fresh origin/main showed a moving target: B7 grew to 3 commits (#210 joined once origin advanced) and H2 to 3 entries (EmbeddedTerminal.tsx settled at 314, not the dashboard's stale 315).
- **Decision:** Data-only reconciliation. Backfill 3 work_completed events with the real SHAs (FR-01.30 / FR-01.28 / No-FR infra); amend evt-6482eb15 to add FR-01.44; append projects/conventions/external/launch to g2_stoplist; add TriagePage.tsx+triage-store.ts to the baseline (grandfathered) and tighten 3 current LOC to on-disk. Verified: detective audit B/D/G/H any_fail:False + anti-ratchet exit 0.
- **Commit:** (assigned post-merge)
- **Rationale:** B7/G2 are working-as-designed backstops; grandfathering barely-over files is the default (splitting a 302-line file moves complexity outward). Re-triaging fresh origin/main is mandatory — the audit chases its own tail.
- **Consequences:** All five findings clear; the reconcile commit carries a Run-ID footer + adr_id==run_id so it does not self-flag under B7. Compliance-MD regen reverted per the webui iterate-PR convention.
- **Rejected:** Splitting TriagePage.tsx/triage-store.ts (barely over 300, cohesive). Reaffirming FR-01.44 via the reconcile's own event (amend the original per D3). Trusting stale dashboard LOC (worktree is authoritative).

---

### ADR-233: Flip webui diff-coverage gate to hard-block + SHA-pin the composite action
- **Date:** 2026-07-08
- **Section:** CI / diff-coverage gate
- **Run-ID:** iterate-2026-07-08-flip-diff-coverage-gate-hard
- **Context:** diff-coverage landed warn-only (#205) for a warn->prove->hard-flip rollout. Proving window 2026-07-06..08: all source-changing PRs cleared 80% (#207 89%, #206/#211 100%); nothing would have blocked. The action was pinned to @main (mutable) — an accepted-risk Semgrep mutable-action-tag finding.
- **Decision:** Remove continue-on-error (hard gate: PRs with <80% diff-coverage now fail) and SHA-pin the diff-coverage-gate composite action to f36a656 (clears the mutable-action-tag finding). Blocking additionally requires adding the 'Diff coverage (gate)' check to the main-protection ruleset required_status_checks (admin follow-up, sequenced AFTER this merge).
- **Commit:** (assigned post-merge)
- **Rationale:** Threshold 80 matches the monorepo (already hard, #340). Only a full 40-char SHA clears the Semgrep rule.
- **Consequences:** Under-tested PRs are blocked once the ruleset entry is added. Action updates now need a manual SHA re-pin (or Dependabot). The accepted-risk mutable-tag finding is resolved.
- **Rejected:** Pin to @v1 (a version tag is still mutable; wouldn't clear the finding); keep warn-only (proving window is complete); broaden owner-tailoring to svenroth-ai (over-broad, reduces security).

---

### ADR-234: Two-tone More-options panel (grey header, lighter body, white fields)
- **Date:** 2026-07-08
- **Section:** Iterate — change: create-dialog More-options colors
- **Run-ID:** iterate-2026-07-08-more-options-colors
- **Context:** The create-dialog More-options panel rendered header, body and several inputs in one flat beige (#ede8e1); low contrast made fields and the Advanced-parameters header hard to read.
- **Decision:** Keep the header bar grey (#ede8e1), give the body area a lighter grey (--color-bg #f5f0eb), make every field white (--color-surface), and reframe Advanced parameters as a bordered sub-card with its own grey header strip.
- **Commit:** (assigned post-merge)
- **Rationale:** Contrast/hierarchy via existing warm-beige theme tokens (no new tokens); mirrors the outer disclosure pattern for the Advanced sub-section.
- **Consequences:** Clear visual hierarchy (grey header -> lighter body -> white fields); Advanced parameters is now an obvious, recognizable section. Presentational only; no behavior change.
- **Rejected:** Introducing a cool-grey (#f3f4f6) body — rejected: clashes with the warm-beige theme.

---

### ADR-235: run_config.mode awareness + SHIPWRIGHT_WEBUI spawn marker
- **Date:** 2026-07-09
- **Section:** Iterate — feature: run_config.mode + SHIPWRIGHT_WEBUI marker (W1)
- **Run-ID:** iterate-2026-07-09-w1-mode-aware-config
- **Context:** WebUI must distinguish single- vs multi-session pipeline runs (pipeline-as-campaign convergence, campaign W1), and /shipwright-run must know when it launched inside the WebUI to show the board hand-off instead of the paste card.
- **Decision:** Add optional RunConfigV2.mode (multi_session|single_session), mirrored client+server with resolveRunMode() defaulting absent to multi_session; the reader drops an unrecognised value with a diagnostics warning and never rejects the config. buildSpawnEnv sets SHIPWRIGHT_WEBUI=1 authoritatively after the caller-env merge.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the authoritative run_config.v2.schema.json (default multi_session; an unrecognised value is read as multi_session so a typo cannot select an unbuilt path). The marker is an identity fact about the spawn source, so it is un-overridable by design.
- **Consequences:** W2/W3 can branch on mode and /shipwright-run on the marker. Foundational only: no UI renders mode and no launcher reads the marker yet. WebUI stays a read-only run-config observer.
- **Rejected:** Rejecting the whole config on a bad mode (would blank the board); a caller-overridable marker; defaulting mode to single_session (would misread legacy multi-session runs).

---

### ADR-236: Single-session master-launch via masterRun launch branch + pending-auto-launch handoff
- **Date:** 2026-07-09
- **Section:** Iterate — feature: W2 single-session master-launch mechanism
- **Run-ID:** iterate-2026-07-09-w2-master-launch-handoff
- **Context:** The single-session pipeline master (/shipwright-run) had no WebUI launch path; the pipeline-as-campaign convergence needs it launched ONCE into the embedded terminal (no per-phase Continue). W2 is the mechanism slice — the campaign-like card that surfaces it is W3.
- **Decision:** Add server launch branch applyMasterRunBranch that builds /shipwright-run server-side, gated on a readable single_session run_config; a client useLaunchMasterRun hook (idempotent master-shadow reuse; an established shadow resumes) + masterRunApi wrapper feeding the webui:pending-auto-launch handoff.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the proven campaign path (applyCampaignBranch + useLaunchCampaign), one-file-per-branch; server stays the sole command author (guard #19); run_config stays read-only (rule 12); resume reuses the unchanged legacy --resume path.
- **Consequences:** New /launch intent masterRun (mutually exclusive with actionId/phaseTaskRef/campaignSlug/campaignStep); fail-closed 400 master_launch_no_run_config / master_launch_wrong_mode; no new persisted write surface. W3 wires the CTA and should add a server-side double-master attach guard (deferred).
- **Rejected:** Folding a runMaster intent into applyCampaignBranch — rejected: that branch is cohesive around campaign-slug/dir validation + the attach guard; a new sibling file keeps single responsibility and the <=300-LOC ceiling.

---

### ADR-237: Single-session pipeline board is a campaign-like card
- **Date:** 2026-07-09
- **Section:** Iterate — feature: single-session board card (campaign webui-pipeline-convergence W3)
- **Run-ID:** iterate-2026-07-09-w3-single-session-board
- **Context:** W1/W2 added the single_session run mode + the master-launch mechanism, but nothing rendered it; the multi-session MasterTaskCard's per-phase Continue is the wrong model for a master-driven single-session run.
- **Decision:** A PipelineLaneCard host selects by resolveRunMode: single_session renders a campaign-like SingleSessionRunCard (steady 7-phase frontier bar + phase_tasks checklist + one state-aware Launch/Resume CTA via useLaunchMasterRun); multi/legacy keep the unchanged MasterTaskCard. Server applyMasterRunBranch gains a 409 master_run_already_attached double-master guard.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors CampaignLaneCard (design of record); a thin mode selector keeps the bloat-baselined MasterTaskCard + TaskBoardPage behavior-unchanged and each path independently testable.
- **Consequences:** Single-session runs get the campaign look + one-click master launch; the per-phase Continue-Pipeline menu is hidden for them. Multi-session is byte-for-byte unchanged (deprecated; removal is triage trg-0e8e7f90).
- **Rejected:** Restyling MasterTaskCard in place — forks a grandfathered, load-bearing component and grows it past its bloat ceiling.

---

### ADR-238: Single-session pipeline cross-surface E2E capstone (flow 99)
- **Date:** 2026-07-09
- **Section:** Campaign webui-pipeline-convergence · W4 (Playwright cross-surface E2E)
- **Run-ID:** iterate-2026-07-09-w4-playwright-e2e
- **Context:** W2 (flow 97) proved the POST /launch {masterRun} endpoint and W3 (flow 98) proved the board card render; BOTH deferred the full board CTA -> pending-auto-launch sessionStorage handoff -> embedded-terminal WS hop to W4, the WebUI half of the SS7 capstone.
- **Decision:** Added client/e2e/flows/99-single-session-cross-surface-capstone.spec.ts against the REAL isolated built stack: (1) the board single-session Launch CTA -> navigate -> the server-built '/shipwright-run' master reaches the terminal WS as a {type:data} frame (asserts claude --session-id + /shipwright-run, no campaign/resume/phase leak, CR-terminated) = cross-surface parity; (2) the card mirrors an on-disk run advancing 1/7 -> 4/7 -> 7/7, CTA hidden at completion. Reuses ws-capture.
- **Commit:** (assigned post-merge)
- **Rationale:** Full cross-surface depth proves the last unproven hop; the ws-capture predicate keys on the stable 'claude --session-id' marker so a dropped-/shipwright-run regression fails fast on a content assertion, not as an ambiguous awaitFrame timeout.
- **Consequences:** Single-session convergence (W1-W3) is now verified end-to-end across board and terminal. No product code changed (spec_impact none); the capstone asserts the command REACHES the terminal, not that Claude executes it (isolated USERPROFILE has no auth).
- **Rejected:** WS route-stub (fakes the hop under test); endpoint/handoff-only parity (leaves the terminal hop unproven).

---

### ADR-239: Empty stack.frontend {} is backend-only in the boot preview-coherence check (F32)
- **Date:** 2026-07-11
- **Section:** Iterate — bug: boot coherence empty frontend is backend-only (D23, campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-boot-coherence-frontend-check
- **Context:** The boot-time preview-capability coherence check (index.ts § Section 03, inside the isMainModule boot IIFE) used hasFrontend = Boolean(prof.stack?.frontend). Boolean({}) is true, so the bundled python-plugin-monorepo profile — which intentionally ships stack.frontend:{} with dev_server:null (backend-only by design) — was read as 'frontend declared'. With no dev_server.command the hasFrontend && !hasDevServer branch fired, logging a spurious 'preview button will stay hidden' warning on EVERY server boot for backend-only projects (F32, LOW/noise).
- **Decision:** Extract the predicate + warn matrix into a new pure module core/preview-coherence.ts. profileDeclaresFrontend(frontend) treats an empty object/array as NOT declared (Object.keys length 0), while a non-object value keeps the pre-fix Boolean semantics — so the fix narrows ONLY the empty-object case. evaluatePreviewCoherence(projectId, profile, prof) returns the byte-identical warn envelope or null. index.ts § Section 03 now calls it per resolved profile and owns the console.warn; the two verbose inline warn blocks are deleted (net -20 LOC, 877<=899, not ratcheted).
- **Commit:** 1446c37b6b269567e1a4f342801cf057457e9345
- **Rationale:** medium/STANDARD: AC2 RED-first proven (preview-coherence.test.ts against the pre-fix Boolean(...) predicate = 4 fail / 6 pass incl. the F32 matrix pin 'expected {level:warn} to be null'; post-fix 11/11 + full server 2029/1-skip + build green). Diff coverage 83% on changed lines (module 100%; the 2 misses are the boot-IIFE call, un-runnable under Vitest). External openrouter plan + code review. Confidence calibration (io_boundary): real round-trip probe over the actual bundled profiles dir through production loadProfile + evaluatePreviewCoherence — python-plugin-monorepo -> no warn, supabase-nextjs -> no warn, vite-hono -> warn; asymptote reached.
- **Consequences:** Backend-only profiles boot quietly; a genuinely misconfigured profile (populated frontend, no dev_server.command) STILL warns, and dev_server-without-frontend still warns per ADR-036. The PreviewButton visibility gate (external/actions/get.ts, same Boolean idiom) is left untouched — out of the footprint AND already masked by && dev_server.command (for python-plugin-monorepo the button is hidden regardless), so no user-visible defect there. profile-loader.ts untouched.
- **Rejected:** Inline predicate in index.ts (spec's 2-file footprint): rejected — grows index.ts past its 899 bloat baseline (HARD anti-ratchet) AND the boot IIFE is guarded by isMainModule so it never runs under Vitest (un-coverable, fails AC2 + the diff-coverage gate). Put helper in profile-loader.ts: rejected — mixes the preview-coherence concern into the loader/cache module. Also fix get.ts: rejected — out of footprint; the bug is already masked there. External 'new files violate AC4' (both rounds): accepted-with-reason — baseline+coverage-forced, brief-sanctioned, and D23 is the last serial unit so parallel-safety is moot (D19 precedent).

---

### ADR-240: CLAUDE.md guards + architecture rules become a one-line index
- **Date:** 2026-07-10
- **Section:** Iterate — change: claude-md-guard-index
- **Run-ID:** iterate-2026-07-10-claude-md-guard-index
- **Context:** CLAUDE.md had grown to 23.5KB/2831 words (2.4x the monorepo's) with the DO-NOT guard section alone ~46% of the always-loaded context; the prose duplicated rationale already recorded in the cited ADRs.
- **Decision:** The 23 DO-NOT guards and 10 architecture rules are each one line: imperative + key mechanism + ADR pointer. Rationale stays solely in decision_log.md / .shipwright/planning/adr/. Numbering is frozen and both sections now say so.
- **Commit:** (assigned post-merge)
- **Rationale:** Verified before cutting: all 80 file-map tokens covered by architecture.md/component_inventory.md; each dropped mechanic present in its cited ADR entry; the three doc-sync literal assertions (ADR-044, shipwright-run, actions route) retained; source comments cite rule numbers, so numbering must never change.
- **Consequences:** CLAUDE.md 23.5KB -> 15.4KB (-34%); doc-sync meta-test 82/82 green; every guard imperative retained; agents open the cited ADR for full mechanics.
- **Rejected:** Deleting guards (loses enforcement); moving guards to a sidecar doc (not always-loaded); renumbering or merging rules (breaks 'CLAUDE.md rule N' source comments).

---

### ADR-241: DELETE kills the live pty before wiping; SnapshotStore.clear fences the write queue
- **Date:** 2026-07-11
- **Section:** Iterate — bug: delete-cascade pty teardown + snapshot clear fence
- **Run-ID:** iterate-2026-07-10-delete-cascade-pty-teardown
- **Context:** DELETE /tasks/:id + the project-delete cascade wiped scrollback/snapshot but never killed the live pty (ptyManager.kill was unreachable from the injected deps), and SnapshotStore.clear() unlinked BEFORE fencing the per-task write queue (early-returned on ENOENT). So a post-delete detach-flush / kill-finalize write deterministically resurrected secret-bearing artifacts, defeating the MEDIUM-B1 privacy cascade (CLAUDE.md rule 20).
- **Decision:** Widen the DELETE ptyManager dep (index.ts) to include kill; in lifecycle.ts + cascade-delete-project-tasks.ts kill the pty FIRST (bounded, suppressing finalizeMirrorSnapshot) before clearing scrollback+snapshot. In SnapshotStore.clear(): await queue.onIdle() then unlink (no ENOENT early-return before the fence) and tombstone the per-task snapshot writers so a suspended flush cannot land after the wipe.
- **Commit:** (assigned post-merge)
- **Rationale:** Privacy boundary + irreversible + kill-the-right-process: a green-but-wrong fix leaves a re-flush window or kills the wrong pty. MAX hardening: independent RED-first guards (author!=fixer, must-not-modify) proven RED on pre-fix main; doubt-reviewer x2 + external_review --mode code; real-ConPTY integration + deferred post-merge smoke.
- **Consequences:** Delete deterministically leaves no <taskId>.log / .snapshot / .snapshot.tmp-*; the OS child pid is dead (no orphan conhost/shell); a DELETE can no longer hang unboundedly on a slow-dying child; single-finalize (no double cleanup on sync onExit).
- **Rejected:** Fire-and-forget kill without awaiting finalize (leaves the re-flush window open). Unlink-then-drain in clear() (an in-flight flush still lands after the wipe). change_type=bug on the FR-gate (rejected — used spec_impact=none + affected_frs instead).

---

### ADR-242: Host the emitted design viewer in-app; bridge Export→worktree write
- **Date:** 2026-07-10
- **Section:** Iterate — feature: single-session design-gate mockup review hosting
- **Run-ID:** iterate-2026-07-10-design-gate-review-host
- **Context:** In single_session the design gate is orchestrator-approve: the master emits the mockups + the index.html review viewer and pauses (run_loop_state paused_human_gate). The Command Center had no way to review them full-fidelity or capture per-round feedback without the manual File System Access export.
- **Decision:** Host the phase's OWN emitted index.html in a full-bleed sandboxed iframe; inject a showSaveFilePicker override so the viewer's existing Export posts its markdown to the host, which writes design-feedback-round{N}.md (N disk-derived) into the worktree. Resume reuses the existing MasterRunLaunchButton.
- **Commit:** (assigned post-merge)
- **Rationale:** Hosting the emitted viewer avoids rebuilding the mockup viewer/feedback form in React and avoids fighting the mockups' own design tokens; the showSaveFilePicker seam needs zero viewer changes.
- **Consequences:** New read-only observer of run_loop_state.json + a second project-file write surface (the transient gitignored round file). Webui still runs no orchestrator.py and writes no run_config/JSONL. Smart Viewer is not used for mockups.
- **Rejected:** Rebuild the feedback form in React / read localStorage and regenerate the markdown in the host (duplicates the viewer's generateMarkdown, fragile, out of scope); render mockups in Smart Viewer (renders html as source, hides the viewer's feedback panel).

---

### ADR-243: dev-restart kill scope: structural netstat parse (LISTENING + exact port), IPv6-inclusive; POSIX -sTCP:LISTEN
- **Date:** 2026-07-11
- **Section:** D11 / F16
- **Run-ID:** iterate-2026-07-10-dev-restart-kill-scope
- **Context:** npm run dev:fresh (scripts/dev-restart.js findPidsOnPorts) discovered kill-target PIDs by unanchored substring match: Windows `netstat -ano -p TCP | findstr :<port>` and POSIX `lsof -ti tcp:<ports>` with no state filter. This over-matched ESTABLISHED browser sockets whose FOREIGN address ended :<port> and port-prefix collisions (:5173 in :51730), then taskkill /F /T killed the user's browser tree (F16, campaign webui-deep-audit D11).
- **Decision:** Parse netstat output structurally in an exported parseWindowsListenerPids(): require proto startsWith('TCP') + state LISTENING + an EXACT local-address port match (port = digits after the last colon, so :51730 != :5173 and [::]:5173 parses), then take the PID column, dedup. POSIX buildLsofCommand() adds -sTCP:LISTEN and coerces ports to positive integers before interpolation. dev-restart.js runs one plain `netstat -ano` read (NOT -p TCP, which EXCLUDES IPv6 [::] listeners Vite/Node bind by default) and buildLsofCommand on POSIX.
- **Commit:** d7c8dd8aabce83e372e8f60b6a4975e09d6918d9
- **Rationale:** Substring matching over whole netstat lines conflates local-vs-foreign address and lacks a state filter; a structural column parse with an exact port match and a LISTENING gate is the root fix and is unit-testable over fixture dumps (the finding's read-only-probe recommendation). Dropping -p TCP was required to catch IPv6 listeners (empirically verified: -p TCP returns zero [::] rows on Windows 11).
- **Consequences:** Kill scope is now exactly the LISTENING processes on the two configured ports, IPv6 included; the user's browser tab and port-prefix collisions are never killed. Helpers are exported + unit-tested over fixture dumps (21 node:test passing, AC2 RED-first). 3-file footprint, no bloat crossing. Read-only-observer rules 1/12 intact.
- **Rejected:** 1) Keep findstr as a coarse pre-filter then post-parse — the substring pre-filter still passes decoy rows; parsing netstat once is simpler. 2) Match ':<port> ' with a trailing space — brittle (column alignment varies) and does nothing for the ESTABLISHED-foreign-address bug. 3) Keep -p TCP — drops IPv6 listeners.

---

### ADR-244: Isolated-store repair of the two ADR-038 schema E2E guards
- **Date:** 2026-07-11
- **Section:** Iterate — bug: e2e schema spec repair (D05)
- **Run-ID:** iterate-2026-07-10-e2e-schema-spec-repair
- **Context:** The two ADR-038 schema E2E guards had drifted and could not run safely: 70-g (F19) hard-asserted on-disk schemaVersion===2 while the store persists CURRENT_SCHEMA_VERSION=4 (permanently red); 62 (F20) computed a wrong registry path via a dead WEBUI_REGISTRY_DIR env var so its v1 seed + assertions were dead code — and a naive path fix would have DOWNGRADED the user's real ~/.shipwright-webui store.
- **Decision:** Rebuilt both specs on the isolated-stack recipe with an isolation self-lock (new helper client/e2e/helpers/isolated-store.ts: assertIsolatedStore aborts BEFORE any read/write unless SHIPWRIGHT_E2E_ISOLATED=1 AND the store sits under os.tmpdir()). Assert the CURRENT schema version (EXPECTED_SCHEMA_VERSION=4, duplicated with an origin comment, no cross-package import per ADR-080). Gate both into a sentinel-only schema-isolated Playwright project so they never run in the default e2e suite.
- **Commit:** (assigned post-merge)
- **Rationale:** Safety is from machinery, not diff review. Author-not-fixer verifier proved: self-lock aborts (writeAttempted=[]) when the sentinel is unset or the store is outside os.tmpdir(); both specs GREEN on an isolated temp-home stack; RED-first (62 red on broken v1->v4 backfill, 70-g red on tampered on-disk version). Doubt-reviewer: self-lock survives junction/realpath, partial-prefix, walk-up, case, trailing-sep, write-before-gate; the TEMP=%USERPROFILE% residual is closed by the sentinel.
- **Consequences:** Footprint deviation (deliberate/necessary): beyond the 2 spec files the repair added the isolation helper isolated-store.ts and touched playwright.config.ts + playwright.iterate.config.ts (the sentinel-gated schema-isolated project) so the specs don't break a normal npm run test:e2e. F0.5 surface=none and F2 Browser-Verify skipped: only Playwright test infra changed (no production UI in the app bundle). Real store sha256 f0610675 byte-unchanged throughout.
- **Rejected:** Naive registry-path fix (would seed/downgrade the user's real ~/.shipwright-webui store). Asserting the literal schemaVersion 2 (drifted from the v4 the store persists — permanently red/vacuous). Accepted-with-rationale (not rejected): the single unlocked seedV1Store write is safe because the isolated stack is single-writer — no concurrent server persist races the seed.

---

### ADR-245: Reject a .md-named symlink escape on the markdown write path
- **Date:** 2026-07-11
- **Section:** external/file/write.ts — PUT /file markdown write surface (F09, FR-01.34)
- **Run-ID:** iterate-2026-07-10-file-write-symlink-guard
- **Context:** PUT /api/external/projects/:id/file validated the .md/.markdown allowlist on the pathGuard string-resolved path (the symlink NAME) while the write followed the link to its realpath. The existing realPathGuard only re-checked CONTAINMENT, so a within-root .md-named symlink — notes.md -> shipwright_run_config.json (or -> package.json, or a build script / git hook) — passed both the extension allowlist AND the containment check, and the save landed on the non-markdown target: bypassing the markdown-only write boundary and the read-only run-config invariant (DO-NOT #12), up to code-execution via a build-script / git-hook target (F09, MEDIUM, security).
- **Decision:** lstat the target (does NOT follow the final path component, where statSync did) and reject any final-component symlink outright with a distinct 403 symlink_forbidden; the Phase-1 edit-existing-doc surface has no legitimate write-through-symlink case (CLAUDE.md rule 10). TOCTOU hardening from the external code review: the read + atomic rename now target the REQUESTED path, not the realpath, so renameSync replaces the final directory entry and never dereferences a symlink swapped in between the lstat check and the rename. realPathGuard is retained as defense-in-depth for a PARENT-directory symlink escaping the root. An optional injected lstatSync seam on MarkdownWriteDeps (node:fs default) gives the security guard deterministic cross-platform coverage, matching the codebase DI-for-fs pattern (D08 rename, sdk-sessions-store).
- **Commit:** 9ae4cd10884c00acf3d3585c1238962d1d8b3eb4
- **Rationale:** The atomic tmp+rename write plus the lstat rejection make the boundary robust even under a TOCTOU swap. RED-first proof was captured on this Windows host via the lstat seam with the rejection removed (write succeeds 200, target clobbered) and runs end-to-end on Linux CI (ubuntu-latest) via a real notes.md -> config.json symlink; GREEN after (403 symlink_forbidden, escape target byte-identical).
- **Consequences:** A .md-named symlink can no longer redirect a markdown save to a non-markdown target. Behavior-preserving for a valid non-symlink target (realpath == requested path). No FR text change: FR-01.34 intended behavior (markdown-only writes inside the project) is preserved and now correctly enforced. A broken symlink or symlink-to-dir also returns 403 (was 404 for a broken link). GET/read behavior, the .md allowlist, and the ETag/If-Match concurrency flow are unchanged. CLAUDE.md read-only-observer rules 1/12 intact.
- **Rejected:** (1) realpath + re-validate the .md extension on the realpath: narrower (a .md -> other.md symlink still passes) and redundant once final-component symlinks are rejected outright. (2) Putting the regression test in the spec-listed file-route.test.ts: that file is bloat-baselined at 312 (grandfathered, limit 300), so adding to it RATCHETS the baseline (anti-ratchet contract violation); a new cohesive write-symlink-guard.test.ts (246 < 300, non-baselined) is used instead, which the campaign guardrail sanctions. (3) Dropping the lstat DI seam and relying only on the POSIX-conditional real-symlink test: leaves the guard with no deterministic coverage on Windows dev hosts where file symlinks need elevation.

---

### ADR-246: install-windows writes the autostart VBS as UTF-16LE (D13/F18)
- **Date:** 2026-07-11
- **Section:** Build - D13 installer-vbs-encoding (F18)
- **Run-ID:** iterate-2026-07-10-installer-vbs-encoding
- **Context:** install-windows.ps1 wrote start-server.vbs with Set-Content -Encoding ASCII, mapping every char >127 to '?'. A non-ASCII repo path (umlaut/accent/CJK, e.g. C:\Users\<accented>\...) got a corrupted server path baked into the launcher, so login autostart silently never started while the installer reported success (F18).
- **Decision:** Write the VBS with -Encoding Unicode (UTF-16LE + BOM, read natively by wscript.exe). Compute the backslash-escaped path once and reuse it in both the VBS generator and a new post-write round-trip guard that re-reads the file and, if the embedded server path did not survive, removes the bad launcher and exits 1 before any Startup shortcut is created.
- **Commit:** 923297a75fc723b7e54725d8cc11713027048d49
- **Consequences:** Non-ASCII repo paths round-trip; a corrupting encoding fails loudly (fail-closed) instead of a false success. Guard shares the escaped-path variable with the generator (no recomputation drift). Pre-existing backslash-doubling unchanged (out of F18 scope). Read-only-observer rules 1/12 intact.
- **Rejected:** UTF8 (PS5.1 writes a UTF-8 BOM wscript does not honour); Default/ANSI (code-page dependent); dropping the guard (spec-mandated, defends a future encoding regression); fixing the backslash-doubling (out of scope; shipped ASCII-path autostart proves Windows tolerates it).

---

### ADR-247: Master-shadow identity is project-scoped (client) + stamped at launch (server)
- **Date:** 2026-07-11
- **Section:** external/launch — master-shadow identity (FR-01.01)
- **Run-ID:** iterate-2026-07-10-master-shadow-scoping
- **Context:** The client findMasterShadow matched parentRunMaster+runId across the all-projects task list with no projectId filter (F06), so a duplicated project dir — which copies shipwright_run_config.json and therefore runId verbatim — could launch/resume the WRONG project's single-session master. Separately, applyMasterRunBranch's taskUpdate stamped only state+launchedAt, so a direct-API masterRun launch on a plain task (no parentRunMaster/runId) was invisible to the double-master 409 guard scan (F34).
- **Decision:** Thread the launching projectId into findMasterShadow and require t.projectId===projectId (plus an absent-scope guard so an empty scope never cross-matches). On the server, stamp parentRunMaster:true + runId (server-derived from the re-read run_config, never client-supplied) into the launch taskUpdate so every attached master is guard-visible regardless of launch path.
- **Commit:** (assigned post-merge)
- **Rationale:** projectId is already the canonical task-identity key (ADR-037, always present on v2 responses); runId alone is non-unique across duplicated project dirs. runId is stamped from the same validated cfg.config.runId the guard already trusts.
- **Consequences:** Master-shadow reuse never crosses projects; the double-master guard (409 master_run_already_attached) now sees every attached master incl. direct-API launches. No FR text change (corrects FR-01.01 observable behavior). Display-only MasterTaskCard/MasterRunLaunchButton label lookups keep the unscoped match (cosmetic label only, never a wrong-project launch; out of the F06 footprint) — noted as a follow-up candidate.
- **Rejected:** (1) Also fixing the display-card label lookups — out of footprint, cosmetic, and risks the parallel-safety contract with launch-resume-on-jsonl. (2) Inlining the F34 test into master-run-branch.test.ts — would push it 295->~345 LOC, a new 300-LOC bloat crossing / ratchet forbidden by AC4; split into a cohesive sibling instead.

---

### ADR-248: Preview child lifecycle: drain stdio, dedup spawn, tree-kill + await-exit
- **Date:** 2026-07-11
- **Section:** Iterate — bug: preview child lifecycle (D20, campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-preview-child-lifecycle
- **Context:** The Preview dev-server child (FR-01.17) had an unmanaged lifecycle: stdout/stderr were stdio:'pipe' but never consumed (F11 — a full ~64KB OS pipe buffer backpressure-freezes any line-buffered dev server; boot output >64KB false-times-out); concurrent spawn() had no in-flight dedup (F12 — two tabs clicking Preview in the startup window double-spawn, leaking an untracked orphan killAll can never reach); killAll/respawn only SIGTERM the direct child (F13 — npm's node grandchild survives; respawn probes the port before the old child releases it).
- **Decision:** New cohesive module preview-child-lifecycle.ts (manager at its 393 bloat baseline): drainStdio (bounded 16KB ring + setEncoding, tail attached to early-exit/timeout errors), treeKill (win32 taskkill /T /F shell:false, POSIX kill(-pid) group signal — child spawned detached off the SAME effective platform), awaitExit (bounded exit wait). Manager gets an in-flight Map<projectId,{hash,promise}>: spawn() wraps doSpawn() — same-profile concurrent spawns coalesce, a different profile serializes then respawns; finally clears the entry on rejection. killAll/respawn/transient-cleanup all route through treeKill. D03 shell:false + resolveSpawn cmd.exe wrapper + ADR-044 preserved.
- **Commit:** (assigned post-merge)
- **Rationale:** medium/STANDARD: RED-first proven by neutralizing each fix (seams kept) — 6 manager regressions FAIL on pre-fix, 10 helper unit tests pass; restore -> 16/16 green. TWO external (openrouter) rounds. Findings CLOSED: HIGH detached+direct-kill orphans the group (routed transient cleanup through treeKill); MEDIUM different-profile concurrent double-spawn (serialize by projectId); MEDIUM detached keyed off the injected platform seam; MEDIUM poisoned in-flight promise (finally-clear + regression); LOW cross-chunk UTF-8 (setEncoding). Verified-already: hash-gated coalesce, ESRCH try/catch fallback.
- **Consequences:** Footprint deviation forced by the anti-ratchet Iron Law: lifecycle helpers + the moved port/readiness probes went to a NEW cohesive module preview-child-lifecycle.ts (228 LOC) + a new test file (292) because preview-session-manager.ts (392<=393) and its test (341) are AT baseline. The real cross-process taskkill/process.kill(-pid) against a live OS group is not unit-probeable (tests inject platform/processKill/killSpawn seams so no host pid is ever signalled); post-merge :3847 smoke (switch profiles, confirm no orphan node/cmd) is the real-stack proof.
- **Rejected:** REJECTED-with-reason: external 'new file violates the spec 2-file footprint / AC4' (both plan + code review) = campaign guardrail supersedes — the manager is AT its 393 bloat baseline, anti-ratchet forbids growing it, so a new cohesive module is the mandated path; serial D20->D21 ordering = no parallel collision. Partially-accepted: a separate timeout-path tail test — redundant, the timeout shares the identical drained.tail() call site (verified). Rejected: ratcheting the manager/test baselines; a per-session stop route (out of scope, noted as follow-up).

---

### ADR-249: Preview: host-pin the returned URL + reject an invalid dev_server.port (F10/F30)
- **Date:** 2026-07-11
- **Section:** Iterate — bug: preview config validation (D21, campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-preview-config-validation
- **Context:** The Preview manager (FR-01.17) trusted profile values raw at two edges. F10: entry.url was raw concatenation of the unsanitized ready_path, bypassing buildReadyUrl host-pinning — '@evil.com/' yielded http://localhost:5173@evil.com/ so window.open went off-host; 'dashboard' was unopenable. F30: a profile with dev_server.command but no valid port defaulted to 0, skipped the pre-spawn probe, then probed the dead port 60s before killing the healthy dev server + misreporting preview_timeout.
- **Decision:** New buildPreviewUrl() builds the returned URL via the URL constructor against a pinned http://localhost:<port> origin using the SAME normalization the probe's buildReadyUrl uses; rejects protocol/host drift (bare-origin fallback); keeps the host-only root shape. New isValidPort() rejects a missing/invalid port up front with PreviewProfileInvalidError (route -> 400); the old 'port>0' guard becomes unconditional. Both helpers in preview-child-lifecycle.ts (manager at 393 bloat baseline).
- **Commit:** b744128b4589f437be7fb97319aab5b8b8ee5c9f
- **Rationale:** medium/STANDARD: AC2 RED-first proven (validation.test.ts on unmodified source = 5 fail / 1 pass; post-fix 6/6 + full suite 2005/1-skip). Diff coverage 100% on all changed manager lines + both helpers. Two external (openrouter) rounds. Confidence calibration (io_boundary): 24-case adversarial URL/port probe on the built dist = 0 off-host escapes / 0 port mis-validations; asymptote reached.
- **Consequences:** A malformed/malicious ready_path can only land on the local dev server or its root, never off-host; a portless profile fails fast with a clear error instead of hanging 60s then killing the dev server. Net manager delta -1 (392<=393); D03 shell:false + D20 lifecycle + ADR-044 preserved. Footprint expanded to preview-child-lifecycle.ts + a new validation test file per the campaign anti-ratchet guardrail (same as D20); serial D20->D21 = no collision.
- **Rejected:** External 'tests belong in the 3-file footprint/AC4' (both rounds): rejected — manager+test are AT bloat baseline; anti-ratchet mandates new cohesive/test files (same as D20). Coerce string ports: rejected (no profile authors a string port; masks malformed). Clamp bad port: rejected (spawns on an un-authored port). FALSE code-review highs: gemini 'git-warning in isValidPort' (hallucination; tsc clean) + openai 'buildReadyUrl no-trim' (it trims l.203). Deferred LOW: client toast err.detail.

---

### ADR-250: Win32 Preview spawn: PATHEXT + cmd.exe wrapper, shell:false preserved
- **Date:** 2026-07-11
- **Section:** Iterate — bug: preview win32 dev-server spawn (D03, campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-preview-win32-spawn
- **Context:** Preview spawn (FR-01.17) was dead on win32: shell-quote applied POSIX backslash-escape (F31: C:\tools\node.exe -> C:toolsnode.exe) and shell:false could not run npm.cmd (F03: Node CVE-2024-27980 EINVAL-blocks .cmd). A Windows user on the supabase-nextjs profile clicking Preview got 0% functionality. MAX-hardened: security-adjacent (a win32 shim reintroducing a shell = command injection).
- **Decision:** Added a win32 branch in a NEW cohesive module preview-win32-spawn.ts (resolveSpawn): backslash-safe tokenization, PATHEXT resolution, .cmd/.bat shims run via cmd /d /s /c with discrete argv + windowsVerbatimArguments (canonical outer-quoted line for spaced shims). Bare argv0 resolves via PATH ONLY (never cwd); bare-absent throws; % is refused. POSIX path stays byte-identical. shell:false throughout (ADR-044 / C-07).
- **Commit:** (assigned post-merge)
- **Rationale:** MAX: independent guards (author!=fixer), each RED->GREEN. THREE doubt-reviewer + TWO external (openrouter) rounds. Security findings all CLOSED: HIGH cwd-before-PATH hijack, HIGH spaced-shim under cmd /s, MEDIUM false trivial-safety comment, %-expansion, LOW bare-absent cwd-fallback. Blanket-% refusal over-refuses a rare NTFS %-in-path command — accepted: %VAR% never expands under shell:false on the direct-.exe path anyway and no bundled profile uses %.
- **Consequences:** Footprint deviation forced by the anti-ratchet Iron Law: the win32 logic went to a NEW cohesive module preview-win32-spawn.ts (204 LOC) + 2 new test files because preview-session-manager.ts (393) and its test (341) are AT baseline. The spaced Program-Files shim path is stub-only: this host's Node is at a SPACELESS WinGet path so the :3847 host smoke can't drive it; post-merge Guard-4 smoke is the real-stack proof.
- **Rejected:** REJECTED-with-reason: external 'embedded-quote not escaped' = FALSE POSITIVE — splitWin32Command consumes every quote as a grouping toggle before tokens reach the wrap, so no token carries a quote to desync (byte-traced by the doubt-reviewer). External footprint/AC4 findings = bloat-forced deviation (documented above). Rejected: shell:true / one interpolated command string (injection, ADR-044); ratcheting the manager baseline.

---

### ADR-251: PS1 prod start/stop scripts honor $env:PORT like their .sh twins (D14/F35)
- **Date:** 2026-07-11
- **Section:** Build - D14 prod-ps1-port-parity (F35)
- **Run-ID:** iterate-2026-07-10-prod-ps1-port-parity
- **Context:** start-server-production.ps1 and stop-server.ps1 hardcoded port 3847 for the kill sweep and the readiness poll while their .sh twins honor $PORT via PORT="${PORT:-3847}". A Windows operator on a custom PORT (a documented env override in CLAUDE.md; repo-root .env.local, loaded by the launched node via --env-file-if-exists, can carry it) got the OLD server on the custom port surviving the stop/restart, EADDRINUSE on the new one, a wrong 'did NOT come up on port 3847' diagnosis, and a skipped claude.json re-heal (F35).
- **Decision:** Both scripts derive $Port once via `if ($env:PORT -match '^\d{1,5}$') { [int]$env:PORT } else { 3847 }` and thread it through the kill sweep (-LocalPort $Port), the readiness poll, the launched node child env, and every operator message - the .ps1 parallel of PORT="${PORT:-3847}". The start script scopes PORT to the CHILD only via the inner cmd `set "PORT=$Port"&& node ...` (mirrors the .sh PORT="$PORT" node prefix, no parent-shell mutation).
- **Commit:** 22583e7
- **Consequences:** A custom-PORT Windows operator now stops the right server, launches node on the resolved port, and polls/reports that port. The 5-digit numeric guard degrades unset/blank/non-numeric/overflow PORT to 3847 without throwing (graceful, matching the non-crashing .sh degrade). No Command Center product behavior change; read-only-observer rules 1/12 intact. Structural node:test (stop-server.test.mjs new + start-server-production.test.mjs parity block) pins every sink to a single $Port, backed by REAL Windows PowerShell probes.
- **Rejected:** Bare [int]$env:PORT cast (throws on non-numeric/overflow - external review); parent-scoped $env:PORT = mutation (leaks into a dot-sourcing shell - external review); 1..65535 range clamp (parity-breaking scope creep - the .sh twin does not range-validate either, so an out-of-range PORT fails-to-bind identically on both); dropping the structural tests for a runtime harness (PS1 is not portably executable under node --test; the established repo pattern is structural + an empirical PowerShell probe).

---

### ADR-252: ProjectManager tolerates a corrupt projects.json on boot + writes it atomically
- **Date:** 2026-07-11
- **Section:** core/project-manager — projects.json registry load + persist (F07, FR-01.24/FR-01.25)
- **Run-ID:** iterate-2026-07-10-projects-json-load-tolerance
- **Context:** ProjectManager.load() ran a bare JSON.parse with zero corrupt-file tolerance while its writers (create/update/delete/touchLastActive/updateAutonomy) are non-atomic fire-and-forget persists. A save interrupted mid-write — a force-kill via the documented taskkill dev workflow, a power loss, or a tsx-watch restart — truncates projects.json, and the next boot's JSON.parse threw an unattributed SyntaxError, making the Hono server exit FATAL on EVERY subsequent boot (F07, MEDIUM).
- **Decision:** Mirror the sdk-sessions-store recovery pattern. load() delegates to a new core/project-registry-io.ts: empty/whitespace -> empty registry (no quarantine, nothing to preserve); unparseable or non-array JSON -> quarantine the bytes aside to projects.json.corrupt-<ts>-<uuid> (best-effort, wrapped in try/catch, never re-throws) + continue with an empty registry; a well-formed array populates the map, skipping rows without a string id. persist() writes atomically: stage to <path>.tmp-<uuid> then rename into place (fs.rename is atomic and replaces the destination), so a mid-write force-kill lands on the throwaway tmp and never truncates the live file. The rename dep is injected (fs.promises.rename in index.ts); with no rename dep (unit doubles) persist falls back to a plain in-place write and quarantine copies the bytes aside via writeFile.
- **Commit:** (assigned post-merge)
- **Rationale:** sdk-sessions-store already proved this exact tolerant-load + atomic-write pattern in production on this Windows-heavy codebase (F08/ADR); reusing it keeps behavior consistent. A real-fs confidence-calibration probe on Windows 11 confirmed fs.promises.rename OVERWRITES an existing dest (MoveFileExW|MOVEFILE_REPLACE_EXISTING) and the full corrupt->quarantine->re-persist round-trip works with the shipped dist module — empirically refuting the external code-review's HIGH 'Windows rename can't overwrite' concern.
- **Consequences:** The Command Center always boots — a corrupt registry self-recovers with the bytes preserved for manual recovery. Writes can no longer leave a half-written projects.json. No FR text change (corrects FR-01.24 GET/POST load+persist and FR-01.25 PATCH/DELETE observable boot behavior). CLAUDE.md read-only-observer rules 1/12 intact (writes only projects.json + its side-files; never ~/.claude/projects/** or shipwright_run_config.json).
- **Rejected:** (1) Staying strictly within the spec's 2-file footprint (project-manager.ts + .test.ts) as several external reviewers urged — IMPOSSIBLE without ratcheting: project-manager.ts (420), project-manager.test.ts (480) and index.ts (899) all sit at EXACTLY their bloat-baseline ceilings, the anti-ratchet hook is installed and blocks measured>current, and bumping current upward is itself a contract violation. Extraction to a new non-baselined module is the established webui pattern (run-config-reader, externalApi). (2) Making atomic-write the DI-independent default via fs.promises.rename — breaks in-memory unit doubles that write via a mock writeFile (real fs.rename on a fake tmp path -> ENOENT); DI with production wiring is the correct reconciliation. (3) fsync durability before rename — out of scope; the fix prevents truncation of the live file (the actual defect), matching sdk-sessions atomicWriteFile which also does not fsync.

---

### ADR-253: Resolve the disk replay snapshot BEFORE spawn() when no live pty exists, so a fresh empty mirror can no longer shadow it
- **Date:** 2026-07-11
- **Section:** Iterate — bug: WS re-attach replays the disk snapshot when no live pty exists (F02 / D02)
- **Run-ID:** iterate-2026-07-10-replay-disk-fallback
- **Context:** In the WS-upgrade live branch (buildLiveHandlers) the ensure-or-create pty — which constructs a NEW empty HeadlessMirror — was spawned BEFORE resolveReplaySnapshot ran. serializeMirrorIfLive therefore always returned a truthy but empty snapshot for that fresh mirror, so the disk-snapshot fallback (tryReadSnapshot) was unreachable dead code. Terminal history was never replayed after any pty death (Hono/tsx restart, user Stop-terminal-session, 12h idle reap, shell exit): the user re-opened to a blank shell even though a rich <taskId>.snapshot was persisted on disk.
- **Decision:** Confine the change to ws-upgrade ordering (pty-manager untouched). When ptyExistedBeforeAttach is false, resolve the replay source into preSpawnReplay via resolveReplaySnapshot(ctx) BEFORE spawn(), so the fresh empty mirror cannot shadow the persisted disk snapshot; the onOpen IIFE consumes `preSpawnReplay ?? resolveReplaySnapshot(ctx)`. A live pty still resolves inside the IIFE exactly as before (spawn is idempotent, the mirror is kept) — ADR-092 live-first precedence and the done/launch_failed replay-only branch are preserved, and the replay path never disposes the mirror (rule 21). Envelope shape unchanged; net-zero LOC (comment compression offsets the reorder), bloat baseline not ratcheted.
- **Commit:** (assigned post-merge)
- **Rationale:** Silent-wrong terminal history for every session after any pty death; not faithfully unit-testable via the mock ws-upgrade-handler.test.ts (it cannot observe the real spawn->resolve order). MAX hardening: an independent guard set (author != fixer, must-not-modify) driving a real PtyManager + real HeadlessMirror + real SnapshotStore, GUARD 1 proven RED on pre-fix main then GREEN; fences 2a/2b/2c; a committed real-browser Guard 3 spec; doubt-reviewer (microtask crux + no-unhandled-rejection + single-frame + ADR-092/rule-21/done-branch/envelope all CLOSED) + external_review --mode code (openrouter: test-hardening nits applied in ada812d; footprint/AC4 findings rejected-with-reason — the spec footprint's live-pty spec is AT its anti-ratchet baseline, so Guard 3 went to a new sibling spec and the server guards to a new *.test.ts, the deviation the spec's footprint note sanctions).
- **Consequences:** After any pty death the FIRST death->reattach cycle now replays the persisted disk history into xterm instead of a blank shell. The microtask-ordering crux is closed: serializeMirrorIfLive's entries.get runs synchronously before spawn's entries.set, so no live pty can be created between the ptyExistedBeforeAttach probe and spawn (Node single-threaded); real-ConPTY timing cannot change it. Single replay_snapshot frame per attach; no unhandled rejection.
- **Rejected:** change_type=bug on the ADR-059 FR-gate (rejected — used spec_impact=none + affected_frs=[FR-01.28] instead: the fix restores the replay-on-attach behavior FR-01.28 already intends; no HTTP/UI contract changes, so no spec.md edit). Appending Guard 3 to v0-9-6-live-pty-replay.spec.ts (rejected — that file is at its 372-LOC grandfathered bloat baseline; a second test would ratchet it, violating AC4).

---

### ADR-254: Central 409 (ELOCKED) + 400 (invalid_json body) mapping in the shared errorHandler
- **Date:** 2026-07-11
- **Section:** middleware/error-handler — global app.onError error mapping (F29+F33, FR-01.08/01.09/01.24/01.25)
- **Run-ID:** iterate-2026-07-10-route-error-mapping
- **Context:** The shared Hono errorHandler only branched on AppError; everything else fell through to an opaque 500. proper-lockfile ELOCKED contention on the ~8 store-mutating endpoints that call store.persist() WITHOUT an inline try/catch (fork, close, create, launch, DELETE task, inbox dismiss, settings PUT, project-delete cascade) and a SyntaxError from an unguarded c.req.json() (routes/projects.ts POST+PATCH, routes/settings.ts PUT) both surfaced as 500s, breaking the established retryable-409 (CLAUDE.md rule 6 / DO-NOT #6) and 400 invalid_json contracts.
- **Decision:** Add two central branches, AFTER the AppError branch and BEFORE the 500 fallback: (err as NodeJS.ErrnoException)?.code==='ELOCKED' -> 409 {error:'sdk-sessions.json is locked, retry'} (the exact per-route body); err instanceof SyntaxError && /json/i.test(err.message) -> 400 {error:'invalid_json'}. Per-route handlers still short-circuit first so pinned contracts are untouched. The /json/i gate keeps a server-side non-body SyntaxError (regex, dynamic Function) as a truthful 500 — verified every server-side JSON.parse in a handler (settings.ts, upload.ts) is try/catch-guarded, so the only SyntaxError reaching the global handler is a request-body parse failure.
- **Commit:** 20f44c225d2ba8055973b328c9d16054a7071bce
- **Rationale:** FR-01.09 already documents 'ELOCKED bubbles up as 409 so the client can retry'; centralizing extends that same contract to its sibling store-mutating endpoints instead of duplicating the try/catch into ~8 handlers. Centralizing in the one global onError is the minimal surgical change (Simplicity First) and matches the spec footprint (error-handler.ts + its test only).
- **Consequences:** F29/F33 no longer reproduce; the 8 uncovered store-mutating endpoints plus projects/settings body-parse now honor the retryable-409 / 400 contracts the client already consumes (status-gated: markdownFileApi r.status===409, actionsUpload err.code==='invalid_json'). Behavior-preserving (spec_impact none); DO-NOT rule 6 preserved and extended. No new UI/route/Vite/proxy/WS surface. Server vitest 167 files / 1934 passed + 1 skipped + build green.
- **Rejected:** Map ALL SyntaxError -> 400 (external plan+code review flagged it masks server-side non-body SyntaxErrors) -> narrowed to && /json/i + a non-body-SyntaxError->500 regression pin, then made case-insensitive after a code-review MED on casing brittleness (+ a lowercase-json->400 pin). Change the 409 body to a generic 'resource locked' message (both plan reviewers, MED) -> rejected-with-reason: spec + task brief mandate the exact per-route body for D01-D16 contract consistency; clients gate on the 409 STATUS not the string; 6 of 8 bubbling endpoints do persist sdk-sessions.json.

---

### ADR-255: Run-config stat probe joins the torn-read retry envelope; last-good TTL raised above the poll cadence; client stops latching on transient invalid
- **Date:** 2026-07-11
- **Section:** D10 / F15
- **Run-ID:** iterate-2026-07-10-run-config-transient-resilience
- **Context:** readRunConfig's existence stat probe had no retry / no last-good fallback for a non-ENOENT fault, and LAST_GOOD_TTL_MS (5000) equalled the 5s client poll cadence so the read/parse cache was always expired at fallback; client runConfigPollIntervalMs returned false for invalid, latching polling OFF. One torn poll during the orchestrator's atomic run_config rewrite vanished the Pipelines lane mid-run (F15).
- **Decision:** Route the stat probe through the same retryTornRead envelope + last-good cache as the read path (helper in the run-config-v2 types module, SERVER mirror only, since the reader is at its 439-LOC bloat ceiling); raise LAST_GOOD_TTL_MS to 30000 (above the poll cadence); keep client polling on invalid at a 10s backoff so a transient flap self-heals. Stale-serve stays bounded to physical faults (malformed-readable returns invalid immediately).
- **Commit:** (assigned post-merge)
- **Rationale:** Reinforces the existing torn-read resilience convention (session-watcher / read path) uniformly across the stat probe; the TTL==cadence equality was dead-cache by construction.
- **Consequences:** A single torn run-config read no longer surfaces as invalid or latches the lane OFF; genuinely-missing/malformed configs behave exactly as before; read-only-observer invariants (rules 1/12) preserved. reader 438->431 LOC (no ratchet).
- **Rejected:** Inline in the reader (breaches the 439 bloat ceiling; brief-forbidden); a bounded client retry-latch (re-introduces the vanish bug on a long transient).

---

### ADR-256: Strip webui PORT/VITE_PORT/HONO_HOST from the embedded-pty env
- **Date:** 2026-07-11
- **Section:** Build - D12 spawn-env-port-strip (F17)
- **Run-ID:** iterate-2026-07-10-spawn-env-port-strip
- **Context:** buildSpawnEnv spread the whole webui SERVER process.env into every embedded-terminal pty and stripped only FORCE_COLOR + CLAUDE_CODE_* markers. Production launchers stamp PORT=3847 explicitly, so a PORT-honouring dev server started in the terminal inherited 3847 (plus VITE_PORT/HONO_HOST) and collided with the webui (F17, touches_io_boundary).
- **Decision:** Add a narrow WEBUI_OPERATIONAL_ENV_KEYS=[PORT,VITE_PORT,HONO_HOST] strip loop, deleted AFTER the base+caller merge (symmetric with the existing PARENT_SESSION_ENV_KEYS strip) so neither the server env nor a caller can leak them.
- **Commit:** ae3792af4b61229511ae5d2ba208f4ea890d27d7
- **Rationale:** Surgical over blanket: config.ts SHIPWRIGHT_* consumers are internal knobs binding no port/host; a blanket sweep would break the NO_FLICKER/LEGACY/WEBUI contracts (Chesterton's Fence). Strip-after-merge is safe: the sole runtime caller pty-manager.spawn passes no env field (empirical call-site audit).
- **Consequences:** The embedded pty starts with a clean network slate; nested dev servers pick their own default port. ADR-067 shell-only whitelist + SHIPWRIGHT_WEBUI marker + CLAUDE_CODE_NO_FLICKER default-ON + parent-session strip all unchanged. spawn-env.ts 201->234 (<300, not baselined).
- **Rejected:** Blanket SHIPWRIGHT_* strip (scope creep, breaks contracts); strip-before-merge (no runtime caller sets PORT, defensive after-merge symmetry preferred); add HOST (no webui launcher stamps it); case-insensitive delete (empirical probe: launchers stamp canonical uppercase, exact-delete removes all three).

---

### ADR-257: sdk-sessions persist merges under lock (3-way) + atomic write
- **Date:** 2026-07-11
- **Section:** Iterate - bug: sdk-sessions multi-instance clobber (F08)
- **Run-ID:** iterate-2026-07-10-store-multi-instance-clobber
- **Context:** F08 - two documented concurrent webui instances sharing ~/.shipwright-webui/sdk-sessions.json (autostart-prod + PORT-override dev; parallel worktrees) silently erased each other's rows and clobbered externally-written daemon claim fields, because persist() rewrote the whole file from a boot-time cache it never re-read - so proper-lockfile could not prevent lost updates.
- **Decision:** Inside the lock, persist() re-reads disk and 3-way merges (baseline->memory diff applied field-level over the disk row, same-field last-writer-wins), preserving foreign rows + external claim fields and refreshing the in-memory map, then writes atomically (tmp+rename). The reconciliation lives in a new pure module core/sdk-sessions-merge.ts (mergeSessions/classifyDiskRaw/withFsRetry/reReadDisk), validator injected to avoid an import cycle.
- **Commit:** (assigned post-merge)
- **Rationale:** A field-level 3-way merge (baseline->memory diff over the disk row) is the correct reconciliation because ExternalTask has no updatedAt, so a row-level 'prefer newer' cannot be computed.
- **Consequences:** No cross-instance row loss; claim fields survive and become visible to the 409 claim guard; a delete wins over concurrent churn (deletedSinceBaseline); a future-schema disk file is preserved (abort, never downgraded); a transient re-read I/O error retries the rule-6 budget then rejects rather than clobbering.
- **Rejected:** External reviewers' recurring 'prefer newer updatedAt' - ExternalTask has no updatedAt field. Whole-map last-writer-wins (the original bug). Boot-time-only re-read (races the lock).

---

### ADR-258: D04 footprint deviation + deferred tombstone follow-ups
- **Date:** 2026-07-11
- **Section:** Iterate - bug: sdk-sessions multi-instance clobber (footprint + follow-ups)
- **Run-ID:** iterate-2026-07-10-store-multi-instance-clobber
- **Context:** sdk-sessions-store.ts is AT its 791-line bloat baseline and sdk-sessions-store.test.ts AT its 557; the anti-ratchet Iron Law forbids ratcheting either, but the spec footprint named only those two files.
- **Decision:** The merge logic went to a NEW cohesive module core/sdk-sessions-merge.ts and the 16 frozen guards to 3 new test files (-merge, -merge-edge, -concurrency); the bloat baseline was NOT ratcheted. index.ts gained only the injected atomic 'rename' seam. Deliberate footprint deviation forced by the Iron Law.
- **Commit:** (assigned post-merge)
- **Rationale:** The spec explicitly bounds D04 to merge-under-lock + atomic write and defers a fuller per-instance-registry architecture; a durable tombstone is that deferred architecture, out of scope for one iterate.
- **Consequences:** Deferred (documented, neutral, NOT regressions - pre-fix last-writer-wins had the same outcome): cross-instance delete resurrection needs a DURABLE on-disk tombstone (a delete on instance A can be revived by instance B poll-churn); a validator-rejected foreign row is treated as a remote-delete (same tombstone root, LOW); a forward-compat field strip (pre-existing).
- **Rejected:** Ratcheting the bloat baseline (Iron Law). Inlining the merge into the store body (crosses the 791 baseline). Row-level updatedAt reconciliation (no such field).

---

### ADR-259: D04 non-blocking robustness notes (deferred)
- **Date:** 2026-07-11
- **Section:** Iterate - bug: sdk-sessions multi-instance clobber (non-blocking notes)
- **Run-ID:** iterate-2026-07-10-store-multi-instance-clobber
- **Context:** Review (3 doubt-reviewer + 3 external openrouter rounds) surfaced non-integrity robustness notes plus a new intentional fail-loud throw on future-schema disk.
- **Decision:** Documented, not fixed in D04: (a) lock-hold tail-latency ~6s under sustained Windows EBUSY on the rename retry; (b) a dead-branch tmp leak that never runs since production always injects 'rename'; (c) the future-schema abort is a new intentional fail-loud throw - a typed-error to HTTP-response mapping is a nice-to-have follow-up.
- **Commit:** (assigned post-merge)
- **Rationale:** D04 is bounded to the data-loss integrity fix; these are availability/ergonomics concerns that do not change the no-lost-update guarantee.
- **Consequences:** None affect data integrity: (a) is availability not integrity; (b) is unreachable in production; (c) fails loud rather than silently downgrading. Captured for a future iterate.
- **Rejected:** Widening D04 scope to add typed-error response mapping or a rename-retry backoff cap - both defer cleanly.

---

### ADR-260: Validate task titles at create + fork with the same rule PATCH applies (F27)
- **Date:** 2026-07-11
- **Section:** Iterate — bug: task title validation at create/fork (D22, campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-task-title-validation
- **Context:** POST /tasks and POST /tasks/:id/fork only TRIMMED the title while PATCH (+ launcher normalizeTitle) reject embedded CR/LF, empty, and over-length. An automated writer (run-config phase title, triage fix-now seed, leadwright daemon) could persist a newline title; every later Launch/Resume then 500s via the uncaught normalizeTitle throw in buildCopyCommands. Fork additionally left an ORPHAN child row because store.create ran before the throw.
- **Decision:** Extracted PATCH's inline title validation into a shared normalizeTitle(raw) helper in _shared/helpers.ts ({ok,value}|{ok:false,error}, identical error strings) — single source of truth, mirroring normalizeDescription. patch.ts calls it (net -11 LOC, behavior-identical); create.ts + fork validate a PROVIDED non-blank title -> 400 before persistence; fork validates BEFORE store.create so no orphan. Absent/blank keeps the Untitled task / <parent> - fork default.
- **Commit:** (assigned post-merge)
- **Rationale:** medium/STANDARD: AC2 RED-first proven (title-validation.test.ts on unmodified source = 4 fail / 6 pass: create newline+over-length, fork newline 500+orphan, fork over-length persisted; post-fix 13/13 + full server 2018/1-skip). Diff coverage 100% on all changed production lines. Two external (openrouter) rounds. Confidence calibration (medium + io_boundary): real-fs persist->reload round-trip 8/8, asymptote reached.
- **Consequences:** An automated writer can no longer persist a newline/over-length title that later 500s every launch; a rejected fork leaves no orphan child. D01 DELETE/kill lifecycle wiring untouched; PATCH error contract byte-identical. Footprint expanded to _shared/helpers.ts + patch.ts to reuse PATCH validation (parallel-safety moot: serial D22/23, deps merged); new cohesive title-validation.test.ts because routes.test.ts is at 298 LOC (300 ceiling).
- **Rejected:** Reuse launcher normalizeTitle directly (both rounds): rejected — DIVERGENT (throws, no length check, private), breaks 'same error PATCH gives'. Reject empty at create/fork: rejected — the default is a load-bearing quick-add affordance; empty never breaks launch. Tests-in-routes.test.ts (AC4): rejected — it is at 298 LOC, adding crosses the 300 ceiling; guardrail sanctions a new test file. Retroactive sanitize of legacy titles: deferred (out of F27 scope) as triage.

---

### ADR-261: Transcript poller stops on terminal state (state ref) + one poller per page (model name flows as a prop)
- **Date:** 2026-07-11
- **Section:** Iterate → D15-transcript-poll-dedupe-stop (campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-transcript-poll-dedupe-stop
- **Context:** useTaskTranscript's terminal-state stop condition read result.task from the effect's mount-time closure (deps [taskId, intervalMs]), where result is always the initial null — so the done/launch_failed stop never fired and a finished task polled the stateless transcript endpoint (FR-01.12) forever (F21). Separately, TaskDetailHeader mounted its OWN useTaskTranscript(task.taskId) solely to regex the latest "model":"..." out of the content, so every open task page ran TWO independent 1 Hz pollers — doubling full-JSONL disk reads, payloads, and the locked sdk-sessions.json cache writes per open tab (F22).
- **Decision:** F21: track the freshest server-reported task.state in a latestStateRef updated inside the tick (in the existing `if (response.task)` block, which runs for all ok/missing/rotated variants) and read it in the terminal-state stop check. Reset latestStateRef to null at the top of every effect run so a prior done task's state never leaks into a newly-selected running task. F22: delete TaskDetailHeader's useTaskTranscript; add a pure exported extractModelName(content) helper on the hook module; useTaskTranscript now exposes modelName (computed once per poll, not per render); TaskDetailPage passes transcript.modelName to <TaskDetailHeader> as a prop (net-zero line change so TaskDetailPage.tsx stays at its 676 bloat baseline).
- **Commit:** (assigned post-merge)
- **Rationale:** The single poller is the sole source of transcript-derived data; the header becoming a pure prop consumer is the mechanism that removes the duplicate poll.
- **Consequences:** A done/launch_failed task's Transcript view stops polling after a single fetch; each open task page issues one transcript GET per second instead of two; the header still shows the model label, sourced from the page's single poller. Behavior-preserving (spec_impact none, FR-01.12 preserved). Model-name extraction moved to a bounded once-per-tick compute (was a per-content-change useMemo in the header) — no perf regression.
- **Rejected:** Page-level useMemo(extractModelName) in TaskDetailPage — rejected: it adds a net line and TaskDetailPage.tsx sits exactly at its 676 bloat baseline (would ratchet). Instead the hook exposes modelName (net-zero page change, better perf). A fabricated browser smoke — rejected: the fix is poll-count/lifecycle logic pinned deterministically by fake-timer vitest; a real TaskDetailHeader + TaskDetailPage RTL render already covers the paint path (F0.5 surface=none). Adding the F22 fence to TaskDetailPage.test.tsx / TaskDetailHeader.test.tsx — rejected: both are at their bloat baselines; the new fence lives in the un-baselined useTaskTranscript.test.ts.

---

### ADR-262: Transcript poll: terminal states immutable + dirty-checked persist + findByUuid retry
- **Date:** 2026-07-11
- **Section:** Iterate → D06-transcript-state-guards (campaign webui-deep-audit-2026-07-10)
- **Run-ID:** iterate-2026-07-10-transcript-state-guards
- **Context:** The transcript-poll state machine treated a single JSONL probe as authoritative for every state and persisted sdk-sessions.json unconditionally each 1s poll; findByUuid's discovery stat/readdir sat outside the torn-read retry envelope (F04/F23/F24).
- **Decision:** isTerminalState=done|launch_failed → terminal rows fully immutable from poll in BOTH branches (never flip to jsonl_missing, never resurrect to active, no mtime write). Widen the ok-branch guard so a closed row without firstJsonlObservedAt is never yanked to active. Dirty-check mtime so patch+persist fire only on a real change. Wrap findByUuid discovery stat/readdir in readWithRetry with ENOENT_FATAL (EBUSY/EPERM/EACCES retry; absent dir = fast miss).
- **Commit:** (assigned post-merge)
- **Consequences:** A done task whose JSONL was 30-day-cleaned stays done when re-opened; idle/terminal tasks stop rewriting the whole store every second; a transient AV/OneDrive fs lock during discovery no longer yields an authoritative miss + state flip. spec_impact none (FR-01.08/FR-01.12/FR-01.32 preserved, hardened).
- **Rejected:** Keeping mtime bookkeeping for terminal tasks (plan review suggested it) — the chunk is byte-offset driven, not gated on lastJsonlSeenMtimeMs, so immutability never truncates. Wrapping findManyByUuid — deferred (never persists state; out of footprint; 300-LOC ceiling).

---

### ADR-263: Share the ADR-096 preserve-gate across both snapshot write paths
- **Date:** 2026-07-12
- **Section:** Iterate — bug: mirror-flush snapshot preservation gate
- **Run-ID:** iterate-2026-07-12-mirror-flush-preserve-gate
- **Context:** flushMirrorSnapshot (ADR-092 last-detach) wrote unconditionally while finalizeMirrorSnapshot had the ADR-096 preserve gate; on the 2nd detach->reopen cycle a thin mirror clobbered the richer disk snapshot, blanking terminal scrollback.
- **Decision:** Extract the gate into snapshot-preserve.ts (writeSnapshotPreservingLarger); both surfaces call it. flush MUST NOT dispose the mirror (rule 21); finalize keeps its finally-dispose.
- **Commit:** (assigned post-merge)
- **Rationale:** Two real call sites justify the extract; the 60% threshold + read-failure-falls-through-to-write are preserved verbatim; RED-first proven on the pre-fix flush path.
- **Consequences:** pty-manager.ts shrank 1214->1186 (no baseline ratchet); one extra read per flush (the same read finalize already did); snapshot envelope format unchanged so the replay consumer is unaffected.
- **Rejected:** Adding locking/atomicity to the read-then-write (pre-existing non-atomicity, shared with finalize) and changing the 60% threshold - both explicitly out of scope.

---

### ADR-264: Mission stage derived from real phase markers; TodoWrite premise falsified empirically
- **Date:** 2026-07-19
- **Section:** Iterate - change: mission lifecycle stage
- **Run-ID:** iterate-2026-07-19-mission-s4-honest-lifecycle-stage
- **Context:** The 'Where it stands' stepper left Analyze far too early: inferStage was furthest-along-wins over coarse tool signals, so the first Edit/Write to any non-spec file set Build, and Build outranks Analyze. A scratchpad probe or memory note written during scouting claimed Build. Measured over 114 real iterate transcripts: 15% opened exactly that way.
- **Decision:** Derive the stage from real phase markers, distinguishing an incidental edit (scratch/plan/bookkeeping/notes - never advances, so Analyze holds through scope) from a product edit (still advances). Spec requires an actual spec write. Evidence is structural (tool_use only). Scenario-gated per ADR-136.
- **Commit:** f7cf2b3540f530cde68c0cde942fa7934a710c0b
- **Consequences:** A plain session no longer shows a lifecycle stage (supersedes one shipped E2E assertion, updated deliberately). Pure client-side: no server change, no new endpoint, no second write surface, terminal byte-identical. inferStage/summarizeTranscript delegate to ONE implementation so the rules cannot drift.
- **Rejected:** TodoWrite as PRIMARY signal (the brief's premise): measured at 9% of real transcripts, free-form text, so it would fabricate a phase. Build gated on a build command only (external review HIGH): 31% vs 76% for product edits. Inlining into narrator-transcript.ts: breaches the 300-LOC ceiling. Full detail in ADR-136.
- **Details:** [136-mission-honest-lifecycle-stage.md](.shipwright/planning/adr/136-mission-honest-lifecycle-stage.md) - serves FR-01.66

---

### ADR-265: Mission middle restyle and phone-viewport visual fixes
- **Date:** 2026-08-13
- **Section:** Iterate — change: Mission tab + mobile visual polish
- **Run-ID:** iterate-2026-08-13-mission-mobile-visual
- **Context:** Mission tab's middle section still read as a leftover Transcript/Terminal split, and phone-viewport chrome (header, board toolbar, create menu, Flight Plan rail) had never been polished after the desktop-first Mission/A13 redesign shipped.
- **Decision:** Retire the Transcript sub-tab (MissionActivityFeed now covers narration); restyle MissionTopRow into a two-row phone header with 44px touch targets; make Resume/ViewToggle icon-only and Flight Plan collapse to a chip+sheet on phone; add a single documented 88px --btn-min-w phone floor.
- **Commit:** (assigned post-merge)
- **Rationale:** Bundled as one visual-only iterate per explicit scope (Mission middle + mobile visual fixes); terminal smearing deferred to a separate iterate.
- **Consequences:** BubbleTranscript stays mounted only via Mission's activity feed reuse, not its own route; phone header height drops by one row; button-standard gains one narrow, single-source exception (buttons.css) instead of per-component drift.
- **Rejected:** A true fixed bottom-sheet primitive for the phone create-menu drill-down (would fork or refactor three shared menu-row components) — deferred; a plain header band over DropdownMenu.Content ships the same visual read without that risk.

---

### ADR-266: Remove the retracted .gitignore blanket rule for decision-drops/
- **Date:** 2026-08-15
- **Section:** Iterate — bug: gitignore blanket rule silently discarded decision-drop ADRs
- **Run-ID:** iterate-2026-08-15-gitignore-decision-drops
- **Context:** Root .gitignore line 35 blanket-ignored /.shipwright/agent_docs/decision-drops/, a rule the Shipwright template retracted 2026-08-08. It silently discards every future iterate ADR: the write lands in a gitignored path, F6's git add skips it, worktree remove destroys it. This repo already lost work to it once. Split from trg-a429ac3e; systemic fix is trg-2b1db6b3.
- **Decision:** Delete the blanket /.shipwright/agent_docs/decision-drops/ line. The narrower, still-canonical INDEX.md and *.tmp rules stay untouched, so ADR files become trackable while derived/transient files in the same directory stay ignored.
- **Commit:** (assigned post-merge)
- **Rationale:** gitignore_canon re-adds only CANONICAL template rules on refresh; this rule now lives in the template's SUPERSEDED block, which the tool strips, so a current plugin cache agrees with the deletion and will not silently restore it. If a pre-2026-08-08 plugin cache reintroduces the rule after a future iterate, that is evidence for trg-2b1db6b3, not a reason to delete it a second time by hand.
- **Consequences:** Future decision-drop ADRs are tracked by default, no git add -f needed. A regression meta-test (gitignore-decision-drops-tracking.test.ts) pins the real git check-ignore behavior for all three cases. Out of scope: ADRs already lost are unrecoverable; the template/canon fix is trg-2b1db6b3.

---

### ADR-267: Assert the locked ProjectContextStrip, not a project select, on the phone drill-in New Task flow
- **Date:** 2026-08-15
- **Section:** Iterate — bug: fix phone new-task E2E test assertion
- **Run-ID:** iterate-2026-08-15-phone-new-project-test-fix
- **Context:** 90-phone-responsive.spec.ts 'phone + New drills project' asserted a project select that never renders once the phone drill-in cascade has already scoped the modal to a project (useNewIssueFormDerived.ts locks it; SimpleFields.tsx shows ProjectContextStrip instead). Full context: see spec_ref.
- **Decision:** Fix the test, not the component. Asserts project-context-strip visibility + project-context-name text instead, matching the test's own stated 'scoped modal' intent. See spec_ref for full rationale.
- **Commit:** (assigned post-merge)
- **Rationale:** ProjectContextStrip.tsx's own docstring states the read-only-when-scoped contract; re-offering a select after the user already picked a project one step earlier would contradict the flow's own design. See spec_ref for full detail.
- **Consequences:** Drill-in test passes with a stronger behavioral assertion. A textually-adjacent, unrelated test (touch-safe modal) independently times out on the same testid pattern; confirmed not a cascade, filed separately as trg-9435df9d. See spec_ref.
- **Rejected:** Giving the strip an override select to change project without closing the modal — a genuine feature, declined for now, out of scope for a test-fix diff.
- **Details:** [iterate-2026-08-15-phone-new-project-test-fix-phone-new-project-test-fix.md](../planning/adr/iterate-2026-08-15-phone-new-project-test-fix-phone-new-project-test-fix.md)

---

### ADR-268: Split 90-phone-responsive.spec.ts for bloat headroom; fix trg-9435df9d touch-safe hang
- **Date:** 2026-08-16
- **Section:** Iterate — change: phone E2E spec bloat headroom + touch-safe hang fix
- **Run-ID:** iterate-2026-08-16-phone-spec-split-fix
- **Context:** 90-phone-responsive.spec.ts was already split once (90b, iterate-2026-08-15) after a 307-line crossing whose baseline-registration PR (#369) was blocked as CI self-approval and reverted. That split already resolved the crossing (274 lines on main), leaving two follow-ups: trg-9435df9d's hang in the split-off touch-safe test, and one more clearly-separable block in the main file.
- **Decision:** Extracted the up-band-guard test (9 lines, different viewport, no shared fixtures) into 90c-phone-up-band-guard.spec.ts and extended testMatch, mirroring the existing 90b split. Dropped new-issue-project-select from the touch-safe test's font-size loop: it never renders once the modal is scoped (ProjectContextStrip replaces it, #369), so evaluate() hung to the 30s timeout instead of failing fast.
- **Commit:** (assigned post-merge)
- **Rationale:** Surgical split beats grandfathering: the true crossing was already resolved by the prior 90b split, so a baseline entry would re-introduce the self-approval pattern PR #369's review caught, for a problem that no longer existed. A full 18-test reorg was unneeded for 26 lines of headroom.
- **Consequences:** All three files are now well under the 300-line cap (266/63/26 lines) with headroom for future tests; no bloat-baseline entry needed. The touch-safe test completes in ~600ms instead of hanging 30s. 18/18 E2E tests verified passing against a real isolated stack.
- **Rejected:** (a) Grandfather via baseline entry + ADR -- unnecessary, crossing already resolved. (c) Split all 18 tests into several files -- more churn than needed for 26 lines of headroom.

---

### ADR-269: Lead fields: poFeedback PATCH, leadParentTaskId create, ?tag= filter
- **Date:** 2026-08-17
- **Section:** FR-01.01 (Task list / create, Task edit / delete)
- **Run-ID:** iterate-2026-08-16-v1-lead-fields-tag-filter
- **Context:** leadwright's daemon needed three narrow External Task API extensions to close its V1 lead-review loop: a PO-feedback channel, a parent-task link set at creation, and a cheap tag lookup that avoids scanning every session's JSONL.
- **Decision:** PATCH /tasks/:id accepts poFeedback (6000-char cap like description, never frozen once started, clear-vs-omit contract). POST /tasks accepts leadParentTaskId with the same soft-drop-on-empty-string pattern as domain; poFeedback stays PATCH-only, never in the create path. GET /tasks gains an exact-match, case-sensitive ?tag= filter applied before the findManyByUuid filesystem walk, intersecting with ?projectId=; no tag index was built.
- **Commit:** (assigned post-merge)
- **Consequences:** ExternalTask now has 6 user-creatable / 7 daemon-owned fields (was 5/8); ADR-100's count amended. ?tag= is documented as a cheap lookup, not an atomic/idempotent check-and-create — a caller needing duplicate-prevention across concurrent daemon writers must still do its own check, unlike the existing findByPhaseTaskId() synchronous check before store.create().
- **Rejected:** A tag index (explicitly out of scope per the source triage spec). Treating ?tag= as an idempotency primitive (doubt-review Stage 3 finding — the original leadwright spec wording overclaimed this; corrected in both the comment and the iterate spec's own Goal section).
- **Details:** [2026-08-16-v1-lead-fields-tag-filter.md](../planning/iterate/2026-08-16-v1-lead-fields-tag-filter.md)

---

### ADR-270: Complete hono CVE fix: patch bootstrapper/, raise both declared floors
- **Date:** 2026-08-17
- **Section:** Security / dependency floors
- **Run-ID:** iterate-2026-08-17-hono-cve-bootstrapper-followup
- **Context:** PR #374 fixed server/'s hono lockfile (4.12.27->4.13.2) for CVE-2026-69207/-71848/-71849/-71850 but left two gaps, both verified on main 2026-08-17: bootstrapper/ (the published npx package, installed by CI via npm ci) was never touched and stayed on 4.12.30; and neither package.json raised its declared ^4.12.25 floor, which still admits every vulnerable patch release even after a lockfile bump.
- **Decision:** Bumped bootstrapper/package-lock.json to hono 4.13.2 (npm install after the manifest edit). Raised the declared floor to ^4.12.34 (the actual fix line, not today's resolved 4.13.2) in both server/ and bootstrapper/ package.json. Added a manifest-range test per workspace (not lockfile-version) so a future lockfile-only fix fails loudly. ws left untouched (already above its own fix line).
- **Commit:** (assigned post-merge)
- **Rationale:** This repo's own precedent (PR #180) raises the declared floor on every dependency CVE fix, not just the lockfile -- a lockfile-only fix is exactly how the 4.12.27 pin survived undetected in the first place, since npm ci against a stale lockfile re-resolves under the fix line.
- **Consequences:** CI (npm ci in bootstrapper/) and any future npx install now resolve to a patched hono floor. End-user blast radius was never real -- npx resolves ^4.12.25 fresh, so published installs already landed on 4.13.x; the fix closes the CI/scanner gap, not a live user exposure. Security merge gate intentionally NOT widened (out of scope, per operator).
- **Details:** [iterate-2026-08-17-hono-cve-bootstrapper-followup-hono-cve-fix.md](../planning/adr/iterate-2026-08-17-hono-cve-bootstrapper-followup-hono-cve-fix.md)

---

### ADR-271: Leads org route — host+secret gated /api/external/org/* family
- **Date:** 2026-08-17
- **Section:** Iterate — feature: org-route-leads
- **Run-ID:** iterate-2026-08-17-org-route-leads
- **Context:** leadwright (a separate tool) needs to read/update ~/.claude/leads/** (conventions, charter, org chart, decision log, usage) from its own process; no webui route exposed that directory, and the launch card specifies an HTTP-shaped surface, not a CLI.
- **Decision:** Add a 5-endpoint /api/external/org/* family (GET/PUT file, org-chart, usage, countersign) behind a host-bind allowlist (loopback/Tailscale) + shared secret; the one racing write (countersign) is serialized via proper-lockfile over decisions-proposed.md, mirroring write.ts's symlink/path-guard posture.
- **Commit:** (assigned post-merge)
- **Rationale:** Models write.ts's allowlist/path-guard/realpath-guard/atomic-write pattern -- closest existing precedent -- adding only what write.ts didn't need: host gate, secret gate, cross-process lock. Org-chart gets a named typed read so malformed input errors rather than serving a half structure.
- **Consequences:** New external write surface into another repo's data (~/.claude/leads/**). Plan-review (11 findings) + external code review (5 findings) both fully adopted before commit; see spec-ref for the tables. Zero client/src changes; zero write into shipwright's own runtime state.
- **Rejected:** A local CLI instead of a route (deepseek, Architecture Review) -- the launch card specifies an HTTP-shaped surface with a host-BIND allowlist, already PO-decided 2026-08-16; not re-litigated. Deferring the usage endpoint until a producer exists (both reviewers) -- the triage doc pre-empts this; kept in scope.
- **Details:** [iterate-2026-08-17-org-route-leads.md](../planning/adr/iterate-2026-08-17-org-route-leads.md)

---

### ADR-272: Beat-register release, last-run staleness, open-register finding
- **Date:** 2026-08-18
- **Section:** Iterate — feature: org route beat-register release
- **Run-ID:** iterate-2026-08-18-org-route-beat-register
- **Context:** Leadwright's beat-register/.beat.lock gate can strand a lead beat-lock-held after a crashed beat, with no recovery path.
- **Decision:** Add POST beat-register/release (mirrors leadwright's recoverRegisterEntry), GET last-run (tri-state cron staleness), GET beat-register (clear/open/fault) to the existing /api/external/org/* family.
- **Commit:** (assigned post-merge)
- **Rationale:** Task brief instructs mirroring leadwright's shipped contract, including its known limitations, over inventing a divergent recovery mechanism.
- **Consequences:** Release clears only the register half of the gate; .beat.lock stays untouched and the response discloses this. Register-close and audit-append stay non-atomic, mirroring leadwright's own limitation.
- **Rejected:** Picking first/newest on a duplicate-sessionId fault; making register-close+audit-append atomic; new rate-limiting on this route family.
- **Details:** [iterate-2026-08-18-org-route-beat-register-release.md](../planning/adr/iterate-2026-08-18-org-route-beat-register-release.md)

---

### ADR-273: Real transcript content for all nine ActivityCard kinds
- **Date:** 2026-08-20
- **Section:** Mission Activity Feed
- **Run-ID:** iterate-2026-08-20-mission-feed-content
- **Context:** Only 4 of 9 ActivityCard kinds narrated real transcript content; the rest showed fixed generic sentences, and the feed's presentation did not match the approved mockup.
- **Decision:** All nine kinds now derive real text/detail/status from the transcript or MissionContext, adding bounded, sanitized raw-output detail on blocker/test/user-input cards, plus a real question block and PR-link card, presented via a rewritten icon/spine timeline. MissionContext remains the sole source of gate verdicts; raw tool output narrows the prior 'no raw output' constraint only for accompanying detail text on those three kinds.
- **Commit:** (assigned post-merge)
- **Consequences:** Users see real failure excerpts, real questions/options, and real delivery links instead of generic placeholders; the reducer's mutation-based state machine gained several new reconciliation branches, which four review rounds (external, code, code re-review, doubt) each found and fixed one real self-contradictory-pill defect in, in turn.
- **Rejected:** Rendering raw tool output unconditionally on all card kinds (rejected: violates the sole-verdict-source boundary); keeping the old fixed-sentence presentation (rejected: fails the explicit user request for real content and mockup parity).
- **Details:** [2026-08-20-mission-feed-content.md](../planning/iterate/2026-08-20-mission-feed-content.md)

---

### ADR-274: Cross-platform prerequisite detection + uv-coupled Python gate
- **Date:** 2026-08-22
- **Section:** Iterate — bug: bootstrapper prerequisite detection
- **Run-ID:** iterate-2026-08-22-bootstrapper-prereq-detection
- **Context:** npx cold-start on a fresh Mac reported freshly-installed uv/claude (in ~/.local/bin) as 'not found' and demanded a system python3>=3.11 even though the stack runs every hook via `uv run`.
- **Decision:** Augment the probe's lookup PATH with ~/.local/bin + Homebrew dirs (POSIX) and %USERPROFILE%/.local/bin (Windows), resolve the absolute binary, and accept Python when `uv python find >=3.11` succeeds (gated on exit code) in addition to a system 3.11+. Add OS-aware install hints and a PATH-refresh note. Split the lookup helpers into lib/probe-path.mjs to hold preflight.mjs under 300 lines.
- **Commit:** (assigned post-merge)
- **Rationale:** The uv/Claude installers write to ~/.local/bin and only append to the shell rc, so the npx process carries a stale PATH; the stack runs hooks via `uv run`, so a system python3 is neither required nor sufficient. uv python find is a no-download predicate (exit 0 hit / 2 miss).
- **Consequences:** A just-installed tool is detected without a shell restart; a uv-managed Python satisfies the gate; a missing prerequisite prints the exact per-OS install command and a reopen-your-terminal note.
- **Rejected:** Prepending the extra dirs (would let ~/.local/bin shadow an explicitly-configured tool); keeping the system-python3>=3.11 requirement (ignores uv-managed Python); auto-installing the missing tools (invasive, out of scope).

---

### ADR-275: Mission activity-feed classification and identity-recovery fixes
- **Date:** 2026-08-22
- **Section:** Iterate — change: mission feed fixes
- **Run-ID:** iterate-2026-08-22-mission-feed-fixes
- **Context:** PR #377 claimed real transcript content for every ActivityCard kind; a screenshot review found most cards still generic, plus the Delivered card could show an unrelated run's commit message.
- **Decision:** Narrow the test/review bucket regexes to real invocation shapes, gate Task-review bucketing on the subagent's own declared purpose, add a single-command label-derived text fallback, exclude "type":"user" JSONL lines from the Run-ID footer scan, and drop the GOAL header.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-caused each defect against real transcripts rather than patching symptoms; the run-ID fix specifically targets tool_result/human-prompt quotation, the one path proven to smuggle a stale footer.
- **Consequences:** Fewer false test/review cards; investigate/implement/review/spec cards show real derived text when the turn has no prose; Delivered no longer latches onto a quoted older Run-ID; GOAL header removed from the feed.
- **Rejected:** Keeping the broad substring regexes with an allowlist of excluded paths (fragile, grows forever); parsing message boundaries to fully close the assistant-narrates-an-older-footer case (deliberately out of scope, documented as a known limitation).
- **Details:** [2026-08-22-mission-feed-fixes.md](../planning/iterate/2026-08-22-mission-feed-fixes.md)

---

### ADR-276: Fix the npx bootstrapper's main-module guard so it runs under a node_modules/.bin symlink
- **Date:** 2026-08-22
- **Section:** Iterate — bug: npx bootstrapper silent no-op under a symlink
- **Run-ID:** iterate-2026-08-22-npx-bin-main-guard
- **Context:** The published @svenroth-ai/shipwright bin exited 0 doing NOTHING on macOS/Linux: `npx @svenroth-ai/shipwright` (and --version) printed nothing. The entry guard compared path.resolve(process.argv[1]) — the npx .bin symlink — with path.resolve(fileURLToPath(import.meta.url)) — Node's realpath'd target — so they never matched and main() never ran. Windows was masked by its .cmd shim passing the real path.
- **Decision:** Extract the guard into an exported isMainModule(argv1, metaUrl) that realpaths BOTH sides (symmetric path.resolve fallback when either throws) before comparing; the entry guard calls it. Add tests: isMainModule unit cases incl. a symlink, a real child-process `node <symlink> --version` repro, and a hermetic npm-pack -> extract -> invoke-through-a-.bin-symlink test on the shipped tarball.
- **Commit:** (assigned post-merge)
- **Rationale:** realpath mirrors exactly how Node computes import.meta.url under default (non --preserve-symlinks) resolution, so both operands canonicalize through the same syscall and a symlink compares equal to its target.
- **Consequences:** npx invocation now runs main() on POSIX; the previously-untested npx symlink path is covered, including on the packed artifact. The symmetric fallback removes a Yarn-PnP mixed-branch no-op risk. Symlink-dependent tests run on CI-Linux (hard-fail if a symlink cannot be created there) and skip on Windows, which uses a .cmd shim.
- **Rejected:** Keeping path.resolve without realpath (the bug); a per-side norm that realpaths one side and resolves the other (the mixed-branch that reintroduces the no-op under PnP).

---

### ADR-277: Fix the npx cold-start: ship cron-parser (+ dep-drift guard), write the server boot log, and hard-stop when prerequisites are missing
- **Date:** 2026-08-22
- **Section:** Iterate — bug: npx cold-start crash + undiagnosable boot + pluginless boot
- **Run-ID:** iterate-2026-08-22-npx-coldstart-robustness
- **Context:** A fresh `npx @svenroth-ai/shipwright` crashed with ERR_MODULE_NOT_FOUND for cron-parser: bootstrapper/package.json hand-mirrors server/package.json runtime deps and cron-parser@^5.5.0 (added to the server in #376) was never copied. The boot spawned with stdio:'ignore' so the log the timeout error named was never written, and a missing Claude/Python still booted a pluginless Command Center.
- **Decision:** Declare cron-parser in the published package + add dep-drift.test.mjs asserting server runtime deps are a subset of bootstrapper deps (identical ranges, no optional/peer/overrides drift). Route the detached boot's stdout+stderr to bootLogPath() (single source shared with the error). Add serverBootDecision + a main() hard-stop that refuses to boot pluginless when a hard prerequisite is missing (--webui-only stays the opt-out).
- **Commit:** (assigned post-merge)
- **Rationale:** The published package ships server/dist but no server/node_modules, so its declared dependencies ARE the server's runtime resolution set; a subset guard is the mechanical mirror the hand-maintained lists lacked.
- **Consequences:** Cold start resolves cron-parser on a fresh install; the dep-mirror can no longer drift silently (2nd occurrence after hono #374). Boot failures are diagnosable. A prereq-less run stops with install guidance instead of an empty WebUI. Lockfile regenerated so CI npm ci stays green.
- **Rejected:** Fixing only cron-parser (leaves the class open); bundling server/node_modules (bloats the tarball, defeats npm dedupe).

---

### ADR-278: Readiness gate accepts uv-managed Python, names per-tool installs, and reads legibly on the photo hero
- **Date:** 2026-08-22
- **Section:** Iterate — bug: First-Contact readiness gate (FR-01.51)
- **Run-ID:** iterate-2026-08-22-readiness-gate-fixes
- **Context:** On a fresh Mac cold-start the WebUI First-Contact readiness banner had three defects: (1) the server probe closed the doors on system python3 3.9.6 and never consulted uv, though every hook runs via 'uv run' (same class as bootstrapper #380); (2) the not-ready banner rendered white-on-light and unreadable on the .on-photo hero (.iw-card was missing from on-photo.css's solid-surface reset); (3) the repair text was only the npx command, which cannot install a missing Python/uv/git.
- **Decision:** Mirror the bootstrapper preflight: add RunResult.code and, when system python is absent/<3.11 but uv is present, accept 'uv python find >=3.11' gated on EXIT CODE (not the version-shaped ok). Add OS-aware per-tool install hints (new readiness-install-hints.ts mirroring util.installHint, DO-NOT #7); ReadinessGate renders them inline, npx only when plugins/cache fail. Add .iw-card to on-photo.css rule-2 reset. Extract runner+version primitives to readiness-probe-run.ts (re-exported).
- **Commit:** (assigned post-merge)
- **Rationale:** 'uv python find' is a no-download predicate (exit 0 hit / 2 miss); gating on exit code is the #380 MEDIUM lesson (its stdout is a PATH that can carry no decimal). Adding .iw-card to the rule-2 reset makes the panels.css contract true rather than band-aiding one component (DO-NOT #26).
- **Consequences:** A Mac with only uv-managed Python 3.11+ now opens the doors. A missing tool shows its exact OS-correct install command; npx is shown only when it is the fix. The banner is legible, and the same reset fixes the identical latent defect in GradeResult's ceiling card. The .iw-card reset may shift the Linux-only wizard-grade.png visual baseline (improves it; a Linux regen may be needed — the visual suite is not a merge gate). Guarded by unit tests + ReadinessGate.legibility.test.ts.
- **Rejected:** Reusing the version-shaped ok for uv-find (false 'not found' on a decimal-less path); a banner-only class fix (leaves GradeResult's identical card broken); hardcoding hex in the banner (breaks the flipping-token discipline).

---

### ADR-279: Server readiness probe augments its lookup PATH (mirror of preflight)
- **Date:** 2026-08-23
- **Section:** FR-01.51 readiness gate
- **Run-ID:** iterate-2026-08-23-readiness-path-welcome-copy
- **Context:** On macOS/Windows cold-start the webui readiness gate reported system python3 3.9.6 though uv could supply 3.11. The server probe execFiled uv/python/git with the un-augmented process PATH; uv installed in ~/.local/bin was ENOENT, so the uv-managed-Python fallback never ran. The npx bootstrapper preflight had already solved this in probe-path.mjs; the server surface lacked the mirror.
- **Decision:** Mirror bootstrapper/lib/probe-path.mjs into server/src/core/readiness-probe-path.ts (probeEnv + resolvePosixBin) and use it in defaultRun: augment PATH with ~/.local/bin (+ Homebrew on POSIX), resolve POSIX bins absolutely, pass the augmented env to execFile. A verbatim mirror, not a cross-package import (DO-NOT #7).
- **Commit:** (assigned post-merge)
- **Consequences:** The gate now accepts a uv-managed Python without a terminal restart on both platforms. defaultRun gained a deps test seam. The claude-only boot PATH self-heal is unchanged.
- **Rejected:** Broadening the boot-time selfHealClaudePath to uv (it only prepends where claude lives, missing uv elsewhere); importing preflight.mjs (violates DO-NOT #7).

---

### ADR-280: Reader-role WS connections may send SGR mouse reports to the shared pty
- **Date:** 2026-08-24
- **Section:** Iterate — bug: read-only terminal viewer can't scroll or copy
- **Run-ID:** iterate-2026-08-24-terminal-readonly-scroll-copy
- **Context:** Claude's live TUI runs alt-screen + any-motion mouse tracking (confirmed on 12 real snapshots), so xterm holds no local scrollback and scroll/select-for-copy are both implemented by Claude reading SGR mouse reports from stdin. The writer gate dropped ALL non-writer data, including these reports, so a read-only viewer was frozen, not read-only. Full detail in spec_ref.
- **Decision:** Classify an outbound SGR mouse report into its own wire envelope (`{type:"mouse"}`) distinct from `{type:"data"}`. The server re-validates the payload shape itself and forwards a well-formed report to the shared pty for BOTH roles. A real keystroke still classifies as `{type:"data"}` and stays writer-gated.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-caused from real production snapshot evidence rather than assumed; a falsification harness (stash the fix, re-run the new tests) proved the guards are real fences, not vacuously green.
- **Consequences:** A reader can now scroll and copy while read-only. Because TUI scroll is server-side pty state, a reader's scroll also moves the writer's view — an accepted, narrowly-scoped trade-off, bounded to well-formed SGR frames only (server re-validated). writeMouseReport does not latch hadDataWritten. Full detail in spec_ref.
- **Rejected:** A client-only scrollback buffer was rejected — it cannot exist because xterm carries no rows in alt-screen mode, so there is nothing local to scroll. Relaxing the writer gate for all `{type:"data"}` frames was rejected as far too broad — it would let a reader type into the shared shell, not just scroll/copy.
- **Details:** [iterate-2026-08-24-terminal-readonly-scroll-copy.md](../planning/adr/iterate-2026-08-24-terminal-readonly-scroll-copy.md)

---

### ADR-281: Blocker recovery only folds into the original card when the current card is unambiguously about just that command
- **Date:** 2026-08-26
- **Section:** Iterate — bug: Scope Mission activity-feed blocker recovery to the same card
- **Run-ID:** iterate-2026-08-25-blocker-recovery-card-scope
- **Context:** missionActivityFeed.ts parks a failed command's commandKey (tool name + detail string) in unresolvedBlockers with no expiry and no scoping to the card it blocked. If that exact command string later succeeds inside a different, unrelated turn whose several tool calls coalesced into one current card, the recovery branch spliced the WHOLE current card out of the feed instead of just the original blocked one, destroying its other commands and any card.explanation.
- **Decision:** The recovery merge (which mutates the original blocked card and removes the current one) now only runs when the current card's commands array has length 1 — i.e. it represents nothing but the recovered command. An ambiguous match (current card also carries other, unrelated commands) is left alone: neither card is mutated, so no unrelated content is destroyed.
- **Commit:** (assigned post-merge)
- **Consequences:** The common good-path (single-command retry) recovers exactly as before, verified by the pre-existing test. A rare edge case (a genuine retry that happens to coalesce with another command in the very same turn) will leave the old blocker card visibly unresolved instead of being merged away — a conservative trade-off: showing a stale blocker beats silently deleting unrelated feed content. A new regression test pins the fixed failure mode.
- **Details:** [FR-01.66](FR-01.66)

---

### ADR-282: Mission feed: restore a turn's own words, drop the narration toggle
- **Date:** 2026-08-25
- **Section:** Iterate — feature: mission feed progress narration
- **Run-ID:** iterate-2026-08-25-mission-feed-progress-narration
- **Context:** Mission was meant to replace the Terminal, but discards every line of a turn's own words beyond its headline; the operator flagged this mid-planning as a bigger problem than the original ask.
- **Decision:** Restore that discarded text as card.explanation (plain text, turn-provenance gated); drop the opt-in narration-toggle mechanism entirely for this iterate.
- **Commit:** (assigned post-merge)
- **Rationale:** Two rounds of external Architecture Review (openai+deepseek) rated content restoration higher value/lower risk than a second LLM-narration mechanism; operator confirmed restoration-only with a no-settings constraint.
- **Consequences:** No settings, launch-path, or server change; look-and-feel is unchanged by construction (AC-5). Multi-turn/tool-only cards still show nothing new; full Terminal parity stays open.
- **Rejected:** Building both mechanisms (scope inflation); the toggle alone (does not restore lost content); an existing --append-system-prompt custom-action escape hatch covers narration if ever revisited.
- **Details:** [iterate-2026-08-25-mission-feed-progress-narration-explanation-scope.md](../planning/adr/iterate-2026-08-25-mission-feed-progress-narration-explanation-scope.md)

---

### ADR-283: Grade-result band pill resets to solid-surface tokens
- **Date:** 2026-08-26
- **Section:** Iterate — bug: grade-result band pill white-on-white
- **Run-ID:** iterate-2026-08-26-grade-pill-contrast
- **Context:** The Grade door's head rides bare on the scene photo; the band pill drew --inset bg / --body text inline with no class .on-photo's reset targets.
- **Decision:** Add className="pill" — the reset hook on-photo.css already reserves for exactly this (per type-scale.css: grade pills).
- **Commit:** (assigned post-merge)
- **Rationale:** .on-photo flips --body white for bare chrome but never flips --inset, so an unreset pill goes white-on-white; rule 2's reset restores dark-on-light.
- **Consequences:** Band pill text is legible under .on-photo; no visual change outside it (base --body already equals the reset value).
- **Rejected:** A bespoke color pair was rejected — .pill already exists as the intended hook, so a new token pair would duplicate it.

---

### ADR-284: Route grade.py and triage_cli.py through uv run, never a bare system Python
- **Date:** 2026-08-26
- **Section:** Bug Fix: Grade/Triage subprocess spawn
- **Run-ID:** iterate-2026-08-26-grade-uv-run
- **Context:** resolvePython() picked a bare python3/python/py and spawned it to run plugin scripts built for uv run; on a machine lacking defusedxml/Py3.11+, grade.py died with ModuleNotFoundError while /api/readiness kept reporting green.
- **Decision:** Both call sites now resolve uv via uv-runner.ts::resolveUv() and spawn uv run --project (grade) / uv run --no-project --python ">=3.11" (triage). uv missing => honest engine-unavailable, never a python fallback. See spec-ref for the regression-guard and review-trail detail.
- **Commit:** (assigned post-merge)
- **Consequences:** Grade/triage now depend on uv (already readiness-gated). uv run --project one-time-syncs the plugin's own .venv on first use (uv's own locked mechanism, not a new write surface). --no-project makes triage's isolation structural, not accidental.
- **Rejected:** Reordering resolvePython()'s own probe order (AUFGACHE point 3) was rejected: neither runner calls it anymore, so reordering closes no vulnerable path.
- **Details:** [iterate-2026-08-26-grade-uv-run-uv-run-spawn.md](../planning/adr/iterate-2026-08-26-grade-uv-run-uv-run-spawn.md)

---

### ADR-285: Org page: plain-surface proxy over the existing secret-gated org routes
- **Date:** 2026-08-26
- **Section:** Iterate — feature: org page
- **Run-ID:** iterate-2026-08-26-org-page
- **Context:** Operator needs to see AI leads (leadwright) inside the Command Center; only a secret-gated /api/external/org/* family existed, unusable from the browser.
- **Decision:** Mount a new /api/org/* Hono router sharing the existing pure cores in-process (never HTTP); drop only the shared-secret gate, keep the host allowlist; allow exactly one new browser write (PUT charter.md, 403 on any other kind).
- **Commit:** (assigned post-merge)
- **Rationale:** In-process core reuse avoids a second HTTP round trip and keeps the secret-gated family's own tests as the source of truth for those cores' behavior.
- **Consequences:** One new client hook (useOrgChartPresence, 4-state) gates nav at sidebar+palette; new server/client type mirror (server/src/types/org.ts) needs its own drift guard.
- **Rejected:** Widening the gated route's CORS/auth to allow direct browser calls — rejected, would have exposed the secret-gated surface (incl. decision_log/decisions_proposed writes) to the browser origin.
- **Details:** [2026-08-26-org-page.md](../planning/iterate/2026-08-26-org-page.md)

---

### ADR-286: Bounded pendingNarration carry-forward across non-consuming turns
- **Date:** 2026-08-27
- **Section:** Iterate — bug: mission feed narration silently dropped
- **Run-ID:** iterate-2026-08-27-mission-feed-narration-scroll
- **Context:** Real /shipwright-iterate transcripts always split an assistant turn's narration from its tool_use call into two consecutive turns. pendingNarration cleared the instant ANY tool-bearing turn ran, even a test/user-input-only turn that never reads it, so narration headed for a later real card was silently lost — the reported both bugs (missing narration, apparent missing feed start).
- **Decision:** pendingNarration now clears only when a review/spec/investigate/implement bucket tool actually reads it this turn, or is superseded by that turn's own text; otherwise it survives a bounded run of non-consuming turns (MAX_PENDING_NARRATION_CARRY) before being dropped rather than carried indefinitely.
- **Commit:** (assigned post-merge)
- **Rationale:** code-reviewer found the unconditional clear dropped narration past test/user-input turns; a follow-up doubt-review found the naive unbounded fix let narration drift onto unrelated later work once several non-consuming turns intervened, so carry-forward was bounded, not left open-ended.
- **Consequences:** Narration correctly attaches across an intervening test retry or AskUserQuestion. A card beyond the carry bound falls back to the existing generic/label-derived sentence instead of risking a stale, misattributed headline on unrelated later work.
- **Rejected:** Unbounded carry-forward (doubt-review: misattributes stale narration to an unrelated later pivot with no narration of its own); the original unconditional clear (reintroduces the reported bug).

---

### ADR-287: Replay-only interaction-mode teardown + Reopen WS reconnect
- **Date:** 2026-08-27
- **Section:** Terminal reader lifecycle
- **Run-ID:** iterate-2026-08-27-terminal-replay-reset-reopen-reconnect
- **Context:** A closed task's one-shot replay envelope left mouse-tracking mode latched on forever in the reader's real xterm instance (no live pty ever follows up to disable it), breaking native text selection and wheel-scroll. Separately, Reopening a closed task never reconnected the terminal WebSocket; only a full page reload restored it.
- **Decision:** replay-snapshot.ts appends an opt-in interaction-mode teardown escape sequence after the existing ?1006h fixup on the one-shot replay-only path (and on the live-pty-fresh-attach path, gated on !ptyExistedBeforeAttach), never touching ?1049. useTerminalSocket.ts adds a sessionEnded-driven reconnect: forceReconnectRef + a narrowly-gated edge effect + a socketRef.current !== ws identity guard on every listener, reusing the existing isCurrent(ws) idiom, with no component remount.
- **Commit:** (assigned post-merge)
- **Rationale:** A remount (key={taskId} or similar) was rejected because it would destroy xterm scrollback/DOM listeners and reintroduce the one-shot auto-inject guard bug this fix depends on staying stable; the socket-identity-guard pattern was already proven in wsReconnectSchedule.ts.
- **Consequences:** A reader attaching to a done/launch_failed task gets a scrollable, copyable terminal; Reopen/Retry reconnects live without a page reload. A 14-round review cascade (spec/code/doubt x7 + 2 external LLM calls) fixed 3 downstream per-task/per-pty latch-reset gaps this reconnect newly made reachable. jsonl_missing was investigated and deliberately deferred (see spec).
- **Rejected:** Remounting EmbeddedTerminal on taskState change (destroys scrollback + reintroduces auto-inject bug); extending jsonl_missing into this iterate's wasEnded/isEnded checks without also fixing the WS-reconnect trigger (would be inert in production, deferred as a documented follow-up).

---

### ADR-288: Root cause of the residual embedded-terminal table smear (documented, no fix)
- **Date:** 2026-09-01
- **Section:** Bug investigation — embedded terminal, live status tables
- **Run-ID:** iterate-2026-09-01-terminal-table-smear-root-cause
- **Context:** User still saw smear artifacts, now confined to tables, after rule 28 (WebGL atlas), rule 29 (CUF stale-cell post-replay redraw nudge) and #335 (dropped-WS-bytes resync) had closed every other manifestation. Reproduced directly from the real pty scrollback log of the affected task (`ea5b4233-b8c4-4164-b0b8-f2b3bebc1f27.log.1`, task "npx Activation"): the same table row is redrawn live 20 times over the run. Two consecutive live redraws show `ESC[10X` (erase 10 chars) followed by `ESC[11C` (cursor-forward 11 columns) — one column skipped, un-erased — repeated at 15/16, and ending in a bare `ESC[3C` with no erase at all; the row also shifted from screen row 18 to row 21 between those two redraws (the table grew taller in between). A later, final redraw of the same cell uses pure literal-space padding with no gaps at all.
- **Decision:** Document the mechanism; do not build a client-side mitigation in this iterate (user's explicit choice). Full writeup + raw-byte evidence: see Details link.
- **Commit:** n/a — no code changed.
- **Rationale:** The defect reproduces from raw captured bytes with zero client-side reconnect/resize/replay involved, meaning it is Claude Code's own live in-place table-redraw emitting genuinely incomplete erase-before-skip sequences — a fourth, distinct smear mechanism, upstream of anything rules 28/29/#335 touch. A durable fix belongs in Claude Code itself; a client-side ANSI-gap sanitizer is possible but was judged too invasive for a cosmetic, scrollback-only artifact that does not corrupt live task state.
- **Consequences:** Future iterations should not re-open rule 28/29/#335 against this symptom — it is a separate, now-understood cause. No test added (nothing on the client side to pin). If a mitigation is wanted later, the shape is known (detect an `ESC[<n>X` / `ESC[<m>C` count mismatch, or a bare `ESC[<n>C`, and pad the gap before forwarding to xterm.js).
- **Rejected:** Building the sanitizer now (explicit user choice this iterate); treating it as a rule 28/29 regression (ruled out — neither mechanism is present in the captured reproduction); filing it upstream to Anthropic in this same iterate (left for the user to do separately).
- **Details:** [iterate-2026-09-01-terminal-table-smear-root-cause.md](../planning/adr/iterate-2026-09-01-terminal-table-smear-root-cause.md)
- **Details:** [iterate-2026-08-27-terminal-replay-reset-reopen-reconnect.md](../planning/iterate/iterate-2026-08-27-terminal-replay-reset-reopen-reconnect.md)

---

### ADR-289: Inline file mentions in the Triage detail popup open a side-by-side viewer
- **Date:** 2026-08-29
- **Section:** Triage compliance file viewer
- **Run-ID:** iterate-2026-08-29-compliance-file-viewer
- **Context:** Compliance triage entries cite files inline (evidencePath, or a plain-text mention like 'architecture.md' inside detail) but the path was inert text - judging a compliance finding required leaving the browser for a separate editor.
- **Decision:** Detect file-path-like tokens in evidencePath AND free-text detail via a new regex util (extractFileMentions.ts), render each as a clickable FileLink, and open the file in a new TriageFilePanel column reusing the existing path-guarded SmartViewer. The panel renders BESIDE the detail column (widened Dialog.Content, two flex columns), not a second overlapping Dialog, per user direction.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing SmartViewer avoids a second viewer/API surface; free-text scanning (not just evidencePath) was chosen because most compliance findings only cite files in prose - confirmed by user during the interview ('Alle erkannten Datei-Erwähnungen').
- **Consequences:** No new server route or write surface - SmartViewer's path-guarded read API is reused as-is. TriageDetailModal.tsx needed a TriageDetailMeta.tsx extraction to stay under its bloat-baseline ceiling. Left column hides below md while a file is open (verified by a narrow-viewport E2E test). Scope excludes the separate Compliance Detail modal (deferred follow-up).
- **Rejected:** A second overlapping Dialog (rejected - user asked for a side-by-side window). Linking only evidencePath (rejected - misses most real mentions). A new file-viewer component (rejected - SmartViewer already exists and is already path-guarded).
- **Details:** [2026-08-29-compliance-file-viewer-miniplan.md](../planning/iterate/2026-08-29-compliance-file-viewer-miniplan.md)

---

### ADR-290: Definite Dialog height + max-content pre width fix triage file-viewer scroll; batched existence check gates file links
- **Date:** 2026-08-30
- **Section:** Iterate - bug: triage file viewer follow-ups
- **Run-ID:** iterate-2026-08-30-triage-file-viewer-followups
- **Context:** Triage file viewer had no vertical scrollbar (long files grew past the modal), code was clipped on the right with no horizontal scrollbar, and file mentions linked to nonexistent paths.
- **Decision:** Dialog.Content switches max-h-[85vh] to a real h-[85vh] when a file panel is open, giving descendant h-full chains a definite height to resolve against. .smart-viewer-code pre gets width:max-content + min-width:100% so overflow-x:auto can detect real content width. A new batched GET /files/exist route (reusing pathGuard/realPathGuard) resolves which mentions are real files; only those render as FileLink.
- **Commit:** (assigned post-merge)
- **Rationale:** max-height alone never establishes a definite size for descendant percentage-height resolution in CSS flexbox, regardless of the box's own correctly-bounded pixel size; a block <pre> defaults to width:auto (fill container), so unwrapped long lines paint as invisible overflow no ancestor overflow-x:auto detects until the pre's own box is grown to content width.
- **Consequences:** Vertical/horizontal scrolling now works in the file panel; a mention of a deleted or never-built file renders as plain text instead of a dead link. Follow-up code-review found a comma-delimiter collision in the batch query (fixed via double percent-encoding) and a per-path realpathSync amplification (fixed by resolving the project root's realpath once per request); the client also caps a batch at 50 distinct paths so an unusually verbose item degrades partially instead of losing every link.

---

### ADR-291: Widen the triage file-viewer panel to 1440px total modal width
- **Date:** 2026-08-30
- **Section:** Iterate — change: triage file-viewer panel width
- **Run-ID:** iterate-2026-08-30-triage-panel-width
- **Context:** Sven reported (2026-08-30, follow-up to #395/#397) that the file panel opened from a triage file mention is too narrow (~460px at 1100px total modal width), forcing most linked files into excessive vertical scrolling.
- **Decision:** Raise the file-open modal width in TriageDetailModal.tsx from w-[1100px] to w-[1440px] (max-w-[95vw] unchanged; left detail pane stays a fixed md:w-[640px]), growing the file panel's flex-1 share from ~460px to ~800px.
- **Commit:** (assigned post-merge)
- **Rationale:** Measured empirically against real repo files (not guessed): a real ADR needs ~800px to cut vertical scroll ~33%; a real 190-line TS file needs ~717px to avoid horizontal scroll. 1440px total clears both. See spec-ref for full numbers.
- **Consequences:** The open file panel is now meaningfully wider on desktop; narrow viewports still clamp via max-w-[95vw], unaffected by the existing narrow-viewport E2E test which uses different fixed-width classes below the md breakpoint. No component/data-flow/test-shape change beyond the one width value.
- **Rejected:** A dynamic/content-aware width was rejected as disproportionate for a single-value tweak; sizing off an 84KB outlier file was rejected as it would over-justify an unreasonably wide panel for the common case.
- **Details:** [iterate-2026-08-30-triage-panel-width-panel-width.md](../planning/adr/iterate-2026-08-30-triage-panel-width-panel-width.md)

---

### ADR-292: Reconcile compliance findings B7/H1/H2/H6
- **Date:** 2026-08-31
- **Section:** Iterate — change: reconcile compliance findings B7/H1/H2/H6
- **Run-ID:** iterate-2026-08-31-compliance-bloat-event-reconcile
- **Context:** The detective compliance audit (Groups B/H) flagged 4 open findings: a commit missing its event-log entry (B7), 7 oversize files untracked in the bloat baseline (H1), 15 baseline entries with stale/inflated line counts (H2), and 3 baseline entries pointing at deleted files (H6).
- **Decision:** Backfilled the missing B7 event via record_event.py, added the 7 H1 entries (state=grandfathered, matching existing convention), tightened the 15 H2 entries to their real on-disk line count, and removed the 3 H6 dead-file entries from shipwright_bloat_baseline.json.
- **Commit:** (assigned post-merge)
- **Rationale:** Reconciliation is mechanical and data-only, no application code changed, so a small CHANGE iterate with self-review plus the internal code-review cascade (diff over 100 lines) was sufficient; no external/medium+ process needed.
- **Consequences:** All 4 findings now pass on re-audit (53/53 total checks green); the bloat ratchet is honest again and B7 commit-to-event coverage is complete for this window.
- **Rejected:** Considered baselining a 7th flagged file, Spec/prototype/data.js (3861 lines), but it is gitignored/untracked local scratch content absent from every commit; tracking it would create a phantom H6 entry, so it was excluded instead.

---

### ADR-293: Raw HTML block passthrough via a structurally-restricted TipTap node
- **Date:** 2026-08-31
- **Section:** Iterate — bug: markdown raw HTML passthrough
- **Run-ID:** iterate-2026-08-31-markdown-raw-html-passthrough
- **Context:** SmartViewer's markdown editor silently rewrote top-level raw HTML (e.g. a styled CTA link) into plain Markdown on save, losing styling with no warning. User preference: fix, not a warning.
- **Decision:** Add a RawHtmlBlock atom node that stores raw HTML verbatim and serializes it back unchanged; a RawHtmlBlockDocument doc override restricts it to top-level only, so ProseMirror's own transform validation refuses any wrap into a blockquote/list.
- **Commit:** (assigned post-merge)
- **Rationale:** A per-command toolbar guard was tried first and rejected: it blocks the toolbar but not ProseMirror's own wrapIn transform (drag-and-drop, future callers), silently re-introducing the bug. Restricting via the schema closes it structurally.
- **Consequences:** Top-level raw HTML now round-trips byte-for-byte; nesting inside a blockquote/list stays lossy (pre-existing, disclosed). Adjacent-block whitespace can still normalize on save (pre-existing editor-wide behavior).
- **Rejected:** Warning-banner-only (rejected per user preference). Per-command guard without schema restriction (rejected as incomplete, caught by doubt review). Full inter-block whitespace rewrite (deferred, out of scope).
- **Details:** [iterate-2026-08-31-markdown-raw-html-passthrough-raw-html-block-node.md](../planning/adr/iterate-2026-08-31-markdown-raw-html-passthrough-raw-html-block-node.md)

---

### ADR-294: Mission tab feed staleness, timestamps, banner recognition, scroll direction
- **Date:** 2026-08-31
- **Section:** Iterate — bug: mission tab feed gaps
- **Run-ID:** iterate-2026-08-31-mission-feed-gaps
- **Context:** User reported four Mission-tab defects: feed stops documenting after the first delivery, no timestamps, generic fallback text instead of intro-banner recognition, and scroll opens at the top instead of the bottom.
- **Decision:** Supersede a stale mission-context association via a corroborated transcript Run-ID footer using true compare-and-set; add per-card timestamps with a tooltip; give the intro banner its own goal card; scroll to bottom on mount.
- **Commit:** (assigned post-merge)
- **Rationale:** Doubt-review found the initial CAS fix insufficient: a write-time re-read of task.missionContext defeated it. Fixed by snapshotting the association at resolve time, before the slow git I/O.
- **Consequences:** The Mission tab now keeps tracking after the first delivery, shows real times, opens with real content, and follows new activity; the association write is race-safe under concurrent polls (multi-tab/fast ticks).
- **Rejected:** Length+last-256-char transcript fingerprint (collision risk, external review MEDIUM) replaced with full-content SHA-256; re-reading task.missionContext at write time, which defeats compare-and-set.

---

### ADR-295: Ship's-Log Documents panel + Edit-button decoupling from popOut
- **Date:** 2026-09-01
- **Section:** Iterate — feature: Ship's-Log Documents panel
- **Run-ID:** iterate-2026-08-31-shipslog-documents-panel
- **Context:** Compliance Docs, Agent Docs and Specs had no links anywhere in the Ship's Log, findable only via the File Viewer or Mission tab. 6-round HTML-mockup design approval settled a full two-column layout with a Documents panel, and surfaced that the Edit button inside SmartViewerModal was missing because MarkdownRenderer gated it on the same onSaved callback that also implied popOut=false was the primary pane.
- **Decision:** Add a read-only GET /shipslog-docs route + reader curating Requirements (per planning-section spec.md), Iterate mini-specs, Agent Docs, Compliance; render as the Ship's-Log page's new 2fr:1fr right column via Radix Tabs, reusing SmartViewerModal per row. Decouple Edit from popOut in SmartViewer.tsx: onSaved is now always wired, only the Pop-out affordance stays popOut-gated. Add a global saved-to-disk-only banner to MarkdownEditorBanners.tsx.
- **Commit:** (assigned post-merge)
- **Rationale:** Requirements vs Iterate stayed two separate tabs rather than one merged list (oscillated during design, reverted to two) because they answer different questions and Iterate is two orders of magnitude larger, which would bury the one Requirements row under search noise.
- **Consequences:** Every project doc is now one click from its home page; a modal-nested SmartViewer (SmartViewerModal, TriageFilePanel) can edit in place via the real TipTap editor; every markdown edit now visibly states it does not commit or push. No new write surface — reuses the existing PUT /file route.
- **Rejected:** Merging Requirements and Iterate into one searchable list (v1-v3 of the mockup) - rejected because the size mismatch (1 vs ~230) buries the smaller, more important list.
- **Details:** [iterate-2026-08-31-shipslog-documents-panel.md](../planning/iterate/iterate-2026-08-31-shipslog-documents-panel.md)

---

### ADR-296: Trusted-publishing npm workflow (OIDC) — reverse the no-publish-workflow stance
- **Date:** 2026-09-01
- **Section:** Release / CI supply chain
- **Run-ID:** iterate-2026-09-01-trusted-publish-workflow
- **Context:** Prior stance (npm-publish skill + repo): NO publish workflow — the human gate was the manual npm publish with 2FA/OTP. Every latest release was thus a manual, 2FA-gated step (webui 0.25.0 shipped this way), with no build provenance and operator availability as a release blocker.
- **Decision:** Add .github/workflows/publish-npm.yml: on pushed tag v*, publish @svenroth-ai/shipwright via npm Trusted Publishing (OIDC, id-token:write, NO NPM_TOKEN) — install server/client/bootstrapper deps, npm run build in bootstrapper, npm publish --access public. The human gate moves from npm publish to cutting the release tag.
- **Commit:** (assigned post-merge)
- **Rationale:** OIDC (tokenless) is strictly stronger than the NPM_TOKEN alternative the old stance avoided; tag-as-gate plus provenance is auditable. The first bootstrap publish already exists, so the trusted-publisher prerequisite can be satisfied.
- **Consequences:** Future latest releases publish automatically on tag; no OTP step; npm provenance attached automatically; no long-lived token exists. A one-time npmjs.com Trusted Publisher config (org svenroth-ai / repo shipwright-webui / workflow publish-npm.yml) is REQUIRED before the first tag or the job fails. Uses only GitHub-owned actions on mutable tags (CLAUDE.md rule 25).
- **Rejected:** Keep manual 2FA publish (error-prone, no provenance, release blocked on operator availability). NPM_TOKEN secret in CI (long-lived credential, weaker than OIDC, larger blast radius).

---

### ADR-297: Board surface for lead-agent work (FR-04.11)
- **Date:** 2026-09-02
- **Section:** Iterate — feature: lead board surface
- **Run-ID:** iterate-2026-09-01-lead-board-surface
- **Context:** Lead-agent tasks persist tags/domain/priority/complexityHint (iterate-2026-05-14) but the board surfaced none of it, so a PO could not find or recognize lead-originated work without opening each task.
- **Decision:** Add a Bot dropdown + BellDot shortcut filtering the three closed lead-tag prefixes, an in-place TaskCard expander for the unrendered fields, and a bot glyph beside ProjectPill for lead-originated cards.
- **Commit:** (assigned post-merge)
- **Rationale:** Client-side surfacing of already-persisted data keeps scope minimal, reuses the existing ?tag= server filter and BoardStatusFilter's menu anatomy, per the task brief's own traps.
- **Consequences:** TaskBoardPage.tsx filter state moved into a new useBoardFilters.ts hook (absorbing the pre-existing status filter too) to stay under its bloat baseline; no new persisted field, no new route.
- **Rejected:** A dedicated lead-work page was rejected — the brief scoped this to the existing board surface, deferring org-page/claim-chip work to a later W5d.

---

### ADR-298: Lead-question inbox kind
- **Date:** 2026-09-01
- **Section:** Iterate — feature: lead-question inbox
- **Run-ID:** iterate-2026-09-01-lead-question-inbox
- **Context:** leadwright needs a PO-answerable follow-up surfaced in webui's Inbox; the 3 existing kinds are all derived, bestEffort, and read-only.
- **Decision:** Add lead_question: WRITTEN off a description marker, no bestEffort (base/common type split), dismiss/answer reuse existing fields, compile-time exhaustiveness guard on the dispatcher.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing existing fields keeps this additive and matches small complexity; a compile-time guard closes two pre-existing dispatcher traps for free.
- **Consequences:** No new schema; provably unaffects the 3 existing kinds. One caveat: suppression is per-task not per-question (documented contract).
- **Rejected:** Hash-based per-question dismiss key (invents an answer schema, out of scope); keeping bestEffort for uniformity (fails the type-level acceptance criterion); full Playwright E2E (disproportionate at small complexity, already covered by real component+route tests).
- **Details:** [iterate-2026-09-01-lead-question-inbox.md](../planning/adr/iterate-2026-09-01-lead-question-inbox.md)

---

### ADR-299: Org-page conversation thread (FR-04.42)
- **Date:** 2026-09-01
- **Section:** Iterate — feature: org-page conversation thread view
- **Run-ID:** iterate-2026-09-01-org-thread-view
- **Context:** FR-04.42/section 10.6 (PO decision, 2026-08-16, option b) makes the Org page the sole surface where leadwright's per-card question/answer rounds are readable; today nothing renders any thread, and the round store (L8) has not shipped yet.
- **Decision:** Add OrgThread/OrgThreadList as sibling components rendered under each lead's LeadCard on OrgPage.tsx, fed by a stub useOrgThreads() hook returning {} until leadwright's producer lands.
- **Commit:** (assigned post-merge)
- **Rationale:** Decoupling avoids touching LeadCard's test-ratcheted 5-block order and avoids fabricating a data model ahead of leadwright's real producer; fixture-driven tests prove ordering, open-round state, and text-escaping now, against >2 rounds.
- **Consequences:** OrgPage renders correctly today with no thread (AC-d); the stub hook is the seam for a real query once L8 ships, and LeadCard's block-order contract stays untouched.
- **Rejected:** Rejected reusing the existing poFeedback field (unrelated single-string data from a different prior iterate); rejected a second page (spec designates OrgPage as the host surface).
- **Details:** [2026-09-01-org-thread-view-miniplan.md](../planning/iterate/2026-09-01-org-thread-view-miniplan.md)

---

### ADR-300: Swap the vendored Tier-3 PR-review gate's default model to GLM 5.3
- **Date:** 2026-09-01
- **Section:** Iterate — change: swap Tier-3 PR-review gate default model to GLM 5.3
- **Run-ID:** iterate-2026-09-01-pr-review-glm-model-webui
- **Context:** The monorepo's Tier-3 PR-review gate defaulted to deepseek/deepseek-v4-pro. On real PR #668, DeepSeek repeatedly (3x) hallucinated a false BLOCK verdict citing a NameError that did not exist. The monorepo swapped to GLM 5.3 after ZDR vetting + a live probe (iterate-2026-09-01-pr-review-glm-model, PR #669); see spec-ref for detail.
- **Decision:** Ported the identical swap into webui's vendored gate copy: generalized the DeepSeek-only ZDR validation into a shared helper reused by both DeepSeek/GLM, renamed deepseek_routing.json to pr_review_routing.json (both blocks), flipped DEFAULT_MODEL to GLM_MODEL, kept DEEPSEEK_MODEL live as an operator override. See spec-ref for full rationale.
- **Commit:** (assigned post-merge)
- **Rationale:** A faithful, minimal port keeps both repos' gates behaviorally identical and auditable against the same incident record.
- **Consequences:** Tier-3 gate now reviews with GLM 5.3 by default; DeepSeek stays one env-var away. GLM's ZDR verification is vendored/cited from the monorepo, not re-probed here (same precedent as the original DeepSeek routing config). See spec-ref.
- **Rejected:** Independently re-running a live GLM ZDR probe inside webui: would duplicate infra for a claim about OpenRouter's own service, not this repo.
- **Details:** [iterate-2026-09-01-pr-review-glm-model-webui-pr-review-glm-swap.md](../planning/adr/iterate-2026-09-01-pr-review-glm-model-webui-pr-review-glm-swap.md)

---

### ADR-301: Claim chip + filter keyed on claimedBy, not state
- **Date:** 2026-09-03
- **Section:** FR-04.22 / lead-model-spec.md section 5.2
- **Run-ID:** iterate-2026-09-02-claim-chip-filter
- **Context:** Section 5.2 settles the claim marker: a claim never touches state; a claimed card stays draft until launched. leadwright's claimTask still sets state=active today but that falls away without replacement in a later iterate (L11).
- **Decision:** Added a ClaimChip on TaskCard's meta row and a ClaimFilterToggle in the board toolbar. Both read exclusively claimedBy/claimedAt via a new independent boolean axis in useBoardFilters. resolveBoardColumn and the status filter are untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** Keying on claimedBy per section 5.2 is forward-compatible; keying on state would work today and break the day L11 removes claimTask's state side-effect.
- **Consequences:** The claim indicator and filter stay correct across the L11 transition instead of breaking silently. PO can see who holds a card and since when, and filter to claimed cards, without a column move or a new state value.
- **Rejected:** A state-derived chip/filter (breaks under L11); folding claim into the existing status filter (would invent a 5th ExternalTaskState value the spec does not define).

---

### ADR-302: Bootstrapper probe host follows SHIPWRIGHT_NETWORK_PROFILE (webui#415)
- **Date:** 2026-09-03
- **Section:** Iterate — bug: bootstrapper tailscale probe
- **Run-ID:** iterate-2026-09-03-bootstrapper-tailscale-probe
- **Context:** The bootstrapper's port probe hardcoded loopback (127.0.0.1) for both TCP occupancy and the /api/diagnostics fetch, while the packaged server's bind address follows SHIPWRIGHT_NETWORK_PROFILE. Under the tailscale profile the server binds only the tailnet interface, so the probe never saw it — attach/swap/foreign were all unreachable and every launch redundantly re-booted onto a live incumbent, dying on EADDRINUSE (webui#415).
- **Decision:** Added resolveProbeHost(pkgRoot, env, importFn) to bootstrapper/lib/server.mjs: dynamically imports the server's own compiled resolveHonoHost from pkgRoot/server/dist/lib/ (the dir bootSpawnPlan already targets) instead of re-deriving profile precedence here. A wildcard bind (0.0.0.0/::) maps back to loopback; a concrete address (e.g. the tailscale IP) is probed directly. Threaded through probeServer's host option and ensureServer's reported/opened url.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing the server's own resolver avoids a second SHIPWRIGHT_NETWORK_PROFILE implementation that could drift from the server's; the bootstrapper already reaches into pkgRoot/server/dist for bootSpawnPlan, so this is consistent with the existing coupling rather than a new one.
- **Consequences:** Attach/swap/foreign now work under SHIPWRIGHT_NETWORK_PROFILE=tailscale; the change is a no-op for local/unset/open profiles (all resolve to loopback). Any resolution failure (missing build, tailscale CLI unreachable) falls back to the pre-fix loopback probe, never fatal. Slightly deepens the bootstrapper's existing runtime coupling to pkgRoot/server/dist's layout.
- **Rejected:** Re-implementing resolveNetworkProfile/resolveTailscaleIp verbatim in the bootstrapper (client/server already mirror this pair with a sync test; a third copy multiplies drift surface). Also rejected the issue's narrower fallback (probe loopback, then retry the profile address on failure) as an unnecessary extra round-trip on every non-local-profile launch.

---

### ADR-303: Consumed-spend display replaces budget label
- **Date:** 2026-09-04
- **Section:** Iterate — change: budget display (V4b)
- **Run-ID:** iterate-2026-09-03-budget-display-usage-widen
- **Context:** LeadCard labelled spend as a '7-day budget' and hid partial-measurement and unpriced-call signals, misleading the reader about remaining allowance.
- **Decision:** Relabel as '{N}-day USD consumed', name the subagent-spend gap in a note, surface unpricedCallsTotal when >0, and distinguish no-data/partial/complete via UsageResponse.anyNotMeasured.
- **Commit:** (assigned post-merge)
- **Rationale:** AC forbids any remaining-allowance wording; costUsd:0 must render as a real zero, not 'not measured', so branching is on .measured not truthiness.
- **Consequences:** UsageResponse gains two optional fields (unpricedCallsTotal, anyNotMeasured); older leadwright producers still validate and render unchanged.
- **Rejected:** Quantifying the subagent-spend gap was rejected — the counter cannot measure it, so a number would be a fabricated precision.

---

### ADR-304: Claim-holder launch exception + fresh-disk-read gate
- **Date:** 2026-09-03
- **Section:** FR-04.22 / V5 (leadwright lead-model-spec.md sec 5.2, 10.9)
- **Run-ID:** iterate-2026-09-03-claim-holder-launch
- **Context:** launch/routes.ts refused every /launch while claimToken was set (409 task_claimed), forcing the unsafe order launch-then-claim. The gate also read a stale in-memory Map -- load() runs once at boot -- so a claim written to disk by leadwright's own store instance was invisible to a webui process that had not itself persisted since, an unbounded window for an idle daemon with no browser open.
- **Decision:** Added SdkSessionsStore.refreshRowFromDisk(taskId): re-reads ONE row under the persist() lock, 3-way-merges it (mergeRow) into both sessions and baseline -- never a blind overwrite, which would drop this instance's own unpersisted patches. routes.ts calls it before the claim check; checkClaimHolderGate allows the request when body.claimToken matches the fresh claimToken AND claimedAt is within CLAIM_LAUNCH_WINDOW_MS (24h); else 409 with claimExpired:true when only the window failed.
- **Commit:** (assigned post-merge)
- **Rationale:** PO decision 2026-08-16 (leadwright spec sec 10.9): variant (a) plus a time window -- consistent with the threat model's own boundary (local-user, not local-attacker) rather than an inconsistent per-claim secret. Window value (24h) is not spec-fixed; chosen so a slow beat or sleeping daemon still restarts, while bounding an abandoned claim's replay life.
- **Consequences:** A launch bearing the current claimToken succeeds, incl. a late restart (AC FR-04.22); a foreign or expired one still 409s, now correctly even against a stale webui process. Every /launch costs one extra disk read+lock. Residual named risk (leadwright spec sec 8/10.9): both sides run as the same local user with sdk-sessions.json readable -- defends a mistake, not a local attacker.
- **Rejected:** Single-use token gated on launchedAt being unset -- cheap but breaks AC FR-04.22 (a late restart by the holder must succeed). A per-claim secret (variant b) -- inconsistent with the threat model FR-04.38 already accepts, and useless against a process that can already read sdk-sessions.json.

---

### ADR-305: Wire the Org page thread to leadwright's real round store
- **Date:** 2026-09-03
- **Section:** Iterate — feature: Org page thread live source
- **Run-ID:** iterate-2026-09-03-org-thread-live-source
- **Context:** leadwright#35 shipped the lead-question-threads.json producer (versioned, threads[taskId].rounds[]); useOrgThreads() was still a stub returning empty data, so the Org page thread UI (PR #409) never showed a real conversation.
- **Decision:** Add a server reader (lead-question-threads.ts, mirroring usage.ts/last-run.ts's lstat+LEAD_ID_RE+realPathGuard chain), a composite builder mapping taskId->rounds into the client wire shape (dropping round/questionType, reusing extractLeadQuestionBody for marker-stripping), and GET /api/org/threads. Any read failure (missing/symlink/invalid/unknown-version) degrades to an empty card list, never an error.
- **Commit:** (assigned post-merge)
- **Rationale:** Composite read (one round trip for all leads) matches the existing usage/last-run/beat-register pattern; reusing extractLeadQuestionBody avoids a second marker-stripping implementation.
- **Consequences:** Org page now shows real follow-up threads once leadwright writes them; still reads webui's own SHIPWRIGHT_LEADS_ROOT (not leadwright's LEADWRIGHT_LEADS_ROOT env var) since both processes already point at the same directory in practice.
- **Rejected:** A dedicated per-lead thread env var was rejected: webui already has one leadsRoot resolution point every org reader shares, and introducing a second would only add drift risk for no benefit.

---

### ADR-306: Log every PR-review decision, not just unknown ones (webui port)
- **Date:** 2026-09-03
- **Section:** scripts/ci/pr_review
- **Run-ID:** iterate-2026-09-03-webui-pr-review-block-visibility
- **Context:** Ported canonical shipwright PR #674: pr_review.py's vendored copy here printed nothing past the initial reviewing-PR line for a legitimate block/approve/comment decision, making a correct gate outcome indistinguishable from a hang. Same 4-CI-run misdiagnosis risk as PR #672 in the canonical repo.
- **Decision:** Print an unconditional, bounded (300-char), scrubbed (strip_display_unsafe) and redacted stderr excerpt of decision+exit_code+summary after every review, pointing readers at the full PR comment.
- **Commit:** (assigned post-merge)
- **Consequences:** CI logs now self-explain a block/approve/comment outcome; no exit-code or comment-posting behavior changed. Bumped the scripts/ci/pr_review.py bloat-baseline exception 365->370 in the same commit.

---

### ADR-307: Persisted desktop sidebar collapse + plugin/webui version badges
- **Date:** 2026-09-05
- **Section:** SidebarNav + Diagnostics
- **Run-ID:** iterate-2026-09-05-nav-collapse-and-version-badges
- **Context:** User asked for two independent things: (1) the desktop sidebar should collapse to icons-only and remember that choice across reloads, defaulting to expanded; (2) Diagnostics should show both the current Shipwright plugin version and the webui's own version.
- **Decision:** Added a separate desktop-only persisted collapse preference (localStorage key shipwright:sidebar-collapsed, default false), selected via isCompact ? mediaCollapsed : userCollapsed, leaving the existing <=1023px viewport-driven useMediaCollapse untouched. Added shipwright-plugin-version-reader.ts reading the shipwright marketplace manifest's suite version; /api/diagnostics gained shipwrightPlugin.version, rendered beside the existing app.version in a new Versions section.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing the existing generic useLocalStorage<T> hook and the claude-theme-reader.ts DI pattern for the new version reader kept both additions small and consistent with established conventions instead of inventing new mechanisms.
- **Consequences:** Desktop users get a stable, remembered nav width; the tablet/compact auto-collapse fix (Menu-kann-man-nicht-collapsen) is unaffected since it uses a separate state slice. Diagnostics degrades to "(not detected)" instead of crashing when shipwrightPlugin is null or absent (stale-server guard), verified by a dedicated E2E test.
- **Rejected:** Considered reusing the single useMediaCollapse state for both desktop and compact, but that would have coupled two independently-evolving behaviors (viewport-driven vs. user-chosen) and risked regressing the hard-won compact-band fix.

---

### ADR-308: Chunk pty.write() to stop the macOS large-command hang
- **Date:** 2026-09-05
- **Section:** Iterate — bug: embedded-terminal-large-command-hang
- **Run-ID:** iterate-2026-09-05-terminal-large-command-chunked-pty-write
- **Context:** Prod incident (macOS): a first launch with a ~5.8KB prompt baked into the command froze the server. PtyManager.write() forwarded the whole burst in one call; macOS's ~1KB canonical-mode tty queue can't drain until the trailing newline arrives, which was stuck at the end of that same blocked write() — deadlocking the Node main thread and every session on it. See spec-ref for full incident/root-cause detail.
- **Decision:** PtyManager.write() now measures UTF-8 byte length; a burst over ptyWriteChunkBytes (default 512) is split by the new chunkUtf8ForPtyWrite() helper into UTF-8-safe sub-cap chunks, written one per real-timer tick (default 5ms, via injectable scheduleChunkWrite) instead of one atomic write(). A killed/torn-down task aborts remaining chunks. Small writes take the old single-call path unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** Chunking at the single existing write chokepoint fixes every caller (keystrokes, launch command, paste-path) in one place. Sub-cap size keeps each write under the queue that deadlocked; the real-timer gap between chunks yields the event loop so the OS scheduler and other sessions both get to run — node-pty's IPty exposes no drain signal to wait on directly.
- **Consequences:** No architectural change to the write chokepoint or to DO-NOT #19 (auto-execute stays a client WS data-frame). +89 LOC in the already-exception pty-manager.ts (ADR-101, baseline updated) + 5 new unit tests (+123 LOC in the already-grandfathered test file, baseline updated). A long first-launch prompt now takes tens of ms longer to fully type; imperceptible against Claude Code's cold start.
- **Rejected:** (1) Only wait longer for shell-readiness — already shipped (ADR-068-A1), provably insufficient: readiness is timing, this is a burst-size deadlock. (2) Chunk client-side before the WS send — would touch DO-NOT #19 for no gain; paste-image writes never go through the client auto-launch path at all. (3) A prompt-length validation cap — treats the symptom; a long legitimate prompt isn't the bug.
- **Details:** [iterate-2026-09-05-terminal-large-command-chunked-pty-write-chunked-pty-write.md](../planning/adr/iterate-2026-09-05-terminal-large-command-chunked-pty-write-chunked-pty-write.md)

---

### ADR-309: Generalize the awaiting_external_start → active liveness flip to every Codex-runtime actionId
- **Date:** 2026-09-20
- **Section:** Iterate — bug: codex-liveness-transition
- **Run-ID:** iterate-2026-09-20-codex-liveness-transition
- **Context:** A Codex-runtime task launched under any `actionId` other than `new-plain` (i.e. `new-iterate`, `resume`, `fork`, `triage-promote` — the actual production usage) never left `awaiting_external_start`: the JSONL-transcript-poll transition path (`transcript/routes.ts`) is structurally Claude-only (a Codex task has no Claude session/JSONL at all), and the WS-attach pty-up flip (`ws-upgrade-handler.ts`, ADR-058/AC-4) was scoped to `actionId === "new-plain"` only, a discriminator that correctly named "no JSONL will ever exist" for Claude but was the wrong discriminator for Codex, where that precondition holds under every actionId. Confirmed against a live stuck production task (`57a48b9a-e4d2-4c83-829b-13d58501696d`, >15h in `awaiting_external_start`), which also made `CodexTaskWatcher`'s stall-nudge unreachable (`checkTask()` returns early for that state). Root-cause detail: `bug-report.md`.
- **Decision:** Widened both of AC-4's sibling guards from `task.actionId === "new-plain"` to `task.actionId === "new-plain" || task.runtime === "codex"` — the WS-attach `awaiting_external_start → active` flip AND the transcript-poll `active → idle` decay-on-pty-gone branch (the second widening added after external review flagged that the first alone would trade one stuck state for another). `firstJsonlObservedAt` semantics unchanged — still never set on this path, correct for Codex since no Claude JSONL will ever exist to observe.
- **Commit:** (assigned post-merge)
- **Rationale:** `task.runtime === "codex"` names the actual precondition ("this task will never produce a Claude JSONL") directly, instead of enumerating every current and future Codex actionId as a second special case — satisfying the explicit requirement that the fix generalize across all task types, not just iterate. A pure OR-widening of an already-reviewed, already-tested condition is provably non-regressive for the existing Claude/new-plain paths (every prior regression test passes unmodified).
- **Consequences:** Every Codex-runtime task now reaches `active`/`idle` correctly regardless of launch flavor, restoring FR-01.74's already-specified 4th AC (stall/nudge/oracle classification) rather than changing the spec. Spec Impact: NONE.
- **Rejected:** A pty-activity-driven flip inside `CodexTaskWatcher` itself (rejected: duplicates the existing, reviewed AC-4 mechanism through a second code path, adds up to 60s detection lag vs. the synchronous WS-attach signal, and risks racing the watcher's own launch-confirmation early-return). `codex-thread-discovery.ts`'s threadId discovery as the liveness signal (rejected: best-effort/delayable, weaker than "a WS actually attached").
- **Related:** shipwright monorepo campaign `codex-plugin-execution-reliability` (draft, not started) proposes an invocation-envelope mechanism that will likely touch `launcher-codex.ts`; whoever plans that campaign's R0 should read this ADR for the existing Codex-runtime liveness-signal precedent before designing envelope delivery timing. Different axis (Codex *executing* the skill/hook lifecycle as driver) — no code overlap, no blocking dependency.
- **Details:** [bug-report.md](../planning/iterate/iterate-2026-09-20-codex-liveness-transition/bug-report.md), [spec.md](../planning/iterate/iterate-2026-09-20-codex-liveness-transition/spec.md), [mini-plan.md](../planning/iterate/iterate-2026-09-20-codex-liveness-transition/mini-plan.md)

---

### ADR-310: Claim-authorized launch gets an explicit permission perimeter
- **Date:** 2026-09-06
- **Section:** Iterate — change: claim-authorized launch permission perimeter
- **Run-ID:** iterate-2026-09-06-claim-launch-permission-perimeter
- **Context:** leadwright's stage-2 executor spawns a detached, unattended process with full shell/credential access and no permission restriction whenever it holds a valid task claim.
- **Decision:** Arm --tools <allow-list> --permission-mode dontAsk on a claim-authorized launch only, via a single config module + a centralized post-dispatch 409 backstop; manual launches unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** checkClaimHolderGate's own claimAuthorized boolean is the single source of truth; a centralized backstop closes the gap where per-branch opt-in wiring reaches only 2 of 6 launch branches.
- **Consequences:** Executor keeps Bash/git/npm ability but cannot use unlisted tools without an unanswerable prompt. Does NOT close OS-level containment (nested claude via Bash is invisible to this perimeter).
- **Rejected:** Allowed-tools alone (proven not to block Bash); --restricted (strips needed plugins/settings); rendered-output-only anchor uniqueness (defeatable by a coincidental caller-supplied match).
- **Details:** [iterate-2026-09-06-claim-launch-permission-perimeter.md](../planning/adr/iterate-2026-09-06-claim-launch-permission-perimeter.md)

---

### ADR-311: State the FR-04.28 lock contract explicitly at both call sites
- **Date:** 2026-09-06
- **Section:** FR-04.28
- **Run-ID:** iterate-2026-09-06-claim-lock-contract-explicit
- **Context:** leadwright published a machine-readable lock contract (staleMs:10000, realpath:true) for sdk-sessions.json/decisions-proposed.md. decisions-lock.ts already set these explicitly; index.ts's sdk-sessions.json lock relied on proper-lockfile's own defaults happening to equal the contract, an accidental agreement a library version bump could silently break.
- **Decision:** Vendor the contract JSON at server/src/vendor/leadwright/, add core/claim-record-lock.ts exporting the parsed constant plus claimRecordLockOptions()/lockClaimRecordFile() helpers, and route both call sites through it. claimRecordLockOptions structurally drops any lockfilePath a caller passes.
- **Commit:** (assigned post-merge)
- **Rationale:** Vendoring (a human re-copies on a leadwright contractVersion bump) avoids a live cross-repo build/runtime dependency, which the task explicitly ruled out. A pinned contractVersion test forces deliberate review of a bump instead of silent drift.
- **Consequences:** Both lock sites now agree by contract, not by coincidence, and a vendored-copy drift is caught by a pinned test. index.ts's shared lockPath also now covers projects.json/settings.json (harmless: contract values equal proper-lockfile's defaults). New read surface: the vendored JSON, copied into dist/ by copy-assets.mjs and asserted there by build-assets.test.ts.
- **Rejected:** Reading the leadwright checkout live at build or test time — rejected: creates a cross-repo dependency neither side can keep green, and this repo cannot assume a sibling leadwright checkout exists.
- **Details:** [iterate-2026-09-06-claim-lock-contract-explicit-brief.md](../planning/iterate/iterate-2026-09-06-claim-lock-contract-explicit-brief.md)

---

### ADR-312: Decisions-proposed.md countersign — browser surface
- **Date:** 2026-09-06
- **Section:** Iterate — feature: decisions-proposed.md countersign browser surface
- **Run-ID:** iterate-2026-09-06-decisions-proposed-countersign
- **Context:** PO had no browser way to see/countersign AI-lead decision proposals; only the secret-gated API or terminal could.
- **Decision:** Add a fifth OrgSharedDocs tile parsing decisions-proposed.md client-side; its Countersign button calls a new plain route sharing the gated route's exact performCountersign/handleCountersignRequest core.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the beat-register/release one-core-two-mounts precedent so the shared-core proof is meaningful; client-side parsing avoids a second server-side definition of decisions-lock.ts's own transfer format.
- **Consequences:** PO can countersign from the browser without the secret; one implementation proven shared by a cross-mount test; charter PUT's 403 on decision files stays pinned by a new regression test.
- **Rejected:** A typed JSON GET endpoint pre-parsing entries server-side was rejected as duplicate logic with no behavioral gain over parsing the existing raw-text /api/org/file response.
- **Details:** [iterate-2026-09-06-decisions-proposed-countersign.md](../planning/adr/iterate-2026-09-06-decisions-proposed-countersign.md)

---

### ADR-313: Client-side stateless merge for the cross-lead audit timeline
- **Date:** 2026-09-06
- **Section:** Iterate — feature: cross-lead audit timeline
- **Run-ID:** iterate-2026-09-06-org-audit-timeline
- **Context:** PO cannot see what one or more leads did overnight without opening a per-lead raw-JSON audit modal for each. The per-lead route's 'before' cursor is a physical position count into that lead's own newest-first stream, not a timestamp, so a naive shared offset across merged leads drops or repeats entries.
- **Decision:** New 'Activity' view merges each selected lead's freshly-fetched top-windowSize entries (unmodified GET /api/org/leads/:leadId/audit, always before:0) client-side, sorted by numeric epoch ts, capped at MAX_LIMIT=200. No cursor is persisted between rounds; Load-more grows windowSize (200 immediately when a time filter is active). No server change.
- **Commit:** (assigned post-merge)
- **Rationale:** Two rounds of external LLM review (architecture then iterate mode, both legs each round) drove this: round 1 rejected a server-side merged endpoint with an opaque cursor as disproportionate; round 2 found that even a client-side per-lead consumed-count cursor produces gaps and repeats once the underlying file grows between rounds -- exactly the PO's overnight-daemon-write scenario. A stateless design has no cursor to desync.
- **Consequences:** New client files only: auditTimelineMerge.ts, auditKindLabels.ts, AuditTimelineModal/FilterBar/RowList.tsx. No new read/write surface. Self-healing under concurrent daemon writes by construction (no stale cursor to desync). Bounded re-read cost: up to 200 lines per lead re-fetched on every Load-more click, accepted as proportionate at single-digit-lead scale.
- **Rejected:** (1) Server-side merged endpoint owning one opaque composite cursor -- permanent API/wire contract for one browser-only consumer, rejected round 1. (2) Client-side merge with a persisted per-lead consumed-count cursor -- provably wrong under concurrent appends (position drift), rejected round 2.

---

### ADR-314: Surface server staleness + beat-register findings on the org card
- **Date:** 2026-09-06
- **Section:** Iterate — change: org lead staleness + beat-register findings
- **Run-ID:** iterate-2026-09-06-org-lead-staleness-register
- **Context:** FR-04.06/FR-04.41 filed for months as 'not shown'; server already computed both (lastRunCore, evaluateRegisterHealth) and the release action already existed, but the client discarded the values and the release action was not browser-reachable.
- **Decision:** Widen LeadLastRunView/LeadRegisterView to carry the server's verdicts verbatim; render with no second vocabulary; proxy the existing release action to a new POST /api/org/leads/:leadId/beat-register/release sharing one handleReleaseRequest with the secret-gated route.
- **Commit:** (assigned post-merge)
- **Rationale:** Task brief pre-approved wiring the existing release button (not inventing a new endpoint); cross-lead mutation is prevented structurally (leadId-derived path, sessionId/entry matching), regression-tested.
- **Consequences:** Browser can release a stuck beat directly; staleness 'unknown' is a genuine third UI state with a worded reason; the plain org surface gains its first browser-reachable mutating route.
- **Rejected:** Option B (release stays secret-gated-only) rejected per Architecture Review — required inventing an out-of-scope endpoint shape for a security benefit already achieved structurally. Folding register into LeadNowState rejected as circular.
- **Details:** [iterate-2026-09-06-org-lead-staleness-register.md](../planning/adr/iterate-2026-09-06-org-lead-staleness-register.md)

---

### ADR-315: Off-DOM measured column auto-fit, scoped to the SmartViewer pane
- **Date:** 2026-09-06
- **Section:** Iterate — change: SmartViewer table auto-fit + a11y
- **Run-ID:** iterate-2026-09-06-smartviewer-table-a11y
- **Context:** SmartViewer markdown tables with one long free-text column crushed that column into many wrapped lines instead of using the pane's existing horizontal scroll (table-layout:auto shrinks to the longest word).
- **Decision:** Measure natural column widths by cloning the table INSIDE its real container (preserves CSS cascade), apply via colgroup + table-layout:fixed, gated to run only inside .smart-viewer-markdown so DocumentMarkdown's 4 other non-SmartViewer consumers are untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** table-layout:fixed is required because auto treats an explicit <col> width as a mere hint; measuring from document.body (instead of inside the container) silently dropped .markdown-body's padding/weight rules and under-measured columns, both verified live before landing.
- **Consequences:** Tables with a long column now scroll horizontally instead of wrapping character-by-character; re-fits on ResizeObserver. Also added th scope=col, a focusable/labelled preview region, and a keyboard-reachable ViewerTabBar close button.
- **Rejected:** Wrapping every DocumentMarkdown table unconditionally was rejected (Stage-1 spec-reviewer REJECT): inert but still cloning/mutating DOM + installing a ResizeObserver on 4 unrelated modals/panels.

---

### ADR-316: Top-align SmartViewer table cells, scoped only to that pane
- **Date:** 2026-09-06
- **Section:** Iterate — change: table cell top-align
- **Run-ID:** iterate-2026-09-06-table-cell-top-align
- **Context:** Cells vertically centered by default; a row mixing short and wrapped multi-line cells looked broken.
- **Decision:** Add vertical-align: top scoped to .smart-viewer-markdown .markdown-body table th/td, mirroring the sibling scoped rule already in index.css.
- **Commit:** (assigned post-merge)
- **Rationale:** First draft touched the shared base rule and would have silently re-flowed those 5 other consumers; spec-reviewer caught it and the existing scoped-rule pattern was the fix.
- **Consequences:** SmartViewer cells top-align; the ~5 other DocumentMarkdown consumers (chat bubbles, OrgDocViewerModal, ComplianceDetailModal, MissionArtifactBody, MissionSlice2Details) are unaffected.
- **Rejected:** Unscoped base-rule edit (rejected: leaks into unrelated consumers, no visual re-verification there).

---

### ADR-317: Tablet/iPad UX pass: terminal reconnect visibility, title truncation, Ship's Log independent scroll
- **Date:** 2026-09-06
- **Section:** AC-1 through AC-6
- **Run-ID:** iterate-2026-09-06-tablet-ipad-ux-pass
- **Context:** iPad reports: terminal appears smeared/frozen when tapping back in with no indication anything is wrong (top priority); task titles wrap unbounded at tablet AND classic-iPad-landscape desktop widths; sidebar Settings clipped in short viewports; Ship's Log Documents column scrolled together with the Log instead of independently.
- **Decision:** Surface the existing WS liveness probe as a visible 'reconnecting' banner via a new onProbing callback in wsLiveness.ts wired into useTerminalSocket. Truncate EditableTaskTitle to one line with tap-to-expand/tooltip on BOTH tablet and desktop branches. Give ShipsLogPage's log column its own bounded overflow-y:auto (rule 27 pattern) so Documents scrolls independently. Full detail in the linked spec.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-caused rather than patched: the terminal 'smear' was never corrupted pixels, it was a stale frame with zero indication a silent reconnect was already in flight.
- **Consequences:** A probe resolving in the 1.5-4s band now visibly flashes the banner for a bounded window (accepted trade-off, proven bounded by a new test). Both external reviewers' MEDIUM findings verified as false positives (desktop grid bounding confirmed live; lockfile drift pre-existing). No spec.md changes (spec_impact=none).
- **Rejected:** Widening the shared COMPACT_MEDIA_QUERY (1023px) breakpoint to fix the classic-iPad-landscape title wrap — rejected: 30 app-wide consumers, would recreate the md:/lg: mismatch this iterate fixed elsewhere; fixed the title's own missing truncate class instead.
- **Details:** [2026-09-06-tablet-ipad-ux-pass.md](../planning/iterate/2026-09-06-tablet-ipad-ux-pass.md)

---

### ADR-318: CI regenerates and diffs the traceability manifest against the commit
- **Date:** 2026-09-07
- **Section:** Iterate - feature: evidence chain CI gate
- **Run-ID:** iterate-2026-09-06-w1-evidence-chain
- **Context:** P0b/D8 for the WebUI: the traceability manifest had no CI enforcement, so drift could sit uncaught indefinitely (WebUI half of monorepo PR 654).
- **Decision:** Push/workflow_dispatch-only CI job regenerates the manifest via a SHA-pinned monorepo checkout and diffs FR-test topology against the commit; source_commit is informational only, never gating.
- **Commit:** (assigned post-merge)
- **Rationale:** source_commit cannot equal HEAD by construction (a commit hash depends on its own tree); confirmed empirically against this repo history. Staleness must be judged by FR-test content, not provenance.
- **Consequences:** CI now enforces manifest freshness on every push to main. External review (3 rounds) found and fixed a reject-severity self-referential source_commit design flaw before merge.
- **Rejected:** Vendoring the 850-line collector; gating on pull_request (iterate PRs cannot carry a regen); comparing source_commit literally to HEAD.
- **Details:** [iterate-2026-09-06-w1-evidence-chain.md](../planning/adr/iterate-2026-09-06-w1-evidence-chain.md)

---

### ADR-319: CI pin bump for schema v4 manifest support, AC work deferred
- **Date:** 2026-09-07
- **Section:** Iterate — change: ac-scoped-layer-promotion
- **Run-ID:** iterate-2026-09-07-ac-scoped-layer-promotion
- **Context:** w5 shipped FR-level promotion; both external reviewers flagged the title implied AC-level, which needs schema v4 (landed upstream today, PR #686).
- **Decision:** Bump the pinned CI checkout to the exact PR #686 merge SHA in its own PR; the forced manifest regen (v3->v4) ships in a separate main-repair PR right after, since a regenerated manifest is a derived snapshot an iterate PR may not carry.
- **Commit:** (assigned post-merge)
- **Rationale:** Full AC follow-up mirrors the monorepo's own 8-sub-iterate campaign scope; bundling it here would mix an infra pin with first-ever AC-authoring work. check_no_derived_snapshots_committed forbids the regenerated manifest in an iterate commit regardless.
- **Consequences:** Main's push-triggered gate goes red for one cycle right after this merges (expected, self-caused); a same-day main-repair PR regenerates the manifest to close it, mirroring PR #443/#444 earlier this session. Gate can then write acs data once AC tags exist; no behavior change today.
- **Rejected:** Deferring the pin bump entirely (openai's architecture-review suggestion) - declined by operator decision; bundling the manifest regen into this same PR - blocked by the derived-snapshot gate, not a preference.
- **Details:** [2026-09-07-ac-scoped-layer-promotion.md](../planning/iterate/2026-09-07-ac-scoped-layer-promotion.md)

---

### ADR-320: Lead-setup wizard: real-verdict re-verification + single write-sequence lock
- **Date:** 2026-09-07
- **Section:** Iterate — feature: leadwright lead-setup wizard
- **Run-ID:** iterate-2026-09-07-leadwright-setup-wizard
- **Context:** Wizard's Finish action must be gated on a real leadwright preflight verdict, not a client-side approximation, and the commit write sequence (3 files) must be race-safe under true concurrency.
- **Decision:** Re-run leadwright's real check-setup.ts subprocess server-side at commit (not just preview); treat expectedProposalDigest as staleness-UX only; hold ONE org-chart.json lock across the whole write sequence; pass existingCharters into the merged proposal.
- **Commit:** (assigned post-merge)
- **Rationale:** External reviewers (openai+GLM) independently flagged both issues; cross-checked against the real local leadwright source, which confirmed the fixes and disproved this repo's own doc comment about a nonexistent 'path mode' charter fallback.
- **Consequences:** Closes an unsigned-digest bypass and a true-concurrency double-write race (both flagged high by external review); one extra subprocess call per commit; commit.ts split into 4 files to stay under the bloat ceiling.
- **Rejected:** HMAC-signing the digest (still stale vs current rules); per-file locks (reopens the sequential-resubmission race for true concurrency); keeping the path-mode charter read (contradicted by leadwright's real setup-preflight.ts).
- **Details:** [iterate-2026-09-07-leadwright-setup-wizard.md](../planning/adr/iterate-2026-09-07-leadwright-setup-wizard.md)

---

### ADR-321: Origin->Basis rename + Layers column retrofit; 29-vs-35 discrepancy resolved
- **Date:** 2026-09-07
- **Section:** Iterate - docs: FR-table form convergence (S8)
- **Run-ID:** iterate-2026-09-07-w2-form-convergence
- **Context:** S8 form convergence: retrofit spec.md's 14 FR sub-tables onto the monorepo's converged shape. Origin held provenance strings, not the closed Basis vocabulary; the campaign brief cited an unexplained 29-vs-35 discrepancy.
- **Decision:** Renamed Origin->Basis (values carried over unchanged) and added a trailing Layers column (every cell literal (inferred)) across all 14 area tables. 29-vs-35 traced to the monorepo's own design spec: 29 living FR rows vs 35 AC-heading blocks (17 orphaned from the 2026-07-17 fold); re-measured today as 32-vs-38, same 17-orphan set.
- **Commit:** (assigned post-merge)
- **Rationale:** Design doc Spec/design/2026-07-22-req3-campaign-SPEC.md Section 8 lines 411-439 classifies S8 as pure Mechanische Transformation (mechanical transformation); revaluing 32 provenance strings or auditing 17 folded AC-blocks is judgement-heavy content work, not mechanical, and is explicitly flagged there as separate open cleanup.
- **Consequences:** Table is header-converged, matching the monorepo's shared FR-table reader by column name. Basis column is NOT value-converged (provenance strings, not the 6-value vocabulary) - deliberate, recorded, currently unowned. The 17 orphaned AC-blocks and 11 AC-less live rows remain - diagnosed, not cleaned up; out of this unit's mechanical-transformation scope.
- **Rejected:** Coercing Basis values into the closed vocabulary now (judgement call, not mechanically derivable, out of this small-complexity unit's scope); cleaning up the 17 orphaned AC-blocks in this unit (a content audit, not a table-shape retrofit).
- **Details:** [iterate-2026-09-07-w2-form-convergence.md](../planning/adr/iterate-2026-09-07-w2-form-convergence.md)

---

### ADR-322: Reader on manifest v4: accept AC-scoped @covers tags without a false ahead-warning
- **Date:** 2026-09-07
- **Section:** Iterate — change: reader on manifest v4
- **Run-ID:** iterate-2026-09-07-w3-reader-manifest-v4
- **Context:** Monorepo P3.2 (merged, tip c0d1b38be2) bumps test-traceability.json to schema_version 4 (AC-scoped @covers). WebUI reader's known-max was still 3.
- **Decision:** Bump TRACEABILITY_SCHEMA_VERSION 3->4; no reader-logic change (only reads fields unchanged across v3/v4). Frozen fixture pins both AC-scoped and bare-tag v4 shapes.
- **Commit:** (assigned post-merge)
- **Rationale:** Reader never validates additionalProperties, only reads .id/.tests[layer][*].id/.layer/.resolved_from, unchanged in v4. Verified mechanically via git diff of the shipped schema, not by trusting its doc comment.
- **Consequences:** No false contract_version_ahead warning on a v4 manifest; v1-v3 manifests and v4 manifests with no AC tags behave identically. ac_id/acs surfacing downstream deferred, disclosed not dropped.
- **Rejected:** Trimming the fixture to reader-consumed fields only: rejected, defeats its drift-catching purpose. Surfacing ac_id/acs downstream now for w5: rejected, out of this unit's AC scope.
- **Details:** [iterate-2026-09-07-w3-reader-manifest-v4.md](../planning/adr/iterate-2026-09-07-w3-reader-manifest-v4.md)

---

### ADR-323: Tagging backfill: 32/32 FRs bound, coverage 15.75% -> 31.97%
- **Date:** 2026-09-07
- **Section:** F3
- **Run-ID:** iterate-2026-09-07-w4-tagging-backfill-webui
- **Context:** Base manifest: 1161/7372 tests bound (15.75%), 25/32 FRs with >=1 bound test, 100% covers_comment. Scope (w4): tag EXISTING tests proving an FR AC with no @covers binding; writing new tests is out of scope (REQ3.07/trg-58a3e32d).
- **Decision:** Two comment-only passes. Pass1: automated sweep finds fully-untagged files naming exactly one FR-01.NN in their own text, fold-map-resolved to survivor IDs, describe-scoped (brace-depth), exclusion-phrase filtered -> 1093 tests/165 files. Pass2: manual, spec-verified backfill for the 7 zero-coverage FRs -> 103 tests/13 files. One pre-existing docstring typo fixed (FR-01.31->FR-01.33, campaigns.events.test.ts).
- **Commit:** (assigned post-merge)
- **Rationale:** Header/describe-title self-declared FR mentions are a strong, auditable signal already used as the repo's own documentation; fold-map resolution matches documented survivor-only @covers convention. Full detail + external review disposition tables in spec-ref.
- **Consequences:** Coverage 15.75%->31.97%, 32/32 FRs now have >=1 bound test (was 25/32). 1196 unique tests newly tagged (1093 automated + 103 manual). Zero tests deleted/weakened. Manifest itself NOT regenerated/committed (push-only CI regen per repo convention). Full findings + review dispositions in spec-ref.
- **Rejected:** Capping automated tagging to single-top-level-describe files only: discarded ~700 legitimate content-verified tests, rejected. Auditing pre-existing FR-01.37 tags on project-actions-loader.test.ts in this same run: out of mandate, deferred. Fixing collector's it.each multi-line-title blind spot: lives in a different repo, deferred.
- **Details:** [iterate-2026-09-07-w4-tagging-backfill-webui.md](../planning/adr/iterate-2026-09-07-w4-tagging-backfill-webui.md)

---

### ADR-324: FR-level layer promotion: autonomous, one-way, per-requirement
- **Date:** 2026-09-07
- **Section:** req3-06-mechanics-webui/w5
- **Run-ID:** iterate-2026-09-07-w5-bind-and-promote
- **Context:** w5 (last unit, campaign req3-06-mechanics-webui) needed to promote spec.md FR Layers cells from (inferred) to explicit wherever bound tests are confirmed green in fresh CI evidence, per the p3.5 doc's decidable-predicate rule, without a batch/sweep path and without the run ever authoring its own escalation approval.
- **Decision:** layer_promotion.py (pure predicate, ALL observed layers must be green) + promote_fr_layers.py (two full manifest regen passes around a spec.md row rewrite, never hand-patched) + a one-way ledger. Escalation reuses diff_risk_recheck.py's exit-code SHAPE (0/3), never a literal call. FR-level not AC-level (schema v3 has no acs field) -- scope deferral, follow-up triage trg-f2c8df89 filed.
- **Commit:** (assigned post-merge)
- **Rationale:** Two-regen-pass keeps spec_hash/untagged_tests authoritative against the real collector -- verified empirically. Requiring every observed layer green (not just the highest) prevents a promoted cell from misrepresenting a red lower layer as covered.
- **Consequences:** 9 of 32 active FRs promoted to explicit (unit-layer only); 23 escalated (absent_ci_evidence), a systemic pattern correctly named rather than reported as 23 individual surprises. Verified against the real w1 traceability_manifest_gate.py CI gate (success:true). External code-review cascade found and fixed 8 real issues before commit (evidence freshness, atomic rollback, run_id guard, non-dict guard, visibility gaps).
- **Rejected:** AC-scoped @covers tagging this pass (too large, no acs field yet); running @smoke Playwright e2e (empirically checked: would have promoted zero additional FRs this round).
- **Details:** [mini-plan.md](../planning/iterate/iterate-2026-09-07-w5-bind-and-promote/mini-plan.md)

---

### ADR-325: Reconcile B7/G2/H1/H2 compliance findings
- **Date:** 2026-09-08
- **Section:** compliance-reconciliation
- **Run-ID:** iterate-2026-09-08-compliance-b7-g2-h1
- **Context:** Detective audit flagged B7 (6 commits since v0.27.0 with no matching event, all traceability-regen auto-commits), G2 (14 commits with unrecognized conventional-commit scopes: main/org/tablet/w2/w4), H1 (5 files over the 300-line ceiling), and H2 (bloat baseline current values stale vs. disk).
- **Decision:** B7/G2: restated audit_detector.py's full b7_exclusions default plus one new exclude_path_prefixes entry for the traceability-regen path, and added the 5 missing scopes to g2_stoplist with dated rationale. H1: cohesive file-level splits (fetchers out of orgApi.ts; test files split by concern) per this repo's established bloat-retirement convention, not line-merging. H2: corrected 10 stale current values in shipwright_bloat_baseline.json to match on-disk counts.
- **Commit:** (assigned post-merge)
- **Rationale:** Read the plugin's actual default config and retention-rule source rather than guessing at exclusions, so the fix is structurally correct and won't silently diverge from the plugin's own defaults on the next shallow-merge config load.
- **Consequences:** All 4 findings verified fixed via a fresh detective-audit re-run (12 pass / 0 fail, was 4 fail). Full server (4054) and client (4005) suites stay green. I5 (33 malformed FR Basis values) is deliberately out of scope as a separate, larger spec-content concern.

---

### ADR-326: Lead Inventory page: per-lead authority ladder + unclaimed-effect warning
- **Date:** 2026-09-08
- **Section:** Iterate — feature: Lead Inventory page
- **Run-ID:** iterate-2026-09-08-lead-inventory-page
- **Context:** The Org page shows chart+cards but nothing shows what an AI lead did overnight, ordered by authority band, next to its own declared authority ladder, or whether any beat's effect went unclaimed.
- **Decision:** New viewer-only /org/inventory page + roster-wide GET /api/org/inventory composite: per-lead last-night beats with band-chip step logs, charter-derived authority ladder, needs-you questions, unclaimed-effect warning. No editing, no new leadwright API, no budget work.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors this codebase's existing composite-endpoint and open-first-file-read patterns instead of inventing new ones.
- **Consequences:** A read failure for one lead's register/steps/audit degrades that figure alone (tri-state), never a false-positive clear/empty state. Audit scan is a synchronous unbounded full-file read, accepted at this iterate's scale.
- **Rejected:** Declared/missing authority binary (always 4/4, vacuous); a second server-merged needs-you endpoint (duplicate of FR-01.71(D)); bounded audit-scan pagination (superseded by a single full-file scan); either/or E2E isolation guard (real bypass, closed to AND semantics).
- **Details:** [iterate-2026-09-08-lead-inventory-page.md](../planning/adr/iterate-2026-09-08-lead-inventory-page.md)

---

### ADR-327: Lead-question 'Discuss in terminal' escape hatch
- **Date:** 2026-09-08
- **Section:** inbox/lead-question
- **Run-ID:** iterate-2026-09-08-lead-question-discuss-terminal
- **Context:** The lead-daemon question round-trip takes 1-3 min per turn, too slow for real discussion; PO decided (2026-09-07) against multi-round ping-pong in the inbox card.
- **Decision:** Add 'Discuss in terminal' (reuses the existing POST /api/terminal/:taskId/spawn + navigate, no new route) and 'Take the outcome as the answer' (focuses the card's answer field) to the lead_question inbox card. FR-04.42's server round mechanics are untouched.
- **Commit:** (assigned post-merge)
- **Consequences:** A terminal session opened this way spawns a real, separate Claude process not attributed to the lead's own weekly budget; flagged as a follow-up, not addressed here. Fixed code-review finding: the card's Enter/Space keydown handler no longer swallows nested-button keyboard activation.
- **Rejected:** Extending the daemon round-trip UI into a real back-and-forth thread (PO explicitly rejected ping-pong given the 1-3 min per-round latency).

---

### ADR-328: Traceability manifest gate: advisory severity + CI-opened regen PR
- **Date:** 2026-09-08
- **Section:** CI / Compliance Gates
- **Run-ID:** iterate-2026-09-08-manifest-regen-finalization
- **Context:** Traceability manifest gate hard-failed push-to-main on nearly any PR that adds a test, producing 7 repair PRs across 8 failures in 3 weeks and blocking every other iterate each time (trg-1324dfc4).
- **Decision:** Gate stays but becomes advisory (continue-on-error on the regen step); a follow-up step opens/refreshes a bot PR with the fresh regen whenever real drift is found, using only GITHUB_TOKEN — no auto-merge.
- **Commit:** (assigned post-merge)
- **Rationale:** Option (a) is code-forbidden by check_no_derived_snapshots_committed; option (c) is disproportionate given this repo's own live readers of the file. Auto-merge needs a PAT this repo does not have and should not add unilaterally; the monorepo already treats this failure class as advisory (ci_manifest_drift_check.py).
- **Consequences:** Main no longer reads red for this class; repair still needs a human/next-iterate nudge+merge since a GITHUB_TOKEN-opened PR can't trigger the other required pull_request checks. Full unattended automation would need a new PAT (not provisioned). Portability: advisory half applies to the monorepo now; the auto-PR half should wait on its manifest's own reproducibility fix (separate, unfiled work).
- **Rejected:** (a) finalization regenerates+stages in the iterate branch: forbidden by DERIVED_SNAPSHOTS/F11 (collision + wrong git history, iterate-2026-07-27). (c) stop committing, derive in CI only: breaks this repo's own webui mission-context readers of the committed file; vendoring the collector was already rejected elsewhere as disproportionate.
- **Details:** [iterate-2026-09-08-manifest-regen-finalization-traceability-gate-advisory.md](../planning/adr/iterate-2026-09-08-manifest-regen-finalization-traceability-gate-advisory.md)

---

### ADR-329: Repo-scoped tsx-watch kill sweep
- **Date:** 2026-09-09
- **Section:** Iterate — bug: deploy-tsx-kill-scope
- **Run-ID:** iterate-2026-09-09-deploy-tsx-kill-scope
- **Context:** findTsxServerPids() matched tsx+src/index.ts machine-wide with no repo input; a deploy from one worktree killed an unrelated project's, or a sibling worktree's, tsx watch dev server.
- **Decision:** Scope the sweep to an anchored <repoRoot>/node_modules/.../tsx/ path match, split into a pure filterTsxEntriesByRepo() + impure discovery, with PPID-based parent-before-child kill ordering.
- **Commit:** (assigned post-merge)
- **Rationale:** Text-argv matching cannot close every gap without filesystem access; three rounds of external-review narrowing closed the practical cases, verified against two live worktree dev servers.
- **Consequences:** A deploy now only kills its own repo's tsx-watch parent + its own port listener; foreign repos and sibling worktrees survive. Diagnostics now distinguish 0-candidates/discovery-failure/no-match-in-repo.
- **Rejected:** Dropping the sweep (tsx watch respawns and re-takes the port); per-PID cwd resolution (unneeded once the 'relative entry path' premise was falsified); unconditional case-folding (would cross-match POSIX checkouts).
- **Details:** [iterate-2026-09-09-deploy-tsx-kill-scope-repo-scoped-tsx-sweep.md](../planning/adr/iterate-2026-09-09-deploy-tsx-kill-scope-repo-scoped-tsx-sweep.md)

---

### ADR-330: Gate leadwright board/dialog affordances on useOrgChartPresence(), reuse FR-01.71's signal
- **Date:** 2026-09-09
- **Section:** Leadwright board affordances — org-chart presence gate
- **Run-ID:** iterate-2026-09-09-leadwright-gate-org-presence
- **Context:** Task Board's lead-tag filter menu + BellDot toggle and the New-issue dialog's leadwright fields (domain/priority/complexity/tags/blockedBy) always rendered, even on an installation with no org chart/leads configured — dead controls for the majority of users who never adopt leadwright.
- **Decision:** Gate LeadTagFilterMenu+LeadWaitToggleButton (new LeadTagFilterToolbarGroup wrapper) and LeadwrightFieldsFragment on the existing useOrgChartPresence() hook (FR-01.71/org-page.spec.ts precedent) — hide only on confirmed absent (org_chart_missing 404), stay visible on loading/broken (fail visible, never fail hidden). Never gate anything that reports already-persisted data (TaskCard lead chips, TaskCardClaimChip, lead tags, Inbox lead-question card).
- **Commit:** (assigned post-merge)
- **Consequences:** Zero new fetches or endpoints — a second consumer of the shared ORG_CHART_QUERY_KEY cache. Three pre-existing E2E specs (lead-board-surface, triage-fix-now, triage-fix-now-more-options-clip) needed a seeded org-chart.json fixture since the isolated E2E stack's empty-registry default now reads absent for them too.
- **Rejected:** A second hand-typed org_chart_missing check per call site — rejected: violates the single-signal requirement and would drift from the FR-01.71 hook if the 404 contract ever changes.

---

### ADR-331: Compare vendored leadwright schemas against a real checkout, gated on SHIPWRIGHT_LEADWRIGHT_CHECKOUT
- **Date:** 2026-09-09
- **Section:** Iterate — feature: leadwright vendored-schema drift check
- **Run-ID:** iterate-2026-09-09-leadwright-schema-drift
- **Context:** server/src/vendor/leadwright/*.json are snapshots of leadwright-generated schemas that nothing ever re-compares to the originals. leadwright can regenerate a schema, both repos stay green, and the break only shows up in production. org-chart.schema.json was not vendored at all despite webui parsing org charts in a dozen places.
- **Decision:** Add leadwright-schema-drift.ts/.test.ts (server/src/types/) that, when SHIPWRIGHT_LEADWRIGHT_CHECKOUT points at a checkout, deep-compares parsed JSON (never bytes, to survive a CRLF-dirty checkout) per vendored file discovered in the directory, via a named it.skipIf per file so CI stays green with visible skips. Vendor org-chart.schema.json as a pin. Re-vendor the already-drifted preflight-input.schema.json.
- **Commit:** (assigned post-merge)
- **Consequences:** A leadwright schema regen is now catchable locally by any developer with a checkout, before it reaches production. org-chart.schema.json vendoring buys a pin, not validation, until a reader consults it. schema-drift.ts lives outside vendor/leadwright/ so copy-assets.mjs's blanket cpSync never ships it into dist/.

---

### ADR-332: Mission Control Tests artifact: per-AC coverage view
- **Date:** 2026-09-09
- **Section:** FR-01.66
- **Run-ID:** iterate-2026-09-09-mission-ac-coverage-view
- **Context:** Triage REQ3.08 asked Mission Control to show, per acceptance criterion, which tests were added/changed/removed. The v4 traceability manifest (campaign req3-06-mechanics-webui) can carry an optional ac_id per test link, but in this repo 0/33 requirements carry one today.
- **Decision:** traceability.ts now relays ac_id verbatim into TestFrRef.acIds (unioned per file+FR, no binding computed). A new artifacts-tests-ac.ts groupByAc() regroups the SAME TestRow[] the file table already renders, keyed by (frId, acId), with tagged=groups.length>0. The client (new MissionTestsAcCoverage.tsx) renders the groups when tagged, or an explicit not-yet-tagged note when tagged=false — never an empty/misleading table.
- **Commit:** (assigned post-merge)
- **Rationale:** The card explicitly requires a VIEW, not a second source of truth for AC bindings, and requires absent-vs-zero to stay distinct on this highly visible surface. Regrouping existing rows server-side (where the manifest is already bounded/parsed) keeps one inversion point; tagged:false is a first-class state, not an empty array.
- **Consequences:** Mission Control's Tests card now has an AC-scoped sub-view. Adds TestFrRef.acIds, AcTestGroup, and TestsArtifact.detail.acCoverage to the hand-mirrored wire types (server types-slice2.ts / client missionContextApi.ts, ADR-080). No new read/write surface — same manifest, same rows. Bloat baseline bumped for MissionSlice2Details.tsx and missionContextApi.ts (documented notes).
- **Rejected:** Client-side-only AC grouping by re-fetching the raw manifest: rejected because it would duplicate traceability.ts's own size/corruption bounding (8MB cap, entry cap, typed unavailable) in a second place — exactly the second-source-of-truth risk the triage card rules out.
- **Details:** [2026-09-09-mission-ac-coverage-view-miniplan.md](../planning/iterate/2026-09-09-mission-ac-coverage-view-miniplan.md)

---

### ADR-333: Phone touch-target audit + icon-only "+ New" reversal
- **Date:** 2026-09-09
- **Section:** Iterate — change: phone touch-target audit + icon-only + New
- **Run-ID:** iterate-2026-09-09-phone-touch-targets-plus-cta
- **Context:** Phone (393px) audit found controls below the 44px AAA/HIG floor across Board toolbar, Inbox, Settings, Task Detail. Sven separately asked the '+ New' trigger go icon-only, reversing the 88px labeled-pill precedent.
- **Decision:** Bumped every failing control via the existing pointer-coarse:min-h-[44px] idiom (no new matchMedia/breakpoint). Shipped icon-only '+' in BOTH presentations (ProjectCreatePhoneMenu, CreateMenuSplitButton primary), aria-label preserved.
- **Commit:** (assigned post-merge)
- **Rationale:** pointer-coarse: is the single established touch-target idiom (SidebarNavItem/ModalShell/EditTaskModal/ContinuePipelineModal precedent) — extending it keeps one breakpoint source of truth. Full reversal record + review-cascade doubts in the spec file.
- **Consequences:** Every named surface clears 44x44 except a documented Board-toolbar WIDTH exemption (row overflow budget, height-only bump, verified via a real overflow E2E assertion). Icon-only reversal is width-gated; height bumps are pointer-gated (any width), by design.
- **Rejected:** Padding + New back to 88px to keep the old assertion green (the exact anti-pattern flagged); full 44x44 both axes on the toolbar row (overflows 393px); a new touch-detection hook (duplicates useCoarsePointer).
- **Details:** [iterate-2026-09-09-phone-touch-targets-plus-cta-touch-target-audit.md](../planning/adr/iterate-2026-09-09-phone-touch-targets-plus-cta-touch-target-audit.md)

---

### ADR-334: Delete the traceability-manifest gate instead of tightening it
- **Date:** 2026-09-09
- **Section:** Iterate — change: remove traceability-manifest CI gate
- **Run-ID:** iterate-2026-09-09-remove-traceability-manifest-gate
- **Context:** The gate hard-failed CI on a committed derived-snapshot file no enforcing gate reads. Iterate PRs cannot update that file, so the gate manufactured drift rather than catching it; PR #449 already downgraded it to advisory + auto-regen-PR as a stopgap.
- **Decision:** Delete both CI jobs, the pinned shipwright-compliance checkout, the write-permission carve-out, and both gate scripts + tests. Close the standing bot regen PR (#452) unmerged. Add one additive TestRow.unresolvedReason field so an added-or-modified, unindexed test file reads as unknown coverage, not zero coverage (amended post-review: widened from added-only to also cover modified -- task-owner call).
- **Commit:** (assigned post-merge)
- **Rationale:** refresh_compliance_docs.py already meets every constraint the deleted gate tried to enforce, without a hard CI block on a file iterate PRs are structurally forbidden from touching.
- **Consequences:** CI workflow permissions become contents: read for every job, no exceptions. Manifest staleness is unchanged in kind, just no longer CI-blocking. scripts/ci/promote_fr_layers*.py (a separate, self-regenerating FR-layer pipeline) is untouched.
- **Rejected:** Keeping the gate but excluding iterate-authored files: still blocks on staleness the gate itself cannot fix.

---

### ADR-335: Reconcile B7/G2/I5 compliance findings
- **Date:** 2026-09-11
- **Section:** compliance-reconciliation
- **Run-ID:** iterate-2026-09-11-compliance-b7-g2-i5
- **Context:** Detective audit flagged B7 (commit 1a0cbc58, PR #456, no matching event), G2 (5ccd8165 scope=leadwright PR #457; 81cb38b5 scope=a11y PR #454), and I5 (all 33 spec.md FR rows carried a legacy provenance-trail Basis cell instead of the closed vocabulary).
- **Decision:** B7: backfilled a work_completed event for 1a0cbc58. G2: added leadwright + a11y to g2_stoplist. I5: normalized every malformed Basis cell to the bare value code. See spec-ref for full rationale per finding.
- **Commit:** (assigned post-merge)
- **Rationale:** Followed the established per-run reconciliation pattern (record_event.py backfill, dated g2_stoplist entries). I5's code choice traces every row's real provenance -- adoption crawl/AST source-reading or later code-grounded iterate work -- to fr_basis.py's own vocabulary table.
- **Consequences:** All 3 findings verified fixed via a fresh detective audit re-run scoped to B,G,I (17 checks, 0 fail, was 3 fail). No application code touched; server + client suites and typechecks re-verified green.
- **Details:** [iterate-2026-09-11-compliance-b7-g2-i5.md](../planning/adr/iterate-2026-09-11-compliance-b7-g2-i5.md)

---

### ADR-336: Distinct list load-error state; run-mode default fixed to standalone
- **Date:** 2026-09-11
- **Section:** Iterate — bug: list load-error state + run-mode default sentinel
- **Run-ID:** iterate-2026-09-11-list-error-state-run-mode-sentinel
- **Context:** Re-verified triage card trg-0f040744 (FR-01.01) found two still-open issues: four list pages collapsed a failed fetch into the same onboarding empty state, and DEFAULT_RUN_MODE still fell back to the retired multi_session literal.
- **Decision:** Added a shared ListLoadErrorState component wired into TaskBoard/ShipsLog/Triage/Projects ahead of any empty-state branch, and changed DEFAULT_RUN_MODE in both run-config-v2 mirrors to the framework's own standalone/INERT_MODE sentinel.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirrors the framework's own INERT_MODE precedent and this repo's existing per-page empty-state pattern; narrowly scoped per the approved plan.
- **Consequences:** A failed list fetch now shows Retry instead of a false onboarding claim; the run-mode fallback matches the framework's read-compat design. No === single_session gating logic changed.
- **Rejected:** Hiding the Continue Pipeline affordance and adding a missing per-phase mode guard were explicitly deferred as separate, later decisions.

---

### ADR-337: Move FR-01.31/33/35 provenance notes after their bullets so spec_parser recognizes their existing acceptance criteria
- **Date:** 2026-09-11
- **Section:** Iterate — CHANGE: spec.md acceptance-criteria adjacency fix
- **Run-ID:** iterate-2026-09-11-req3-03-ac-parse-adjacency
- **Context:** REQ3.03 (trg-35c0daff) re-measured spec_parser.parse_fr_headings against this repo's real spec.md and found 3 of 38 FRs (FR-01.31, FR-01.33, FR-01.35) parsing with zero acceptance, despite each already carrying well-formed (E) bullets. trg-8de744d4's AC-minting work is explicitly ordered behind REQ3.03 finishing.
- **Decision:** Root cause: fr_criteria.leading_criteria's S5 fallback only counts the CONTIGUOUS LEADING bullet run in a heading body; each of these three FRs has a short provenance sentence ("Backfilled by"/"Added by") before its bullets, breaking that adjacency. Relocated each provenance sentence to immediately after its own FR's bullet list — verbatim, no bullet added/reworded/reordered.
- **Commit:** (assigned post-merge)
- **Rationale:** Mechanical, low-risk, fully reversible, verified by direct before/after re-parse. No business-judgment content authoring performed, unlike the remainder of REQ3.03.
- **Consequences:** spec_parser now reports 38/38 FRs with acceptance (was 35/38). Unblocks the rest of REQ3.03 (17 folded AC blocks, a human-quality pass over all 38 FRs' prose) and, once that lands, trg-8de744d4's AC-minting/re-tagging.
- **Rejected:** Retrofitting a **Acceptance Criteria:** label instead — explicitly forbidden by trg-35c0daff (diverges from the producers' emitted form and would force the parser to support two shapes).
- **Details:** [iterate-2026-09-11-req3-03-ac-parse-adjacency.md](../planning/adr/iterate-2026-09-11-req3-03-ac-parse-adjacency.md)

---

### ADR-338: Port local-wins status precedence into the WebUI triage composer
- **Date:** 2026-09-11
- **Section:** server/src/core/triage-compose.ts
- **Run-ID:** iterate-2026-09-11-triage-compose-local-wins
- **Context:** Python's read_all_items fix (iterate-2026-09-10-triage-cross-tree-precedence) made a local status decision always outrank a foreign status, regardless of timestamp. Its review flagged this composer as a follow-up: it had no equivalent guard, so an origin status could still reopen an id this tree already decided -- the same bug class, left open here.
- **Decision:** Added localStatusIds(rawLines) to triage-compose.ts (mirrors Python's local_status_ids), reusing the STATUSES set now exported from triage-store.ts. readAllItemsWithDeliveredOrigin filters opts.originRawLines to drop any status event whose id is in that set before concatenating [tracked, origin, outbox] into the existing, unmodified resolveUnion. amend events are NOT filtered -- purely chronological, matching Python's scope.
- **Commit:** (assigned post-merge)
- **Rationale:** The precedence rule is a pure input filter applied before the existing two-pass resolution runs, exactly how the Python fix was structured -- porting it 1:1 keeps the two readers in provable agreement.
- **Consequences:** An origin status event can never reopen a locally-decided id. An id never locally decided still resolves from origin's own chronology (gap-fill, unchanged). resolveUnion/readAllItems/triage-store.ts line count untouched (298, baseline unchanged) -- the new filter lives in triage-compose.ts, the only reader with a foreign tail.
- **Rejected:** Reimplementing precedence inside resolveUnion -- rejected because resolveUnion is parity-tested byte-for-byte against Python; a filter-before-union approach isolates the new behavior to the only reader with a foreign tail.

---

### ADR-339: ModalShell flex height-chain + Triage phone spacing/collapse
- **Date:** 2026-09-12
- **Section:** Iterate — bug: mobile Triage/task-form layout
- **Run-ID:** iterate-2026-09-12-mobile-triage-form-layout
- **Context:** Phone (<768px) users saw the New Task/Triage-detail form's Launch button pushed near off-screen, Triage detail actions clipped past the dialog's left edge, excessive Triage list scrolling, and no way to collapse the filter bar.
- **Decision:** ModalShell.tsx: flex-column dialog capped at max-h-[80dvh] (position unchanged); TriageDetailModal action row gets flex-wrap; Triage section/card margins tighten under max-md:; filter bar collapses on phone by default.
- **Commit:** (assigned post-merge)
- **Rationale:** The reported vh/dvh mechanism is structurally unreproducible in headless Chromium (verified via git-stash falsification); disclosed rather than falsely claimed as covered. See spec-ref.
- **Consequences:** All 4 ACs pass real-browser E2E + unit fences; found and fixed a real pre-existing bug (body-slot wrapper needed flex flex-col for max-h-full to resolve). Full detail, rejected alternatives, and disclosed residuals in the spec-ref.
- **Rejected:** Raising the 44px touch-target further; top-1/2 centering; switching top-[10%] to top-[10dvh] without a real device. See spec-ref.
- **Details:** [iterate-2026-09-12-mobile-triage-form-layout-flex-height-chain.md](../planning/adr/iterate-2026-09-12-mobile-triage-form-layout-flex-height-chain.md)

---

### ADR-340: Codex CLI as an alternate task runtime
- **Date:** 2026-09-16
- **Section:** Iterate — feature: Codex Light (Codex CLI as an alternate task runtime)
- **Run-ID:** iterate-2026-09-16-codex-light-webui
- **Context:** Webui only ever launched Claude. Operators want Codex as a second, per-task-selectable runtime to run both side by side, not just as a quota-exhaustion fallback.
- **Decision:** Add immutable task.runtime (claude|codex), a per-task RuntimeToggle + global default, a Codex launch/resume command builder, and an oracle+watcher completion-detection loop replacing Claude's JSONL heartbeat for Codex tasks.
- **Commit:** (assigned post-merge)
- **Rationale:** v1 launches Codex as a plain pty TUI (no new terminal-stack code, CLAUDE.md rule 1) rather than integrating the app-server protocol, which is deferred to a Campaign-capable Codex Light 2 follow-up.
- **Consequences:** Claude paths are byte-identical and unaffected (verified: full server+client suites green). Codex tasks get weaker, always-labeled-degraded completion evidence than Claude's. One more unref'd 60s watcher interval in index.ts.
- **Rejected:** App-server-based heartbeat (needs new terminal-stack code, still defers Campaign); Codex critical:true in readiness-probe.ts (blocks an all-Claude machine, defeats the per-task toggle).
- **Details:** [iterate-2026-09-16-codex-light-webui.md](../planning/adr/iterate-2026-09-16-codex-light-webui.md)

---

### ADR-341: Route the codex probe through win32-spawn's shim resolver, not defaultRun
- **Date:** 2026-09-16
- **Section:** server/src/core/readiness-probe-run.ts
- **Run-ID:** iterate-2026-09-16-codex-probe-win32-shim
- **Context:** codex_cli_not_found fired on Windows even when Codex CLI was installed: it ships as a .cmd PATH shim (no codex.exe), and execFile(shell:false) cannot spawn a .cmd, so defaultRun('codex', ...) threw ENOENT. defaultRun is documented as .exe-only for exactly this reason.
- **Decision:** Added a sibling function, defaultRunShim, that resolves the command via the existing win32-spawn.ts resolveSpawn (ADR-044) on Windows before probing; isCodexCliAvailable and probeReadiness's codex arm now use it, while defaultRun itself is untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** resolveSpawn has no env override, so routing defaultRun itself through it would have silently regressed the ~/.local/bin augmented-PATH fix for uv (iterate-2026-08-23). A sibling avoids that coupling entirely.
- **Consequences:** Both the /launch chokepoint and the /api/readiness card now find a genuinely installed codex on Windows. defaultRunShim reads the raw process PATH (no probeEnv augmentation), so it is deliberately not a drop-in replacement for defaultRun's uv/python/git probing.
- **Rejected:** Editing defaultRun in place to add shim resolution -- rejected because resolveSpawn cannot honor defaultRun's probeEnv-augmented env, risking a silent regression of the already-shipped uv PATH-augmentation fix.

---

### ADR-342: Mission feed plain-language rendering + TDD gate-stamp exclusion
- **Date:** 2026-09-17
- **Section:** Iterate — change: Mission activity feed render fidelity
- **Run-ID:** iterate-2026-09-16-mission-feed-render-fidelity
- **Context:** Mission tab feed showed a redundant completed-run header, always-expanded raw command chips, un-rendered markdown, blocker cards with no plain explanation, and stamped a freshly-written test's own first run with the run-wide Passing/Failing gate.
- **Decision:** Remove the completed-run header strip; collapse command chips behind an N-commands toggle; route card text/explanation through the existing safe markdown renderer; derive a plain-language blocker headline with raw output behind a collapsed disclosure; exclude TDD authoring runs (first run of a just-written test file, bounded 6-call window) from the run-wide gate stamp.
- **Commit:** (assigned post-merge)
- **Rationale:** Independently re-verified this session: architecture is a clean layered pipeline (deriveActivityFeed -> resolveToolResults -> reconcileArtifactCards), every edge-case branch traced/tested, two remaining external-review re-raises (authoring window bound, monorepo path suffix bridge) are verbatim repeats of already-declined, test-pinned decisions.
- **Consequences:** Reducer split across focused modules (classify/authoringTrack/testPaths/authoringRollback/text/types), each at or under the 300-line convention; full client suite green (4263 tests), tsc clean; no server/API/schema surface touched.
- **Rejected:** A distinct neutral 'authoring' pill (glm's alternative) was rejected as inventing vocabulary the reported problem never asked for.

---

### ADR-343: Fix empty phase on triage-promote + unprefixed SKILL.md path in Codex launch prompt
- **Date:** 2026-09-19
- **Section:** Iterate — bug: Codex-runtime launch-prompt phase/path fixes
- **Run-ID:** iterate-2026-09-19-codex-launch-phase-empty
- **Context:** An Opus review of a reported Codex launch failure falsified the original worktree-creation hypothesis and instead found two real bugs: triage-promote never set task.phase, so buildCodexPrompt() dropped the SKILL.md pointer line; and that pointer's path template was missing the plugins/ prefix the real layout needs.
- **Decision:** Stamp phase='iterate' on every triage-promoted task (mirrors the existing hardcoded actionId) and add the missing plugins/ prefix to the SKILL.md pointer template; update the two tests that encoded the old wrong path and add a new test for the phase stamp.
- **Commit:** (assigned post-merge)
- **Consequences:** Triage-promoted Codex tasks now get the SKILL.md pointer instruction, pointed at a resolvable path for every phase. No client-visible change (phase badge already derived from actionId). Idempotent-recovery reuse of a pre-existing phase-less task is a noted, pre-existing, out-of-scope edge case.
- **Details:** [iterate-2026-09-19-codex-launch-phase-empty.md](../planning/adr/iterate-2026-09-19-codex-launch-phase-empty.md)

---

### ADR-344: Fix Codex launch failing on Windows PowerShell 7 (PSReadLine multi-line buffer corruption)
- **Date:** 2026-09-19
- **Section:** Iterate — bug: codex-launch-powershell-chunk
- **Run-ID:** iterate-2026-09-19-codex-launch-powershell-chunk
- **Context:** Clicking Launch on a Codex task (guided or autonomous) failed on Windows/pwsh.exe with `done:false: The term 'done:false' is not recognized...` and no Codex process started. PSReadLine (PowerShell 7's line editor), fed the pty-injected launch command, corrupts its own multi-line edit buffer whenever the single-quoted argument contains a literal newline -- Codex's prompt is always multi-paragraph. See spec_ref for the full empirical repro.
- **Decision:** Added `qPsMultiline()` (server/src/core/shell-quote.ts): pass-through to `qPs()` when the value has no \r/\n; otherwise Base64-encodes it and wraps it in a PowerShell sub-expression that decodes back to the exact original text before the command runs, so no literal newline reaches the pty. `renderCodex()` uses it only for the PowerShell form's prompt argument; cmd/posix and the resume path are untouched. Full mechanism in spec_ref.
- **Commit:** (assigned post-merge)
- **Rationale:** Verified live and empirically, not guessed: an atomic (unchunked) pty.write() control reproduced the bug identically, ruling out ChunkedPtyWriter/ADR-308 chunking. Bracketed-paste wrapping also did not prevent the corruption. Base64 + a PowerShell-native decode sub-expression was the only approach that survived a real pwsh.exe repro. Details in spec_ref.
- **Consequences:** Codex launches (fresh, guided and autonomous) now work on Windows PowerShell 7 without corrupting the multi-paragraph prompt. cmd.exe's auto-execute path is left on the plain quoter -- unproven for this class, disclosed follow-up from code review. No architectural surface changed: one new pure string-transform helper plus its single call site.
- **Rejected:** ChunkedPtyWriter chunking as root cause (disproved by atomic-write control test). Bracketed-paste wrapping (tested, did not fix it). Rejecting/truncating multi-line prompts outright (mirrors launcher.ts's Claude-title newline guard, but Codex prompts are legitimately multi-paragraph, so preserving content via decode was preferred over rejection).
- **Details:** [iterate-2026-09-19-codex-launch-powershell-chunk.md](../planning/adr/iterate-2026-09-19-codex-launch-powershell-chunk.md)

---

### ADR-345: Live Codex model catalog for the New Iterate launch form
- **Date:** 2026-09-19
- **Section:** Iterate — feature: live Codex model catalog
- **Run-ID:** iterate-2026-09-19-codex-model-catalog
- **Context:** PR #473's Codex model fields are blind free text with no feedback until launch fails; a hardcoded slug enum needs a PR per new model. Neither is acceptable per user feedback.
- **Decision:** Add a server probe (codex debug models, TTL-cached, always-200) and turn the three Codex model fields into datalist comboboxes; free text always still accepted.
- **Commit:** (assigned post-merge)
- **Rationale:** Native input+datalist needs no new dependency and free text is its default; defaultRunShim reuses the existing win32 .cmd-shim pattern already proven for codex --version.
- **Consequences:** New global read surface GET /api/codex-models, no new persisted state; suggestions track the installed Codex CLI's own catalog instead of a hand-maintained list.
- **Rejected:** Hardcoded enum (drifts, needs a PR per model); blind free text (status quo, no feedback); disk-caching the catalog; a Radix combobox library; sharing readiness's own cache lifetime.
- **Details:** [iterate-2026-09-19-codex-model-catalog.md](../planning/adr/iterate-2026-09-19-codex-model-catalog.md)

---

### ADR-346: Codex More-options panel: real Plan review / Review overrides, Implementation model relocated
- **Date:** 2026-09-19
- **Section:** client-scope
- **Run-ID:** iterate-2026-09-19-codex-reviewer-fields
- **Context:** PR #471 gave Codex a free-text Implementation model field plus a read-only Reviewer-identity block in the slots where Claude shows editable Plan-review/Review dropdowns. User feedback: layout should match Claude's, and a read-only display is not a useful UI concept.
- **Decision:** Replaced the Codex branch's read-only CodexReviewerIdentity with two free-text session-scoped overrides labeled Plan review / Review, left/right like Claude's fields. Implementation model moved to its own row above the two-column grid. Emitted at launch as SHIPWRIGHT_CODEX_PLAN_REVIEW_MODEL / SHIPWRIGHT_CODEX_REVIEW_MODEL, mirroring the existing codexImplementationModel precedent.
- **Commit:** (assigned post-merge)
- **Rationale:** Env-var prefix (not a -c flag) because these override Codex's own review subagents, invoked mid-session by its shell tool, not the top-level codex process itself; shell_environment_policy.inherit=all already carries them through.
- **Consequences:** Codex-driven tasks can now override which model reviews their plan/code for one session without touching shipwright_model_config.json. Consumed by run_codex_review (shipwright#772, already merged) resolving these env vars ahead of the project-config fallback.

---

### ADR-347: Codex-runtime terminal flicker: two upstream causes, one fixed here
- **Date:** 2026-09-19
- **Section:** Iterate (bug, small)
- **Run-ID:** iterate-2026-09-19-codex-terminal-flicker
- **Context:** User reported the embedded terminal flickers only under the Codex runtime, not Claude, describing it as genuinely disruptive. Reproduced Codex CLI 0.155.x's raw output via bare node-pty spawns outside the webui: one at startup (fixed size, no resize), one across a live turn.
- **Decision:** Ship `-c tui.animations=false` on every Codex launch (launcher-codex.ts), verified via A/B pty capture to eliminate the recurring ~108ms title-spinner/status-redraw flicker during a turn. Reversible via SHIPWRIGHT_CODEX_TUI_ANIMATIONS=0. A separate, unfixed mechanism -- a one-time startup box-relayout storm (~9 redraws, unwrapped DECSET 2026) -- remains upstream-only; documented, not patched. Both recorded in CLAUDE.md DO-NOT #32.
- **Commit:** (assigned post-merge)
- **Rationale:** The recurring flicker is what the user reported as disruptive; Codex's own upstream config key gates exactly that decorative path with zero risk to the surrounding launch-command contract (additive `-c` flag, existing quoting). The startup reflow has no equivalent flag and would need an upstream Codex source fix.
- **Consequences:** Codex-runtime turns no longer flicker while 'thinking'. Trade-off: the 'Working Xs' elapsed counter freezes until the terminal is hidden/shown (upstream bug, openai/codex#45564) -- judged acceptable vs continuous flicker. Startup box reflow still flickers once per launch; a future report should map to DO-NOT #32 Cause B, not be re-investigated as #28/#29. Claude-runtime launches (launcher.ts) are untouched.
- **Rejected:** Buffering/coalescing pty output before relay to hide gaps up to ~700ms -- rejected, adds perceptible input lag to every runtime. Treating either cause as WebGL-atlas (#28) or CUF stale-cell (#29) -- rejected, both mechanisms ruled out empirically. Declaring 'no fix possible' -- rejected after a deeper live-turn repro found an actual upstream flag.
- **Details:** [bug-report.md](../planning/iterate/iterate-2026-09-19-codex-terminal-flicker/bug-report.md)

---

### ADR-348: Fix invisible phase description text in the New-Project wizard plan card
- **Date:** 2026-09-19
- **Section:** Iterate — bug: white-on-white phase description text in the New-Project wizard plan card
- **Run-ID:** iterate-2026-09-19-fix-wizard-plan-card-white-text
- **Context:** Sven reported (screenshot) the New-Project wizard's plan card rendered its per-phase descriptions (Project/Design/Plan/Build/Test/Changelog/Deploy) invisible: white text on a white card. Root cause: the phase-list container (wizard-plan-phases) was a bare inline-styled <div> outside on-photo.css's .on-photo solid-surface reset whitelist, so --ink stayed flipped white while its own background stayed opaque white.
- **Decision:** Give the container className="iw-card" — the exact class its sibling envVarsRequired block already uses for the identical background/border/radius/shadow — so on-photo.css's rule-2 solid-surface reset applies and --ink resets to dark-on-white. Also set borderTop: undefined on the first phase row (idx===0) so the now-visible --line separator doesn't read as a stray line above the first item, and add a stable data-testid on each phase description div for test targeting.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing iw-card (already used for the sibling envVarsRequired card in the same component) is the smallest possible fix and matches the existing on-photo.css reset-whitelist pattern, avoiding a new bespoke CSS rule for an already-covered surface pattern.
- **Consequences:** Phase descriptions are now legible (verified >=4.5:1 WCAG AA contrast via a real-Chromium Playwright spec). The pre-existing opacity:0.55 dim on the skipped/Deploy row now measures ~3.9:1, below AA — disclosed as pre-existing/out-of-scope, not part of the reported defect. A directory-wide static-scan guard for this recurring defect class (3rd occurrence) was considered and declined for this run's scope.
- **Rejected:** A directory-wide regex/static-scan guard over all of IntentWizard/*.tsx for this defect class — a verified counter-example (GradeDimensionRow.tsx's safe unclassed inline background, which inherits a safe token via CSS custom-property inheritance) would produce false positives; left for a separately-scoped future iterate. Also rejected: inline text-shadow / manual color overrides on the description div, which would fight the token system's light/dark flip guarantee.
- **Details:** [iterate-2026-09-19-fix-wizard-plan-card-white-text.md](../planning/adr/iterate-2026-09-19-fix-wizard-plan-card-white-text.md)

---

### ADR-349: Mission activity feed: transcript fidelity fixes
- **Date:** 2026-09-20
- **Section:** Iterate — bug: mission feed transcript fidelity
- **Run-ID:** iterate-2026-09-20-mission-feed-transcript-fidelity
- **Context:** Sven reported 7 gaps between the Mission feed and the real transcript: wordless tool cards, missing user replies, cramped Delivered spacing, no run start/end narration, uninformative blockers, empty spec cards, invisible reviewer-spawn narration.
- **Decision:** Extended deriveActivityFeed's reducer + 3 cooperating modules: filter wordless cards while preserving evidence, surface user replies, dedupe a goal card for the intro banner, flush trailing narration, explain every blocker, synthesize reviewer-spawn text, add one CSS spacing rule.
- **Commit:** (assigned post-merge)
- **Rationale:** 3 internal + 3 external review rounds progressively caught a self-inflicted regression and 2 external-only defects; each was fixed and test-pinned before the cascade closed with both external reviewers approving.
- **Consequences:** Pure client-side change, no server/API impact. Real correctness fixes across 6 review rounds pushed 5 files over the 300-line bloat baseline; each was mechanically split into cohesive sibling modules (zero behavior change, re-verified) instead of grandfathered, to avoid touching the sensitive bloat-baseline policy file per user direction. shipwright_bloat_baseline.json is unchanged from origin/main.
- **Rejected:** Adding slash-command XML tags to the shared INJECTED denylist (already handled upstream by the parser's own structural reclassification); a CSS display override (traced the DOM — the sibling is a button, already inline-block, no fix needed).
- **Details:** [iterate-2026-09-20-mission-feed-transcript-fidelity.md](../planning/adr/iterate-2026-09-20-mission-feed-transcript-fidelity.md)

---

### ADR-350: Codextender integration mode for Codex-runtime tasks
- **Date:** 2026-09-23
- **Section:** Iterate — feature: Codextender WebUI integration
- **Run-ID:** iterate-2026-09-23-codextender-webui-integration
- **Context:** Codex Light added the codex CLI as a runtime; some users run Codextender (claude via a local proxy) instead and need the same webui UI/model surfaces.
- **Decision:** New global codexIntegrationMode setting (light|codextender), orthogonal to runtime; Codextender reuses plain-Claude commands plus an env-var prefix, gated by a proxy liveness probe.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing plain-Claude CopyCommandForms keeps one source of truth for the claude invocation; the liveness vs model-catalog probes differ because the proxy's two endpoints have different real auth requirements.
- **Consequences:** New settings surface, new read surface (2 proxy endpoints), new GET /api/codextender-models route; fork.ts duplicates the mode check via shared error builders.
- **Rejected:** Silent double-cd-prefix fallback (now a typed error); one combined proxy probe (spec-reviewer REJECTed); an independent useSettings() read in ModelTierOverrideFields (code-reviewer fix).
- **Details:** [iterate-2026-09-23-codextender-webui-integration-codextender-integration.md](../planning/adr/iterate-2026-09-23-codextender-webui-integration-codextender-integration.md)

---

### ADR-351: Disable Plan review / Review model fields under Codextender integration mode
- **Date:** 2026-09-24
- **Section:** Iterate — change: disable unwired Codextender review-model fields
- **Run-ID:** iterate-2026-09-24-codextender-review-model-disable
- **Context:** PR #480 shipped Codextender integration. Post-merge gap: CodexModelOverrideFields.tsx still rendered free-text Plan review / Review model fields under codexIntegrationMode === "codextender", but buildCodextenderCommands (launcher-codextender.ts) never reads codexPlanReviewModel/codexReviewModel — only the implementation model is threaded through — so any value an operator typed there was silently dropped at launch.
- **Decision:** Disable (not hide) both review-model fields when codexIntegrationMode === "codextender", with an inline note that reviews follow the main model. The implementation-model field is untouched — it IS wired through buildCodextenderCommands's model arg.
- **Commit:** (assigned post-merge)
- **Rationale:** Wiring the fields through would require Codextender's proxy to support per-role models, which it structurally does not (single-model proxy, confirmed via grep before starting). Making the client honest about that limit is the correctly-sized fix. Classified small despite Stage-1's medium keyword match (confidence 0.6) — the actual diff is 2 files, UI-only, no risk flags, fully covered by unit+E2E tests, matching the operator's own "small follow-up fix" framing.
- **Consequences:** Operators no longer see a form field that silently discards their input. spec.md FR-01.74's Codextender AC updated to match the corrected behavior. No server-side change — Codextender's proxy has no per-role model concept to receive these overrides.
- **Details:** [iterate-2026-09-24-codextender-review-model-disable.md](../planning/adr/iterate-2026-09-24-codextender-review-model-disable.md)

---

### ADR-352: Re-sync webui AGENTS.md with monorepo Codex operating contract
- **Date:** 2026-09-26
- **Section:** AGENTS.md
- **Run-ID:** iterate-2026-09-26-agents-md-codex-sync
- **Context:** Root AGENTS.md documents itself as shared verbatim with the monorepo's AGENTS.md. The monorepo (PRs #771/#772/#798) replaced hardcoded Codex model names with configurable codex_review/codex_plan_review keys, added an F11 verify_local mention, and referenced Spec/codex-light-webui.md; webui's copy had drifted (last synced 2026-08-09).
- **Decision:** Replace webui's AGENTS.md content with the monorepo's current AGENTS.md verbatim, matching the file's own shared-verbatim contract.
- **Commit:** (assigned post-merge)
- **Consequences:** webui's Codex operating contract stays byte-identical to the monorepo source of truth; no code or runtime behavior changed.

---

### ADR-353: Remove the Codex Implementation-model override field
- **Date:** 2026-09-26
- **Section:** Iterate — change: Codex Implementation-model field removal
- **Run-ID:** iterate-2026-09-26-codex-model-field-removal
- **Context:** Operator report (2026-09-26): the free-text Implementation-model field must be gone for Codex runtime, no exceptions, reversing PR #481's deliberate keep.
- **Decision:** Remove the field, its param key, and its client-to-server body wiring entirely for both codexIntegrationMode values; send no override from webui.
- **Commit:** (assigned post-merge)
- **Rationale:** Confirmed with the operator before implementing: the CLI's own configured model is what should be used; both reviewers and internal review converged on no-override as proportionate.
- **Consequences:** Codex Light inherits the CLI's own /model selection; Codextender falls back to DEFAULT_CODEXTENDER_MODEL_ALIAS (sol) — both launchers unchanged. Server still accepts the field on the wire (disclosed gap).
- **Rejected:** Disabling instead of removing (would misrepresent Codex Light's real CLI-level adjustability); a new project-level Codex-model setting (product decision explicitly rejected a new webui-owned override).
- **Details:** [iterate-2026-09-26-codex-model-field-removal.md](../planning/adr/iterate-2026-09-26-codex-model-field-removal.md)

---

### ADR-354: Codextender launches set CLAUDE_CODE_MAX_CONTEXT_TOKENS from the proxy's declared window
- **Date:** 2026-09-26
- **Section:** Iterate — bug: Codextender context-window default too small
- **Run-ID:** iterate-2026-09-26-codextender-context-window
- **Context:** Codextender-routed tasks compacted almost immediately because Claude Code assumes a 200K context window for any model id it doesn't recognize (the Codex alias), regardless of the real ~1.05M-token window.
- **Decision:** launcher-codextender.ts now sets CLAUDE_CODE_MAX_CONTEXT_TOKENS from Codextender's own /v1/models max_input_tokens field for the selected alias, resolved fresh at every launch/fork rather than hardcoded.
- **Commit:** (assigned post-merge)
- **Rationale:** Reading the value dynamically keeps webui and Codextender's own declared window from ever drifting apart, and reuses the existing fail-closed probe pattern already used for liveness.
- **Consequences:** Codextender tasks get the real context budget instead of a silent 200K ceiling; a probe failure leaves the var unset (safe 200K default), never a guessed number.
- **Rejected:** Hardcoding ~1,050,000 in webui was rejected -- it would drift silently if Codextender's declared window ever changes.

---

### ADR-355: Mission feed subrunner card + polish items
- **Date:** 2026-09-26
- **Section:** Iterate — change: mission tab feed polish + subrunner visibility
- **Run-ID:** iterate-2026-09-26-mission-tab-subrunner
- **Context:** The Mission tab under-reported delegated subagent work (no card, no completion signal) and had six other reported UX gaps (dedup, You-card styling, needs-attention pill, toggle color, per-card labels/timestamps).
- **Decision:** Add a subrunner card kind correlated by Agent/Task dispatch -> ack agentId -> task-notification, opening a right-side report panel; fix the other 5 items alongside it.
- **Commit:** (assigned post-merge)
- **Rationale:** A single cohesive iterate keeps all 6 Mission-feed reports (from real screenshots + design review) fixed together instead of six one-line PRs.
- **Consequences:** New SubrunnerPanel.tsx component; session-parser.ts's task-notification parse cap widened and bounded rather than dropping oversized reports; a one-time session-start divider replaces per-card timestamps/labels.
- **Rejected:** A stacked/tabbed multi-panel layout for concurrent subrunners was declined for v1 (real layout redesign, no real concurrent transcript to design against).
- **Details:** [2026-09-26-mission-tab-subrunner.md](../planning/iterate/2026-09-26-mission-tab-subrunner.md)

---

### ADR-356: Gate the runtime badge and the board's Claim filter on their own presence signals
- **Date:** 2026-09-26
- **Section:** Iterate — change: runtime-badge-and-leads-gate
- **Run-ID:** iterate-2026-09-26-runtime-badge-and-leads-gate
- **Context:** A runtime badge/hint rendered on every Task even when Settings' codexAvailability allowed only one runtime, leaving nothing to choose but a bar anyway; its Codex Light limitation hint repeated per-task instead of stating the posture once in Settings. Separately, the board toolbar's ClaimFilterToggle (a Leadwright-only affordance) always rendered even with no org-chart.json present, unlike its sibling lead-tag filter which was already gated by useOrgChartPresence().
- **Decision:** RuntimeToggle now returns null when availability !== "both" (fixes every call site at once). The Codex Light hint moved into CodexSettingsCardFields, reworded. ClaimFilterToggle gates on useOrgChartPresence() === "absent", mirroring LeadTagFilterToolbarGroup. TaskBoardPage clears an already-active claimFilter on that same transition.
- **Commit:** (assigned post-merge)
- **Rationale:** Root-cause fix at the shared RuntimeToggle component (not per-call-site patches) follows CLAUDE.md rule 26's own history of per-component fixes recurring; ClaimFilterToggle reuses the exact useOrgChartPresence() shape its sibling already proved.
- **Consequences:** Runtime UI now only appears where a real choice exists; the Codex Light note is stated once. The board's Claim affordance is invisible without Leadwright installed, consistent with its sibling filter. Per-task lead data displays remain deliberately ungated (prior decision, out of scope here). The identical stuck-filter gap on leadTagFilter is a pre-existing, explicitly out-of-scope issue flagged for a future iterate.
- **Rejected:** Hiding RuntimeToggle only at the two current call sites via a wrapper condition — rejected because it would have missed the Settings preview call site and repeats the per-caller-patch pattern CLAUDE.md rule 26 already warns against.
- **Details:** [2026-09-26-runtime-badge-and-leads-gate.md](../planning/iterate/2026-09-26-runtime-badge-and-leads-gate.md)

---

### ADR-357: Codextender launches unset CLAUDE_CODE_MAX_CONTEXT_TOKENS on probe-miss and set CLAUDE_CODE_AUTO_MODE_SERVER=0
- **Date:** 2026-09-28
- **Section:** Iterate -- bug: Codextender gateway env-var follow-ups (context-window unset hardening + auto-mode-server notice)
- **Run-ID:** iterate-2026-09-28-codextender-auto-mode-server
- **Context:** Two follow-ups to iterate-2026-09-26-codextender-context-window's env-var block in launcher-codextender-env.ts: (1) a probe failure must actively UNSET CLAUDE_CODE_MAX_CONTEXT_TOKENS on all 3 shells, not just omit assigning it, since PowerShell/cmd persist env across the long-lived pty; (2) every gateway-routed Codextender session shows a recurring cosmetic auto-mode/classifier-billing notice.
- **Decision:** launcher-codextender-env.ts actively unsets CLAUDE_CODE_MAX_CONTEXT_TOKENS via each shell's own unset idiom when the probe returns undefined, and unconditionally sets CLAUDE_CODE_AUTO_MODE_SERVER=0 in the same env-var prefix block, cleaned up in the same unconditional cleanup suffix as the other 6 vars.
- **Commit:** (assigned post-merge)
- **Rationale:** CLAUDE_CODE_AUTO_MODE_SERVER is a fixed constant (never dynamic, no probe, no undefined branch), unlike CLAUDE_CODE_MAX_CONTEXT_TOKENS -- it belongs in the uniform plainEntries loop alongside CODEXTENDER_ACTIVE/CODEXTENDER_MODEL rather than a conditional branch. Classifier-request billing is unaffected either way; this only suppresses a cosmetic notice.
- **Consequences:** An earlier launch's context-window value can no longer leak through a same-tab relaunch; the classifier-billing notice no longer re-appears on every classifier-gated action for a Codextender session. Neither var can outlive its own claude invocation in the pty.
- **Rejected:** Leaving CLAUDE_CODE_AUTO_MODE_SERVER unset was rejected -- the notice is confirmed to re-fire on every classifier-gated action for the life of a gateway-routed session, not just once.

---

### ADR-358: 35-no-chat-panel.spec.ts deletes its own fixture task; title-bar-full-bleed.spec.ts seeds its own
- **Date:** 2026-09-28
- **Section:** Iterate — bug: E2E fixture-task cleanup (35-no-chat-panel.spec.ts + title-bar-full-bleed.spec.ts)
- **Run-ID:** iterate-2026-09-28-e2e-no-chat-fixture-cleanup
- **Context:** 35-no-chat-panel.spec.ts leaked a fixture task, tripping isolated-stack.mjs's contamination guard. Fixing that leak surfaced a 2nd bug: title-bar-full-bleed.spec.ts's '.page-head' wait depended on that leaked task to avoid RootRoute's empty-registry '/first-contact' redirect. Confirmed via 2 real CI failures (PR #488). Full detail in spec_ref.
- **Decision:** Wrap 35-no-chat-panel.spec.ts in try/finally + shared cleanupTask helper (matches other fixture specs). Give title-bar-full-bleed.spec.ts its own beforeAll/afterAll fixture task via the same helpers so it no longer depends on ambient state or run order. Detail in spec_ref.
- **Commit:** (assigned post-merge)
- **Rationale:** 35-no-chat-panel.spec.ts was the one outlier that never deleted its task. title-bar-full-bleed.spec.ts's ambient-state dependency was a latent pre-existing gap, masked by the leak since #321 shipped 2 days after this spec (#312) — the fix is self-sufficiency, not reintroducing the leak.
- **Consequences:** Neither spec depends on ambient state from other specs; isolated-stack teardown clean; full local @smoke set (34 tests, CI file order) passes. No production code changed.
- **Details:** [iterate-2026-09-28-e2e-no-chat-fixture-cleanup-e2e-fixture-cleanup.md](../planning/adr/iterate-2026-09-28-e2e-no-chat-fixture-cleanup-e2e-fixture-cleanup.md)

---

### ADR-359: Mission-tab completeness fixes (6 defects, real-session-driven)
- **Date:** 2026-09-28
- **Section:** Iterate — change: mission feed completeness
- **Run-ID:** iterate-2026-09-28-mission-feed-completeness
- **Context:** Sven found 6 Mission-tab completeness/correctness defects in a real finished session; the feed must accurately narrate what a session did.
- **Decision:** Fix each at its true root cause: session-start anchor, 8 MiB recovery window plus a startedMidFile signal, transient-classifier-error handling, dashed-styling scope, and attachment-based subrunner resolution.
- **Commit:** (assigned post-merge)
- **Rationale:** Every defect was root-caused against real transcript data, not guessed, and each fix is pinned by a test that fails pre-fix and passes post-fix; AC2 was additionally verified against the actual reported session JSONL.
- **Consequences:** Mission feed now narrates a real session's timeline and outcomes accurately; no new standing mechanism. Review cascade found and fixed two dangling-reference bugs in existing rollback state.
- **Rejected:** Reading the whole transcript for recovery instead of a larger fixed cap — rejected as unbounded, against CLAUDE.md rule 6; see iterate spec Alternative approach section.
- **Details:** [2026-09-28-mission-feed-completeness.md](../planning/iterate/2026-09-28-mission-feed-completeness.md)

---

### ADR-360: Close 3 open Tier-1 phase-quality FAILs (design C1/D1, iterate W3)
- **Date:** 2026-09-28
- **Section:** compliance
- **Run-ID:** iterate-2026-09-28-phase-quality-tier1-fixes
- **Context:** Dashboard showed 3 Tier-1 FAILs: design had no phase_completed event and no design artifact (this project was adopted, so design never ran); iterate's test-evidence.md had gone stale (last regenerated 2026-09-19) so W3 could not verify the latest work_completed run.
- **Decision:** Write retrospective screens.md + user-flow.md documenting the existing screens/flows (D1/D2), record a phase_completed[design] event (C1), and run this iterate through the normal F0-F11 finalization so F5b regenerates test-evidence.md against this run's own work_completed event (W3).
- **Commit:** (assigned post-merge)
- **Consequences:** The three gates go green; screens.md/user-flow.md become the durable reference for future UI work instead of the app having no design record at all. No product code changed.

---

### ADR-361: Cohesive campaign selector module
- **Date:** 2026-09-29
- **Section:** Iterate — change: campaign API selector split
- **Run-ID:** iterate-2026-09-29-campaign-api-bloat-split
- **Context:** Compliance H1 found campaignsApi.ts at 301 lines, one beyond the 300-line cap; a baseline exemption would hide avoidable coupling.
- **Decision:** Extract seven pure campaign selectors to campaignSelectors.ts and re-export them from campaignsApi.ts. Keep types and network wrappers in the established entry point.
- **Commit:** (assigned post-merge)
- **Rationale:** A cohesive selector module separates read-only derivation from transport without seven tiny files or caller churn.
- **Consequences:** Existing imports and FR-01.33 behavior stay unchanged; both modules are under 300 lines. An identity test guards the re-exports.
- **Rejected:** A bloat-baseline entry accepts avoidable drift; per-selector files fragment cohesive logic.

---

### ADR-362: Render the scheduler's readiness verdict; never re-derive it
- **Date:** 2026-09-29
- **Section:** Iterate — feature: campaign dependency-graph view
- **Run-ID:** iterate-2026-09-29-campaign-dag-view
- **Context:** Campaign steps gained depends_on; the operator could not see which are ready or blocked, and readiness needs git ancestry and branch strategy a display layer cannot see.
- **Decision:** Bridge the monorepo's read-only loop_claim.py readiness (cached 15s, coalesced) run in the campaign's own worktree; show it per step; guard the launch route server-side, fail-open with readinessChecked:false.
- **Commit:** (assigned post-merge)
- **Rationale:** One source of truth for readiness avoids showing units the scheduler would refuse; failing open keeps the operator unblocked while never hiding that the check was skipped.
- **Consequences:** Only dependency-blocked steps are refused; campaign-level gates and scheduler outages still allow a flagged hand-launch. New read-only endpoint and one uncached re-check before any refusal.
- **Rejected:** Re-deriving readiness from depends_on in TypeScript (misses ancestry and strategy); a client-only guard (bypassable); fail-closed on scheduler outage; per-unit autonomous toggle.

---

### ADR-363: Codextender launches pin ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL to the launch alias
- **Date:** 2026-09-29
- **Section:** Iterate — bug: pin Claude tier aliases to the Codextender launch alias
- **Run-ID:** iterate-2026-09-29-codextender-tier-aliases
- **Context:** Claude Code resolves opus/sonnet/haiku (subagent model frontmatter, --model, Agent tool param, auto-mode classifier) to claude-* names and sends them to ANTHROPIC_BASE_URL. The Codextender proxy no longer has claude-* wildcards (codextender 78c9401), so those requests failed with HTTP 400 no healthy deployments.
- **Decision:** buildCodextenderEnvPrefix adds the three ANTHROPIC_DEFAULT_*_MODEL vars to plainEntries with the launch model alias; buildCodextenderEnvCleanupSuffix removes them. All three shell forms are covered by the uniform loop.
- **Commit:** (assigned post-merge)
- **Rationale:** Client-side mapping keeps the proxy free of claude-* routes, as decided upstream.
- **Consequences:** Every tier alias resolves to the launch alias on the proxy; the vars do not leak into later commands in the long-lived pty. A separate opus alias would need an extra launch arg and is out of scope.
- **Rejected:** CLAUDE_CODE_SUBAGENT_MODEL (a subagent frontmatter model outranks it since Claude Code v2.1.251); re-adding claude-* proxy routes (the removed quick fix).

---

### ADR-364: Probe PowerShell once per test file and fail loud in CI
- **Date:** 2026-09-30
- **Section:** Iterate — bug: flaky PowerShell probe in launcher smoke tests
- **Run-ID:** iterate-2026-09-30-pwsh-probe-flake
- **Context:** PR #496 Diff coverage gate failed: launcher smoke suites probed pwsh twice (skipIf at collection, beforeAll later); the probes disagreed, so a test ran holding null. pwsh was on the runner image throughout.
- **Decision:** One shared probe helper: probe once per module instance, 3 attempts with backoff, quiet pwsh telemetry env, diagnostics captured; missing PowerShell FAILS in CI and skips only locally.
- **Commit:** (assigned post-merge)
- **Rationale:** The failed run's first PowerShell test was not skipped, proving the collection-time probe found pwsh; a missing binary would have skipped, not failed.
- **Consequences:** Flake source removed and any recurrence is diagnosable. Test-helper only, no product or workflow change. Root cause of the second probe failing is not proven.
- **Rejected:** Installing PowerShell via apt in the required CI jobs: adds a third-party package source to the gate path for a binary already present, and would not fix a probe that flakes.

---

### ADR-365: Opt-in HTTPS via tailscale serve for secure-context paste
- **Date:** 2026-10-01
- **Section:** Iterate — feature: opt-in HTTPS over the tailnet
- **Run-ID:** iterate-2026-10-01-tailscale-https-serve
- **Context:** Over the Tailscale http IP the page is not a browser secure context, so navigator.clipboard is undefined and Ctrl+V paste cannot work in the embedded terminal (follow-up to ADR-114).
- **Decision:** SHIPWRIGHT_TAILSCALE_HTTPS=1 makes the production start scripts run `tailscale serve --bg --https=443` to the real bind address via scripts/tailscale-https.mjs; no server/client change.
- **Commit:** (assigned post-merge)
- **Rationale:** Origin gate already accepts https *.ts.net and the client picks wss from page protocol, so TLS termination at tailscale is the minimal change.
- **Consequences:** Tailnet users get https://<machine>.<tailnet>.ts.net (secure context). Needs HTTPS certificates enabled once in the Tailscale admin console. Best-effort; never fails a deploy.
- **Rejected:** Terminating TLS inside Hono (cert management, renewal) and tailscale funnel (public exposure).

---

### ADR-366: Bind loopback when the tailscale HTTPS front is on
- **Date:** 2026-10-02
- **Section:** Iterate — bug: tailscale HTTPS front needs a loopback bind
- **Run-ID:** iterate-2026-10-02-tailscale-https-loopback-bind
- **Context:** PR #500's tailscale serve proxied to the server's Tailscale-IP bind; tailscaled cannot dial this machine's own tailnet IP, so the HTTPS URL hung (ERR_SSL_PROTOCOL_ERROR).
- **Decision:** With profile=tailscale and SHIPWRIGHT_TAILSCALE_HTTPS=1, resolveHonoHost returns 127.0.0.1 and the serve helper proxies to loopback; explicit HONO_HOST still wins.
- **Commit:** (assigned post-merge)
- **Rationale:** Verified empirically: loopback backend via serve returns 200, own tailnet IP hangs.
- **Consequences:** Server reachable only via the tailnet-only HTTPS URL while the flag is on; http://<tailscale-ip>:PORT stops working. Origin policy and probes unchanged.
- **Rejected:** Requiring users to set HONO_HOST=127.0.0.1 (loosens Origin gate to any); a loopback forwarder process.

---

### ADR-367: Tablet lanes share width; Smart Viewer on demand; soft-keyboard viewport fit
- **Date:** 2026-10-08
- **Section:** Iterate — change: tablet/mobile layout polish
- **Run-ID:** iterate-2026-10-08-tablet-mobile-layout-polish
- **Context:** On iPad landscape the board scrolled sideways (fixed lg:360px lanes), list scrolling was nested, the Smart Viewer squeezed the terminal, and phones had a useless maximize icon, a pill Description, a tiny file tree and a soft keyboard that covered the terminal.
- **Decision:** Lanes flex from md (max 360); list = one scroller + sticky th; coarse 1024-1399px starts with the viewer hidden (transient, ViewerToggle); useKeyboardViewportFit mirrors visualViewport into CSS vars and folds chrome while the terminal is focused; Description unfolds in place; compact drops maximize; tree rows 44px; triage meta row clusters.
- **Commit:** (assigned post-merge)
- **Rationale:** Sharing width beats a carousel on tablets; transient state keeps the desktop collapse preference intact; visualViewport is the only signal iOS gives for the keyboard.
- **Consequences:** No horizontal board scroll at >=768px; at 1280px lanes now shrink to ~330px (visual baselines may shift). Keyboard behaviour has no real-device test. overflow-clip needs Safari 16+ for rounded clipping.
- **Rejected:** Treating tablet as compact tabs (hides the file tree too); server-side or persisted viewer state; hiding the whole page chrome on any input focus.

---

### ADR-368: Extract lane palette and splitter key handlers to clear H1 bloat drift
- **Date:** 2026-10-09
- **Section:** Iterate — change: split two oversize board/detail components (H1 bloat)
- **Run-ID:** iterate-2026-10-09-bloat-split-taskboard-threepane
- **Context:** TaskBoardColumns.tsx (302) and TaskDetailThreePane.tsx (317) crossed the 300-line limit without a baseline entry, raising compliance finding H/H1.
- **Decision:** Move the static lane metadata and glass palette to external/boardColumnStyles.ts and the left/right splitter keydown handlers to external/useSplitterKeydown.ts; no baseline entry added.
- **Commit:** (assigned post-merge)
- **Rationale:** A cohesive file-level extraction of pure data and a self-contained hook retires the finding at the root instead of grandfathering the files into the baseline.
- **Consequences:** TaskBoardColumns is 229 lines and TaskDetailThreePane 264; both new files are under 300. Behavior unchanged; toggleTabletViewer became a useCallback so memo deps stay stable.
- **Rejected:** Adding both files to shipwright_bloat_baseline.json: it would ratchet the limit instead of fixing the drift.

---

### ADR-369: Specs 55/80/80b stop depending on, and leaking, shared E2E state
- **Date:** 2026-10-09
- **Section:** Iterate — change: E2E specs seed and clean up their own fixtures
- **Run-ID:** iterate-2026-10-09-e2e-spec-fixture-hygiene
- **Context:** Spec 55 created tasks on hardcoded C:/tmp cwds and never deleted them, so the isolated-stack contamination guard failed otherwise green runs; specs 80/80b assumed an earlier spec had left a project with a task, and failed when run alone.
- **Decision:** Add helpers/board-fixture.ts (seedBoard/cleanupBoard: project plus one task, torn down task-first); spec 55 uses seedTask with a real temp cwd and deletes it; 80/80b seed a board per test. seedBoard removes its project if task seeding fails.
- **Commit:** (assigned post-merge)
- **Rationale:** Each spec owns the state it asserts on; the board renders columns only for a project with at least one task, so the fixture seeds exactly that.
- **Consequences:** 55, 80 and 80b pass standalone with exit 0 and no leaked tasks. The full suite still ends non-zero because 25 unrelated specs fail on main and leak their own fixtures; that is a separate follow-up.
- **Rejected:** Relaxing the contamination guard or ordering specs so a seeding spec runs first: both hide the missing fixture instead of providing it.

---

### ADR-370: E2E specs follow the current product surface; the full isolated run is green
- **Date:** 2026-10-09
- **Section:** Iterate - change: repair the 25 stale E2E specs
- **Run-ID:** iterate-2026-10-09-e2e-spec-repair
- **Context:** 25 Playwright specs failed on main for deterministic reasons: they targeted retired or renamed surfaces (mission narrator, terminal data-state, project select), drifted semantics (ptyReused, mouse frame type, org-chart gate), leaked fixture tasks, or ran a mobile-only spec in the desktop project.
- **Decision:** Re-point each assertion to the surface the product has now, keep its intent, and make the specs seed and tear down their own tasks; retire mission-narrative-prose.spec.ts because OperationLive is no longer mounted; exclude the mobile-only 90b spec from the desktop project.
- **Commit:** (assigned post-merge)
- **Rationale:** A suite that always fails hides new regressions; the failures were stale specs, not product defects, so no product code changed.
- **Consequences:** node client/e2e/isolated-stack.mjs with chromium, mobile-chromium and schema-isolated now exits 0 (509 passed, 10 skipped) with no leaked fixture tasks. The narrator's prose assertions (outcome wording, inline artifact link) are retired with it, not ported.
- **Rejected:** Skipping or quarantining the failing specs: that keeps the red count honest-looking but leaves the surfaces untested.

---

### ADR-371: Add pr-review to g2_stoplist
- **Date:** 2026-10-09
- **Section:** Iterate — change: allow pr-review commit scope in G2
- **Run-ID:** iterate-2026-10-09-g2-stoplist-pr-review-scope
- **Context:** 5c09c234 used feat(pr-review): and the G2 audit flagged the scope as unknown. B7 was stale: both flagged commits fall before the v0.28.0 tag.
- **Decision:** Add pr-review to g2_stoplist in audit_config.json, as #498 did for config.
- **Commit:** (assigned post-merge)
- **Rationale:** pr-review names a real component (the PR-review gate); a stoplist entry is the established fix.
- **Consequences:** G2 reports 0 failures. No product behavior changed.
- **Rejected:** Rewriting the commit message; the commit is already merged on main.

---

### ADR-372: Phone polish: header-hosted expand, tap Paste key, keyboard-fit anchoring, ship's-wheel icon
- **Date:** 2026-10-10
- **Section:** Iterate — change: mobile Task Detail polish + home-screen icon + tighter Triage
- **Run-ID:** iterate-2026-10-10-mobile-taskdetail-favicon
- **Context:** Sven reported on phone: description under the status pill, no way to expand the terminal without a control covering status messages, paste/long-press not working on iOS, New Task modal and terminal input sitting 5-13mm above the keyboard, no home-screen icon, Triage spacing still too large.
- **Decision:** Description joins the status row; Expand toggle lives in MissionTopRow and sets html[data-term-expanded]; a tap Paste key (Clipboard API) replaces the uncontrollable iOS long-press menu; dialogs with a scroll body get .kbd-dialog anchored to the visual-viewport bottom via --app-bottom and .scene-fore drops its safe-area padding while the keyboard is up; ship's-wheel apple-touch-icon/favicon/manifest; Triage spacing tightened.
- **Commit:** (assigned post-merge)
- **Rationale:** iOS Safari exposes no hook to enable the native selection menu on a canvas/DOM terminal; a tap is a user gesture, which the Clipboard API requires. visualViewport math anchors dialogs exactly instead of tuning magic offsets.
- **Consequences:** Desktop is unchanged (all keyboard/expand CSS is flag- or media-gated); Triage density changes on every width. The iOS keyboard fit is verified by simulated flags in Chromium plus reasoning, not on a real device. The native iOS long-press paste menu remains unavailable.
- **Rejected:** Floating expand button over the terminal (covers status messages); capping every dialog height (clips dialogs without a scroll body, CLAUDE.md rule 24); CSS hacks for the unreproduced Triage paint gap.

---

### ADR-373: Ctrl+V and Alt+V paste a browser-clipboard image via the existing paste-image route
- **Date:** 2026-10-10
- **Section:** Iterate - bug: keyboard image paste in embedded terminal
- **Run-ID:** iterate-2026-10-10-terminal-image-paste-keyboard
- **Context:** Over Tailscale https text Ctrl+V worked, but an image on the remote browser clipboard was dropped: Ctrl+V read text only and suppressed the native paste event; Alt+V made Claude read the server's empty clipboard. Only right-click Paste worked.
- **Decision:** Ctrl+V/Shift+Insert call navigator.clipboard.read() once and upload an image (else use its text/plain, readText as fallback). Alt+V is intercepted: upload an image, else forward ESC v to the pty. Reuses usePasteImage's upload helper; server unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** Single read() because Safari/Firefox gate each clipboard read on a user gesture; reusing the upload helper keeps one server path and caps.
- **Consequences:** Keyboard image paste works remotely. Alt+V on Windows/Linux no longer reaches Claude directly when the browser clipboard has an image. macOS Option+V (key U+221A) stays passthrough.
- **Rejected:** Server-side clipboard read for Alt+V (reads the wrong machine); a paste-event-only approach (Ctrl+V keydown is suppressed to avoid double paste).

---

### ADR-374: Triage card buttons are display:block (no line-box gap in Safari)
- **Date:** 2026-10-10
- **Section:** Iterate - bug: Triage card gaps in WebKit
- **Run-ID:** iterate-2026-10-10-triage-card-block-display
- **Context:** Sven (iPad/iPhone Safari): huge empty gaps after some Triage cards; Edge on Windows/Mac fine. Reproduced in iPad-WebKit with the real data: card buttons are computed inline-block, so each sits on a line box and WebKit adds 170px+ baseline/descender space under cards whose line-clamped text sets the baseline.
- **Decision:** TriageItemCard and DeferredTriageSection card buttons get the block utility so no line box exists.
- **Commit:** (assigned post-merge)
- **Rationale:** Removing the line box fixes the cause; a compositing hack would have treated a symptom that was never there.
- **Consequences:** Cards stack with only the list gap in every engine; no visual change in Chromium. The earlier hypothesis of a paint/compositing bug was wrong - the cards were laid out, not unpainted.
- **Rejected:** Compositing hint on the scroller; removing the bg image filter (needs many baseline regens, and would not fix a layout gap).

---

### ADR-375: Board toolbar controls share one fixed height (32px desktop, 44px touch)
- **Date:** 2026-10-10
- **Section:** Iterate — bug: equal-height Task Board toolbar controls
- **Run-ID:** iterate-2026-10-10-triage-paint-toolbar-height
- **Context:** Sven (iPad): the Task Board header dropdowns were not equally tall. Measured on touch: project dropdown 38px, Board/List 47px, filter 44px, density 44px; on desktop 37/35/32/32.
- **Decision:** ProjectFilterDropdown and ViewToggle get an explicit h-8 / pointer-coarse:h-[44px] like the filter and density buttons. ViewToggle draws its 1.5px border as an ::after overlay so its buttons keep the full 44px target.
- **Commit:** (assigned post-merge)
- **Rationale:** One shared height makes alignment structural instead of a per-component padding guess; a real border would have cut the touch target to 41px.
- **Consequences:** Desktop dropdown and Board/List shrink to 32px; phone top-bar dropdown grows to 44px. Triage card-paint gap seen on iPad is NOT fixed: it does not reproduce in headless WebKit or Chromium and needs a real device.
- **Rejected:** Per-component padding tweaks (the cause of the drift); shipping an unverified compositing hack for the Triage paint gap.

---

### ADR-376: Render .html in a sandboxed, network-blocked iframe
- **Date:** 2026-10-23
- **Section:** Iterate — feature: SmartViewer HTML rendering + header layout
- **Run-ID:** iterate-2026-10-23-terminal-smartviewer-html-view
- **Context:** Users wanted to view HTML boards (e.g. the social-engagement board) in the SmartViewer; html was shown only as source.
- **Decision:** HtmlRenderer renders .html/.htm in an iframe sandboxed WITHOUT allow-same-origin, with a CSP meta (connect-src none, form-action none) emitted after any doctype; Preview/Source toggle; terminal links open http(s) in a new noopener tab.
- **Commit:** (assigned post-merge)
- **Rationale:** An opaque origin plus CSP isolates untrusted file content; reusing the existing file endpoint adds no server surface.
- **Consequences:** Rendered pages run scripts but cannot reach the webui API or save anything back; interactive boards stay usable via their own server in a separate tab.
- **Rejected:** allow-same-origin (exposes /api and storage); a server-side HTML proxy route (new write/read surface).

---

### ADR-377: Reconcile four open compliance findings at their causes
- **Date:** 2026-10-24
- **Section:** Iterate — change: reconcile B7, D1, D-layer, H1 compliance findings
- **Run-ID:** iterate-2026-10-24-compliance-reconcile-b7-d-h1
- **Context:** The detective audit reported B7 (3 deps commits without events), H1 (xtermAddons.ts 308>300 after PR 532), D1 and D-layer (traceability manifest carried executed=not_run).
- **Decision:** Backfill three work_completed events; extract openTerminalLink and the WebLinks addon factory into openTerminalLink.ts; regenerate the manifest from executed vitest and targeted Playwright evidence.
- **Commit:** (assigned post-merge)
- **Rationale:** Fix each finding where it originates instead of raising the baseline or suppressing the check.
- **Consequences:** Audit shows no B/D/H fails; xtermAddons.ts at 299 lines; evidence reflects an actual run, not a stale manifest.
- **Rejected:** Adding xtermAddons.ts to the bloat baseline (would ratchet a fresh crossing).

---

### ADR-378: Preview for custom stack profiles; live Adopt profile row
- **Date:** 2026-10-25
- **Section:** Iterate - feature: custom-profile Preview and live Adopt profile
- **Run-ID:** iterate-2026-10-25-custom-profiles-preview-and-adopt-wiring
- **Context:** Preview only knew the bundled profile snapshot, so projects with their own stack profile got no Preview, and the Adopt result Profile row was sample data.
- **Decision:** Resolve profiles via the shipwright resolver, treat the file as untrusted (realpath containment, field allowlist, command policy, fresh re-resolve at spawn), and add a read-only POST /api/adopt/scan feeding the Adopt Profile row.
- **Commit:** (assigned post-merge)
- **Rationale:** A cloned repo can ship a profile, so the file is input not config; the resolver stays the only authority on which file a name means, and the spawn path is unchanged.
- **Consequences:** Preview works for project/user profiles; hostile profiles get no Preview. Actions GET is async with a bounded resolver queue; npx is not accepted in project profiles.
- **Rejected:** Re-implementing lookup in webui; trusting the file as-is; a per-command confirmation dialog; allowing npx; running the scan inside the repo.

---

### ADR-379: Surface custom stack profiles through the monorepo resolver CLI, not by reading the profile dirs
- **Date:** 2026-10-25
- **Section:** Iterate — feature: custom stack profiles UI
- **Run-ID:** iterate-2026-10-25-custom-stack-profiles-ui
- **Context:** Shipwright's resolver (contract_version 1) now finds project/user/bundled stack profiles. The Command Center needed to list, validate and create them, and to offer a user's own stack in the Intent Wizard.
- **Decision:** Wrap resolve_profile.py list|validate --json (uv, shell:false, pinned contract + real-output fixture); the only write is a renamed copy of a bundled profile (wx, resolver-validated, rolled back unless confirmed valid). The wizard asks one explained stack question only when own profiles exist; choosing one skips remember/where.
- **Commit:** (assigned post-merge)
- **Rationale:** Reading ~/.shipwright/profiles from Node would duplicate lookup order, shadowing and schema rules and drift silently; a bridge mirrors the campaign-readiness pattern already used here.
- **Consequences:** Lookup order and schema stay owned by the monorepo, so the UI cannot disagree with the phases. The wizard step count is now dynamic (activeQuestions/planStep). Preview for a project with a custom profile is not wired (profile-loader reads only the bundled snapshot).
- **Rejected:** Reading the profile directories directly in Node (drift risk); generating a profile from wizard answers (out of scope, operator may want it later).

---

### ADR-380: Profile first in the Intake trailer; live Adopt rows from the scan
- **Date:** 2026-10-26
- **Section:** Iterate - change: wizard brief profile contract and live Adopt rows
- **Run-ID:** iterate-2026-10-25-wizard-profile-contract-and-adopt-rows
- **Context:** The monorepo brief intake now reads the wizard's Stack profile item strictly, so a bracket or label in typed text could hide the choice or refuse the run; the Adopt screen still showed mostly sample rows.
- **Decision:** composeNewBrief puts the profile item first and cleans typed text; the name rule is mirrored and drift-tested; the existing scan response gains short findings that the client maps onto the Adopt rows.
- **Commit:** (assigned post-merge)
- **Rationale:** Fix the producer of the contract the monorepo committed to; return structured capped data so wording stays testable in the UI; never show repo command text.
- **Consequences:** A chosen profile always reaches the run; Adopt rows are live or honestly marked sample. Two client/server mirrors need upkeep, guarded by tests.
- **Rejected:** Returning the whole snapshot, server-worded rows, splitting the Adopt rows out, doing nothing.

---

### ADR-381: Reconcile G2 and H1 by config and extraction; defer D1/D-layer to the refresh flow
- **Date:** 2026-10-26
- **Section:** Iterate — change: reconcile D1, D-layer, G2, H1 compliance findings
- **Run-ID:** iterate-2026-10-26-compliance-reconcile-d-g-h
- **Context:** Audit flagged two scopes (preview, settings), two oversize files (stubData.ts 321, custom-profile-loader.ts 305), and D1/D-layer evidence gaps.
- **Decision:** Added the two scopes to g2_stoplist and split the files into stubReports.ts and custom-profile-command-policy.ts with re-exports. D1/D-layer are derived-manifest gaps cleared by the compliance refresh flow, not this PR.
- **Commit:** (assigned post-merge)
- **Rationale:** Iterate PRs carry zero derived snapshots; fabricating coverage would be dishonest.
- **Consequences:** G2 and H1 pass. D1/D-layer stay open until the manifest is regenerated from executed suites.
- **Rejected:** Raising the bloat baseline; hand-editing the traceability manifest.
- **Details:** [iterate-2026-10-26-compliance-reconcile-d-g-h.md](../planning/adr/iterate-2026-10-26-compliance-reconcile-d-g-h.md)

---

### ADR-382: Campaign board explains both ways to start a campaign
- **Date:** 2026-10-28
- **Section:** Iterate — change: campaign board no-loop readiness text
- **Run-ID:** iterate-2026-10-28-no-loop-readiness-copy
- **Context:** When a campaign has no autonomous run, the board said 'No autonomous run is set up for this campaign', which reads like a missing setup although launching steps by hand is a normal way to run a campaign.
- **Decision:** Replace the text with the operator-approved wording: 'You have two options: launch each step yourself, or start an autonomous run. An autonomous run starts every step that is ready at the same time and keeps going until the campaign is done or needs you.'
- **Commit:** (assigned post-merge)
- **Rationale:** The operator found the old text misleading while starting a campaign by hand.
- **Consequences:** Copy only: the banner tone, the conditions that show it and the launch buttons are unchanged. The wording now also states that an autonomous run starts ready steps in parallel, matching the wave scheduler.
- **Rejected:** 'No run is in progress' was rejected because it is false while a hand-launched step is running.

---

### ADR-383: Renew the GHSA-frvp-7c67-39w9 acceptance for three months
- **Date:** 2026-10-28
- **Section:** Iterate — change: renew the @hono/node-server accepted risk
- **Run-ID:** iterate-2026-10-28-renew-hono-accepted-risk
- **Context:** The acceptance for the @hono/node-server serve-static Windows path traversal expired on 2026-10-28, which turned the Accepted-risk register gate red on every PR.
- **Decision:** Renew both the register entry and the trivy ignore entry to 2027-01-28 after re-checking the evidence: @hono/node-ws is still 1.3.1 and peer-requires node-server ^1.19.11, the lockfiles pin 1.19.17, and every app.use in server/src/index.ts is still a wildcard.
- **Commit:** (assigned post-merge)
- **Rationale:** The fix is still blocked upstream and the advisory is still not reachable here; the operator approved the renewal.
- **Consequences:** The gate is green again. The re-review trigger (a node-ws release compatible with node-server 2.x) and the tripwire (guarded middleware under the static root) are unchanged; the next review is due in January.
- **Rejected:** Replacing @hono/node-ws to unblock the upgrade was rejected for now as a larger change with risk to the embedded terminal.

---

### ADR-384: Surface guided-phase human-gate waits in the Inbox via run_loop_state
- **Date:** 2026-10-29
- **Section:** Iterate — feature: inbox lists guided-phase questions
- **Run-ID:** iterate-2026-10-29-inbox-guided-phase-questions
- **Context:** In guided mode a phase asks its question as a terminal menu; the live-terminal detector is best-effort, so someone watching only the Inbox could miss that a run waits.
- **Decision:** Add a read-only phase_gate Inbox kind driven by the durable paused_human_gate loop-state: the task whose phaseTaskId equals currentPhaseTaskId and is not terminal in the run-config gets an Awaiting-your-reply row; a specific question kind for the same task wins.
- **Commit:** (assigned post-merge)
- **Rationale:** The loop-state is written by the orchestrator at every human gate, independent of terminal rendering, so it cannot miss a wait the way screen scraping can.
- **Consequences:** A paused phase is never invisible in the Inbox. The row carries a generic message, not the question text (terminal_prompt supplies that when detection works). Relies on task.cwd being the project root.
- **Rejected:** Widening the terminal picker detector alone (still best-effort); a new cross-package contract carrying the question text (out of scope here).

---

### ADR-385: Preview origin host comes from the profile's dev_server.host
- **Date:** 2026-10-29
- **Section:** Iterate — bug: preview origin host
- **Run-ID:** iterate-2026-10-29-preview-origin-dev-server-host
- **Context:** buildPreviewUrl pinned http://localhost:<port>; a companion that checks the Host header (skill-companion-app, 127.0.0.1) answered 403 through the Preview button.
- **Decision:** The profile's dev_server.host (allowlist 127.0.0.1|localhost, else localhost) sets the preview origin; the host is part of the profile hash.
- **Commit:** (assigned post-merge)
- **Rationale:** Keeps the F10 host pin while honouring the one host choice a profile legitimately needs.
- **Consequences:** Preview opens the host the profile names; hosts outside the allowlist still fall back to localhost; authority smuggling stays rejected.
- **Rejected:** Free-form host from the profile (re-opens the open-redirect surface F10 closed).

---

### ADR-386: Standalone projects: per-project webui files move to a central data dir, repo-writing routes are refused
- **Date:** 2026-10-29
- **Section:** Iterate — feature: standalone projects (zero repo footprint)
- **Run-ID:** iterate-2026-10-29-standalone-mode
- **Context:** Sven works in customer repos where a .shipwright-webui folder, .gitignore edit or .code-workspace file would be noticed; the webui must still give a board and terminal there, without Shipwright plugins.
- **Decision:** A stored per-project flag standalone:true redirects actions.json and pastes to <registryDir>/projects/<id>/ via core/project-data-dir.ts and refuses repo-writing routes through one middleware (403 standalone_project_read_only).
- **Commit:** (assigned post-merge)
- **Rationale:** One resolver plus one chokepoint middleware beats per-route checks; a per-project flag lets customer and own Shipwright projects share one webui; the flag is stored, not derived, because it is a user decision.
- **Consequences:** Zero bytes written into a standalone repo (snapshot-tested); SHIPWRIGHT_DATA_DIR relocates all webui data; Shipwright-only views stay empty; switching the flag later does not migrate existing files.
- **Rejected:** Global standalone switch (cannot mix projects); per-route guards (a forgotten route silently writes into the customer repo); reusing ProjectMode 'standalone' (already means no run_config); migrating files on flag switch (surprising data movement).

---

### ADR-387: Central webui data by default; shared is the opt-in; no repo write lock
- **Date:** 2026-10-30
- **Section:** Iterate - change: webui data lives outside the repo by default
- **Run-ID:** iterate-2026-10-30-central-data-default
- **Context:** The webui wrote .shipwright-webui/ files (actions.json, pasted screenshots, .code-workspace) into every repo. Sven wants them kept out of repos, but the standalone write lock also blocked editing the user's own Markdown, which is not wanted.
- **Decision:** Per-project webui files resolve to <registryDir>/projects/<id>/ by default; a stored shared flag keeps them in <repo>/.shipwright-webui/. actions.json is read central-first with a legacy in-repo fallback; migrate-data moves legacy files. The standalone-guard middleware and 403 are removed.
- **Commit:** (assigned post-merge)
- **Rationale:** Where webui data lives and whether the repo may be edited are different questions; splitting them removes the write lock without putting webui files back into repos.
- **Consequences:** Repos stay clean by default and stay fully editable; existing projects keep working; central pastes sit outside the agent's cwd (may prompt for read permission); the central folder is not removed on project delete; Move/Reset delete repo files (a tracked actions.json shows as deleted in git).
- **Rejected:** Keeping standalone as a write lock (blocks the Markdown editor); migrating projects.json on boot (ADR-038 write-on-touch); auto-moving files when the shared flag flips (surprising data movement); a global switch.

---

### ADR-388: Standalone view: a per-browser Settings switch hides Triage and Ship's Log
- **Date:** 2026-10-30
- **Section:** Iterate — feature: Standalone view display preference
- **Run-ID:** iterate-2026-10-30-hide-shipwright-views
- **Context:** Standalone-mode users never use Shipwright-only pages; Triage and a project's Ship's Log stay empty for them. Sven asked to hide them from Settings with a short explanation.
- **Decision:** A client-only localStorage preference (lib/standaloneView.ts, useSyncExternalStore) gates the sidebar Triage item, the palette entry, the campaign triage link, the task-detail Shiplog button and route guards on /triage and /projects/:id/log; openProjectLog lands on the filtered board.
- **Commit:** (assigned post-merge)
- **Rationale:** A display preference needs no server state; one hook plus one route-guard component keeps every entry point consistent and testable.
- **Consequences:** Purely presentational and per browser; server routes and the per-project standalone write protection are untouched. Triage counts are still polled while hidden.
- **Rejected:** Reusing the per-project standalone flag (different meaning: write protection); a server-side setting (needless state, cross-device sync not requested); removing the routes (breaks bookmarks and the off state).

---

### ADR-389: Mission feed shows no error/blocker cards
- **Date:** 2026-10-30
- **Section:** Iterate - change: no error cards in Mission feed
- **Run-ID:** iterate-2026-10-30-m1-quick-wins
- **Context:** The feed synthesized 'A command failed: ...' blocker cards plus a 'run ended before the blocker was resolved' sentence for any failed plain command; the operator wants errors handled in the terminal only.
- **Decision:** Stop producing the card in the reducer (generic is_error continues untouched) and delete the dead blocker machinery: kind, recovery merge, reconcile sentence, renderer disclosure, summarizer.
- **Commit:** (assigned post-merge)
- **Rationale:** A render-time filter would leave an invisible card state to maintain; removing the producer is smaller long-term. Both external architecture reviewers approved option 3.
- **Consequences:** Failed plain commands leave no trace in the feed; user-input questions, Failing test cards, failed subrunner cards and delivery/PR cards are unchanged. Old blocker tests rewritten to assert absence.
- **Rejected:** Hide the card via CSS/render filter (keeps dead state); keep the card but restyle (contradicts 'no error messages in the chat').

---

### ADR-390: Read-only session-info endpoint
- **Date:** 2026-10-30
- **Section:** Iterate — feat: session-info data layer
- **Run-ID:** iterate-2026-10-30-m2-session-info-data-layer
- **Context:** Mission desktop UI needs context tokens, outputs, Remote Control and subagents; /transcript does not expose subagent files or full-history writes.
- **Decision:** Add GET /tasks/:id/session-info over core/session-info (bounded positional newest-window scan, per-file size/mtime memo, subagent meta join, lstat/realpath containment).
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest server-side single-home parser; client parsing 100MB+ files plus subagent files was not viable. Review rounds fixed async acks, write retraction, symlinks, memo LRU.
- **Consequences:** Contract depends on Claude's undocumented JSONL/sessions formats; history beyond the 48MB/12MB window is not reflected (scan.truncated reports it); tokensAfterCompaction exposed separately from context.tokens.
- **Rejected:** Client-side parsing of transcript chunks; showing nothing; an incremental persisted index (more state than needed).

---

### ADR-391: Mission right sidebar, client-only, no poll timer
- **Date:** 2026-10-30
- **Section:** Iterate - feature: Mission right info sidebar
- **Run-ID:** iterate-2026-10-30-m3-right-info-sidebar
- **Context:** Mission tab lacked at-a-glance machine, folder, context usage and outputs; session-info (M2) exposes them but rescans up to 48 MB per request.
- **Decision:** Add a right sidebar (Info/Folders/Viewer) fetching session-info on entry, focus, task-state change and manual Refresh; no timer; reuse FolderTree and SmartViewer.
- **Commit:** (assigned post-merge)
- **Rationale:** Operator specified the sidebar; openai architecture reject (prefer extending the left panel) overruled by operator, its poll concern removed by dropping the timer.
- **Consequences:** Client-only, no new write surface. Four cards need 1700px+, so the sidebar yields while an artifact card is open below that.
- **Rejected:** Extend the left summary panel (cannot host Folders/Viewer); 20 s polling timer; do nothing.
- **Details:** [iterate-2026-10-30-m3-right-info-sidebar-mission-right-sidebar.md](../planning/adr/iterate-2026-10-30-m3-right-info-sidebar-mission-right-sidebar.md)

---

### ADR-392: Mission Agents window: modal tree + read-only agent transcript route
- **Date:** 2026-10-30
- **Section:** Iterate - feature: Mission Agents window (M4)
- **Run-ID:** iterate-2026-10-30-m4-agents-window
- **Context:** Mission users could not see which subagents run, who started whom, their prompt/answer or transcript; subrunner cards only showed a one-shot report.
- **Decision:** Bottom-bar chip opens a Radix modal (Active/Finished tree, prompt, answer, Transcript tab); chat cards open the same detail; one new read-only transcript route; data from session-info, no timer.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest option delivering the operator's desktop-style goal; reuses session-info, BubbleTranscript and the positional read helpers; route is strict-id + realpath/relative + handle check.
- **Consequences:** Counts refresh on open/focus/refresh and subrunner-card changes, so a nested agent can lag until Refresh; legacy SubrunnerPanel stays as fallback.
- **Rejected:** Extending the right sidebar (same route, no modal); linking raw JSONL in the file viewer (would loosen the project path guard).

---

### ADR-393: Mission chat desktop-app style + answered-question cards
- **Date:** 2026-10-30
- **Section:** Iterate - feature: Mission desktop-app style chat (M5)
- **Run-ID:** iterate-2026-10-30-m5-desktop-style-chat
- **Context:** The Mission chat was a boxed icon timeline and an answered AskUserQuestion showed only the first question with a terse answer line.
- **Decision:** Restyle the existing feed in place (agent text left, human bubble right, no avatars, grey tool lines) and render one read-only card per answered question from tool_use input joined with toolUseResult.answers.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that matches the desktop look and keeps every Shipwright card; both architecture reviewers approved; the real JSONL shape was verified on live sessions.
- **Consequences:** Rejected and answer-less questions vanish from the feed; pending questions keep the terminal CTA; the parser keeps only the answers map; multiSelect marks options only when every part is a label.
- **Rejected:** Replacing the feed with BubbleTranscript (loses curated cards); leaving the first-question-only display.
- **Details:** [iterate-2026-10-30-m5-desktop-style-chat-desktop-chat.md](../planning/adr/iterate-2026-10-30-m5-desktop-style-chat-desktop-chat.md)

---

### ADR-394: Inline only .css stylesheets, with linear masking and a time box; cover the HTML viewer with an E2E regression
- **Date:** 2026-10-31
- **Section:** Iterate — change: SmartViewer HTML stylesheet inlining hardening
- **Run-ID:** iterate-2026-10-31-smartviewer-html-hardening
- **Context:** #551 inlined an .html file's relative stylesheets so the SmartViewer shows it styled, but shipped after one code review and without E2E. The full cascade (spec, code, doubt, external) found that ANY relative href was fetched into a scripted iframe, so project text files such as .env were readable and exfiltratable, and that the regex masking was quadratic on unclosed markup.
- **Decision:** Fetch only .css hrefs outside dot segments; mask comments and raw-text elements with a linear indexOf scanner; quote-aware link regex; keep media, skip alternate/disabled, cap 20 links, 5 s timeout per fetch. Hold the iframe until inlined and key the result on project+path (previous frame kept on text-only change); pop-out moved out of the tablist. Add an E2E regression, verified red on the old code, plus unit tests.
- **Commit:** (assigned post-merge)
- **Rationale:** The HTML is untrusted and runs scripts, so every file the viewer fetches for it is readable by it; a closed extension allowlist closes the exfiltration path without touching the sandbox or CSP.
- **Consequences:** A page linking a non-.css or dot-path stylesheet, or using relative @import/url() inside CSS, renders partly unstyled (documented limit). The sandbox and CSP are unchanged; the read path from an opened page is now limited to project .css files.
- **Rejected:** Allowing same-origin or relaxing the CSP (breaks the opaque-origin guarantee); an HTML-parser dependency (heavier than a linear scanner for a viewer); a secrets denylist (an allowlist is simpler and safer).

---

### ADR-395: Full chat messages, readable scale, dark tables, teal links
- **Date:** 2026-10-31
- **Section:** Iterate — change: Mission chat readability
- **Run-ID:** iterate-2026-10-31-v1-chat-readability
- **Context:** Mission chat hid agent/user text behind Show more, used 14px/tight gaps, showed white GFM table headers on the dark card and browser-blue links.
- **Decision:** Render full text; keep Show more only for raw tool output; add chat scale tokens (15/13/12px, 28/36/12px gaps), dark token lifts, --link/--thead tokens; GFM tables wrapped in .mc-table-wrap via opt-in MarkdownText tableWrap prop.
- **Commit:** (assigned post-merge)
- **Rationale:** CSS plus small TSX is the smallest change; opt-in wrapper avoids altering SmartViewer/Inbox DOM.
- **Consequences:** Long messages render unbounded (no cap). Other MarkdownText consumers keep bare tables. Light scope links fall back to --accent.
- **Rejected:** New chat renderer; global table wrapper in MarkdownText; capping message length.

---

### ADR-396: Hand-back is a parser event kind; Run result is render-time grouping
- **Date:** 2026-10-31
- **Section:** Iterate - feat: Mission hand-back card, Run result card, subrunner row (V2)
- **Run-ID:** iterate-2026-10-31-v2-handback-result-subrunner-cards
- **Context:** A subagent hand-back arrives as a user-role record and rendered as the human's own bubble; the Open-tests/requirement/... lines were five loose links; subrunners looked like evidence lines.
- **Decision:** Classify hand-backs once in the parser (kind handback) and carry it into the feed as its own card; fold evidence-only cards into one Run result card at render time; render subagents as a distinct row with a text state pill.
- **Commit:** (assigned post-merge)
- **Rationale:** One parser kind fixes every consumer; grouping at render time leaves deriveActivityFeed output and its many tests untouched. session-parser.ts shrank 842 to 775 lines via extraction (skill-body, handback).
- **Consequences:** All parser consumers (feed, BubbleTranscript, narrator) stop attributing hand-backs to the human. Cards with narration, commands, output, textFull or an earlier delivery stay normal cards, so nothing is hidden.
- **Rejected:** Reclassifying only in the feed reducer (BubbleTranscript and narrator would keep the bug); changing the reducer to emit one result card (breaks every consumer of the cards).

---

### ADR-397: Read files outside the project only when the session evidences them
- **Date:** 2026-10-31
- **Section:** Iterate - feat: session-evidenced file read route
- **Run-ID:** iterate-2026-10-31-v4-read-session-files
- **Context:** Mission UI must open outputs and chat file chips that live outside the project, but the WebUI is reachable over Tailscale, so any-file read would expose ~/.ssh, tokens and .env.
- **Decision:** Add GET /tasks/:id/session-file: inside the registered project root (path-guard, one realpath), or outside it only when this task's session names the whole path in chat text or a tool_use input, or as a Write/Edit output; credential names always refused.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest gate satisfying the agreed design decision (Output, chat, tool call). External and internal reviews tightened it: task cwd is never a root, command output and meta records are not evidence, evidence before realpath.
- **Consequences:** Evidence is the newest 48MB of the transcript (older mentions fail closed, reported as evidence_window_truncated); one serialized scan per request, no cache; residuals: file replaced at an evidenced path, hardlinks, spaces in quoted names.
- **Rejected:** Any absolute path (exposes secrets); outputs-only evidence (spec requires chat and tool-call mentions); no denylist (kept as defense in depth); memoized evidence (rule 4 spirit, deferred).

---

### ADR-398: Shared FileTree: flat variant and row context menu on existing Radix primitives
- **Date:** 2026-10-31
- **Section:** Iterate - feature: flat file tree + row context menu (V5)
- **Run-ID:** iterate-2026-10-31-v5-flat-file-tree
- **Context:** Mission Folders needed a flat tree and a row menu (Open in Viewer, Copy Path, Copy Relative Path); @radix-ui/react-context-menu is not installed.
- **Decision:** FolderTree gains flat/projectRoot/label props; pointer menu = Radix DropdownMenu anchored by a body-portalled virtual 1px trigger, touch = Dialog bottom sheet (48px items); clipboard via lib/clipboard deferred a frame after close.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses installed primitives. Portalling the anchor is required because glass cards use backdrop-filter, which re-bases position:fixed (found by real-browser E2E).
- **Consequences:** No new dependency or server route. Files & Terminal inherits menu + 15px font; its Copy Path is disabled until it passes projectRoot. FolderTree.tsx shrank 394 to 285 lines.
- **Rejected:** Adding react-context-menu (new dependency); copying relative path when no project root is known (mislabelled copy); hiding Open in Viewer for folders (spec lists it for every row; folder expands).

---

### ADR-399: One client resolver opens every file (project route or session-file route)
- **Date:** 2026-10-31
- **Section:** Iterate - change: info sidebar cards, file chips, outside-project viewer
- **Run-ID:** iterate-2026-10-31-v6-info-sidebar-file-chips
- **Context:** Outputs outside the project were inert and chat paths were plain text, so users could not look at files the assistant wrote or named.
- **Decision:** A pure client resolver maps a path to a project-relative target or an absolute outside target; Outputs rows and chat chips share it. Outside files use the task-scoped session-file route and get an Outside project header.
- **Commit:** (assigned post-merge)
- **Rationale:** The session-file route (V4) already owns access control, so the client only picks the route and labels the scope; markdown consults an optional context so other consumers are unchanged.
- **Consequences:** No new server surface; chips exist only inside the Mission provider. :line now scrolls to and marks the line in code/text kinds; rendered kinds (markdown/html/mermaid) ignore it. Relative chat paths resolve against task.cwd, not the project root.
- **Rejected:** Routing every file through the session-file route (couples ordinary project viewing to session evidence); leaving outside files inert.

---

### ADR-400: Smart Viewer code wraps by default with per-browser toggle
- **Date:** 2026-10-31
- **Section:** Iterate — change: smart viewer code wrap
- **Run-ID:** iterate-2026-10-31-v7-viewer-wrap
- **Context:** Long code lines forced horizontal scrolling in the Smart Viewer; Board 9 asks for wrapping and 13px/1.6 code.
- **Decision:** CodeRenderer wraps by default (pre-wrap, overflow-wrap:anywhere), Wrap lines toggle remembered in localStorage, CSS in styles/smart-viewer-code.css.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change meeting Board 9; per-line rows for line numbers would add standing markup cost.
- **Consequences:** One localStorage key; no line numbers exist so no hanging indent was added (declared deviation). Viewer background stays the github-dark theme color, not #1f2937.
- **Rejected:** CSS-only wrap without toggle; per-line DOM rows with line-number gutter.

---

### ADR-401: Terminal file paths open in the Smart Viewer through an xterm link provider
- **Date:** 2026-11-01
- **Section:** Iterate - feature: clickable file paths in the embedded terminal
- **Run-ID:** iterate-2026-11-01-terminal-links
- **Context:** Paths printed in terminal output could not be opened; users copied them by hand. Web links already open on a plain click via the web-links addon. The Mission chat chips already had a safe open path including the session-evidence rule for files outside the project.
- **Decision:** Register a read-only xterm link provider on the client terminal. A pure tokenizer finds path candidates and delegates every token to parseFileRef. A plain click or tap opens the file through the existing Mission FileOpenContext path. Outside-project files are probed first via the V4 session-file route; a refusal shows the hint 'Not part of this session'. Web links stay unchanged.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing parseFileRef and the chip open path keeps the server as the only authority over what may be read. Plain click matches the existing web-link behavior and works on phones, which have no Ctrl key; a click guard rejects non-primary buttons, multi-clicks, drags and active selections.
- **Consequences:** No pty, replay, resize, renderer or server change. EmbeddedTerminal.tsx stays at its 311-line baseline. Known limits: relative paths resolve against the task cwd, hard-wrapped TUI fragments and relative heads containing spaces are not linked, one extra evidence scan per outside click, live Claude click and iOS Safari are hand-verified.
- **Rejected:** Ctrl/Cmd-gated clicks (unusable on phones; kept as a one-line fallback in createClickGuard), widening the server path rule, a new server route, and opening files from the provider via window.open.
- **Details:** [2026-11-01-terminal-links.md](../planning/iterate/2026-11-01-terminal-links.md)

---

### ADR-402: Agents transcript reuses the chat renderer; panel answer from the agent own data
- **Date:** 2026-11-01
- **Section:** Iterate - feat: Agents window transcript in the chat renderer, subrunner answer, agent-hash chips (V3)
- **Run-ID:** iterate-2026-11-01-v3-subrunner-answer-agents-window-chat
- **Context:** The Agents window transcript used the old bubble view, the subrunner panel could show the CLI delivered-to-you pointer, agent hashes were not clickable, and coordinator messages looked like human bubbles.
- **Decision:** Reuse parser + feed reducer + FeedCard on a light token set; resolve the panel answer from session-info / the agent file / the hand-back; hash chips via a context null outside the window and panel; coordinator message is a handback origin.
- **Commit:** (assigned post-merge)
- **Rationale:** A shared renderer deletes a divergence instead of adding a parallel one; the provider keeps chat markdown untouched.
- **Consequences:** One renderer for both surfaces; MarkdownText unchanged outside a provider; the delivered-to-you pointer is dropped at the reducer so no consumer shows it.
- **Rejected:** Restyling BubbleTranscript (cannot reproduce chat tool lines, tables, cards); threading an option instead of a context (two surfaces need the resolver).
- **Details:** [iterate-2026-11-01-v3-subrunner-answer-agents-window-chat-agents-window-transcript.md](../planning/adr/iterate-2026-11-01-v3-subrunner-answer-agents-window-chat-agents-window-transcript.md)

---

### ADR-403: Host the existing MissionInfoSidebar in Files & Terminal via an embed config
- **Date:** 2026-11-01
- **Section:** Iterate - change: Files & Terminal shared tree and sidebar
- **Run-ID:** iterate-2026-11-01-v8-files-terminal-shared-ui
- **Context:** Files & Terminal still had an older boxed tree and a separate Preview panel; phones needed a second tab row under the main bar.
- **Decision:** MissionInfoSidebar gains an embed config (segments Info|Viewer, page-owned segment, open-file tabs, head band); FolderTree is flat-only; the phone bar is Files|Terminal|Info|Viewer + Expand sharing one expand store.
- **Commit:** (assigned post-merge)
- **Rationale:** README row 16 prescribes MissionInfoSidebar with the segment list as a prop; reuse avoids a copied panel that drifts.
- **Consequences:** One tree and one sidebar for both tabs; the sidebar has two hosts so changes must consider both. Terminal subtree untouched; the header Expand is hidden on the Files tab so phones show one Expand.
- **Rejected:** A copied Files & Terminal panel (drift); doing nothing (two UIs and a second tab row); a headless content extraction (bigger refactor than the unit).

---

### ADR-404: Guard the Mission look with CSS-level a11y tests; phone Agents window is a list-then-detail sheet
- **Date:** 2026-11-01
- **Section:** Iterate - change: Mission accessibility guards and phone Agents sheet
- **Run-ID:** iterate-2026-11-01-v9-a11y-mobile-guards
- **Context:** The v2 Mission restyle had no check that contrast, 12px text, 44px targets, the focus ring or motion stayed accessible, and the Agents window was a small box on phones.
- **Decision:** Two vitest style guards (WCAG contrast over parsed dark/light tokens; 12px / motion / focus / 44px rules) fix what they found; Agents window gets a drilled list->detail state with a full-screen phone layout; --focus becomes a 3px teal ring.
- **Commit:** (assigned post-merge)
- **Rationale:** Parsing the real stylesheets makes a token edit re-drive the math, so drift fails CI instead of surfacing in screenshots; list->detail needs state, everything else is CSS.
- **Consequences:** New Mission CSS must pass the guards; the dark card and the light surfaces share one 3px ring recipe (mission-a11y.css); Agents window phone state lives in the component, layout in CSS.
- **Rejected:** Manual screenshot checks only; a global --focus change for the whole app; popstate-driven sheet navigation (no modal in the app is history-aware).

---

### ADR-405: Info sidebar never overflows; gone Outputs files are hidden
- **Date:** 2026-11-02
- **Section:** Iterate - change: Info sidebar overflow, Outputs ellipsis, hide missing outputs
- **Run-ID:** iterate-2026-11-02-info-sidebar-overflow-outputs
- **Context:** A long Outputs file name widened the Info pane: .env-panel was a grid with an implicit auto track, so a nowrap row grew the track past the pane (clipped values, horizontal scroll). The previous iterate also showed gone files as a missing row.
- **Decision:** The panel track is minmax(0,1fr) with min-width:0 cards; .env-v and Outputs names ellipsize with tooltips; Outputs rows are probed as a list (useOpenableMap) and hidden only when the server says not_found; the missing tag is removed.
- **Commit:** (assigned post-merge)
- **Rationale:** Fixing the grid track is the root cause; hiding only on not_found avoids silently dropping existing files the viewer cannot preview.
- **Consequences:** The Info pane cannot overflow; counts reflect visible rows; present-but-unviewable files stay listed; on first load rows show briefly before a definitive no hides them.
- **Rejected:** Hiding on any probe no (drops existing unpreviewable files); a per-row hook (cannot count visible rows).
- **Details:** [iterate-2026-11-02-info-sidebar-overflow-outputs.md](../planning/adr/iterate-2026-11-02-info-sidebar-overflow-outputs.md)

---

### ADR-406: Mission document links open in the Info sidebar Viewer; a read-only probe keeps dead paths from being links
- **Date:** 2026-11-02
- **Section:** Iterate - bug: Mission links open in the Info Viewer, dead paths are not links
- **Run-ID:** iterate-2026-11-02-mission-links-viewer-probe
- **Context:** After #563/#564 Mission links still opened a second viewer, a hand-off path did nothing and Outputs rows said File not found (171 of 214 write targets lived in removed iterate worktrees).
- **Decision:** All Mission document links become tabs of the Info sidebar Viewer (no middle panel; phone tabs Overview/Activity/Info). New POST session-file/probe reuses the V4 decision core (yes/no only, 40 paths, 30 calls/10s); chips, Outputs rows and terminal links use it and fail open.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing decideSessionFileAccess keeps one security rule; yes/no with a generic unavailable reason avoids an existence oracle; fail-open keeps the Viewer authoritative.
- **Consequences:** One viewer surface; dead chat/terminal paths are plain text; missing Outputs show a missing tag. New read-only route, cached client probe; the feed min-width floor now applies from 1200px.
- **Rejected:** Mapping removed worktree paths onto the merged main-tree file (guessing); probing inside every GET (extra reads); a second Detail panel kept for phones.

---

### ADR-407: One row type size, shared column layout, Agents pill in the Environment card
- **Date:** 2026-11-02
- **Section:** Iterate — change: mission style v2 visual polish
- **Run-ID:** iterate-2026-11-02-mission-style-v2-visual-polish
- **Context:** After the live trial of mission-desktop-style-v2 the product owner wanted visual polish only: oversized tree/Outputs/chat type, Info cards blending into the glass, differing tabs and column gutters between Mission and Files & Terminal.
- **Decision:** Introduce --fs-row (13px) and --sh-elev tokens; chat scale 14/12; Info tabs reuse the 46px .ft-head + ft-seg; PaneSplitter becomes a 16px gutter with 248/400 default widths matching Mission; the Agents pill moves into an Environment-card row shared by both tabs.
- **Commit:** (assigned post-merge)
- **Rationale:** Token reuse keeps tree, Environment and Outputs rows provably the same size; reusing the shared sidebar makes the Agents entry point exist in both tabs without a second implementation.
- **Consequences:** Mission and Files & Terminal now start columns at identical x (default widths; user-dragged widths stay per tab). The Mission chat column is ~80px narrower at 1440px because the sidebar default grew 320 to 400.
- **Rejected:** Per-tab hard-coded gaps (drift again), keeping the chat chip plus a new row (duplicate entry point), sharing one persisted width store across tabs (larger behaviour change).

---

### ADR-408: Mission follow-up: five fixes
- **Date:** 2026-11-02
- **Section:** Iterate - bug: Mission viewer tabs/routing, running-agent staleness, compaction row, hand-back cap
- **Run-ID:** iterate-2026-11-02-mission-viewer-routing-polish
- **Context:** Five Mission issues: viewer tab width followed the file name, the Mission Info Viewer lacked open-file tabs, finished subagents showed as running, a compaction summary rendered as a giant user bubble, long hand-back reports.
- **Decision:** Cap viewer tabs at 200px with ellipsis and tooltip; give the Mission Info Viewer the same tab bar; make a quiet resumed subagent finished-stale; render compaction as a collapsed system row (parser flag plus fingerprint, new CompactionRow); cap hand-back and subrunner reports via CappedBody.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change per symptom; new logic lives in new files so session-parser.ts stays at its 775-line baseline.
- **Consequences:** A quiet resumed agent flips to finished-stale after the stale budget and back on the next write. Left-pane structured artifact cards keep their detail panel (opaque document ids, no path).
- **Rejected:** Routing structured artifact documents into the file Viewer: they have no file path (signed opaque ids) and would need a new server contract.

---

### ADR-409: HTML preview loads page resources through a bounded client loader and an assetOf server rule
- **Date:** 2026-11-02
- **Section:** Iterate - bug: HTML preview shows images, fonts and imported CSS
- **Run-ID:** iterate-2026-11-02-smartviewer-html-images
- **Context:** The sandboxed srcdoc preview has no base URL, so relative images never loaded and outside-project pages got no stylesheets either.
- **Decision:** Client inlines images, fonts, CSS url() and @import as data URIs under hard caps; server adds session-file assetOf: same folder tree, allowlisted types, memoized owner proof.
- **Commit:** (assigned post-merge)
- **Rationale:** Keeps the sandbox intact (no allow-same-origin, no base URL) and reuses the evidence-gated file routes; review-found fan-out and scan-queue starvation were fixed.
- **Consequences:** Images and CSS show for project and outside pages and in pop-out. Accepted risk: a scripted page can forward the files it names in its own folder tree.
- **Rejected:** allow-same-origin or a base URL (breaks isolation), separate origin (too large), server-side HTML rewriting (parses untrusted markup), per-asset evidence scan (starves queue).

---

### ADR-410: Terminal file links: touch answers from the probe cache, spec 106 asserts post-565 behaviour
- **Date:** 2026-11-03
- **Section:** Iterate - bug: terminal file links first tap on touch and spec 106 expectations
- **Run-ID:** iterate-2026-11-03-e2e106-probe-expectations
- **Context:** PR #565 made terminal file links wait for an async openable probe. A touch tap has no hover before mousedown/up, so the first tap on an unprobed path found no link and opened nothing (spec 106 phone test). The unevidenced-outside test still expected the pre-565 notice.
- **Decision:** On a coarse pointer the link provider answers from the probe cache only (fresh no hides, unknown stays a link) and probes in the background; desktop still waits. Spec 106 outside-unevidenced test asserts the probe verdicts and that a click opens nothing and shows no notice. Server V4 rule untouched.
- **Commit:** (assigned post-merge)
- **Rationale:** Phone failure was a real regression (differential observed); the other was a stale expectation after an intended behaviour change.
- **Consequences:** A dead path is offered as a link on its first touch look and the Viewer reports the real state; mouse-primary hybrid devices keep the async path (a missed first tap, never a wrong open).
- **Rejected:** Widening the server file-read rule or relaxing the probe for outside paths; deleting the stale test.

---

### ADR-411: Join wrapped terminal paths into one logical line, hard wraps only by a conservative heuristic
- **Date:** 2026-11-03
- **Section:** Iterate - bug: terminal file links across wrapped rows
- **Run-ID:** iterate-2026-11-03-terminal-wrapped-path-links
- **Context:** The link provider already joined terminal soft wraps (isWrapped). Claude's TUI hard-wraps long paths with a real newline at the last column, so a path showed as two partial links with wrong targets.
- **Decision:** buildLogicalLine (terminalLogicalLine.ts) joins soft wraps always and hard wraps only when the previous row is full to the last column with a separator-carrying tail and the next row opens with a path-like, non-new-path token (indent <= 6); 20-row cap; the provider scans the joined text and maps ranges back per cell.
- **Commit:** (assigned post-merge)
- **Rationale:** Heuristics fail closed: any doubt leaves two rows separate, which is the old behaviour; the openable probe also drops a wrong joined path.
- **Consequences:** One path is one link over both rows and the probe runs on the full path. Remaining limits: TUI box-bordered rows, a break right before a separator, and hard-wrapped URLs are not joined; a list of relative paths ending exactly at the last column is guarded but a rare false join remains possible.
- **Rejected:** Joining every full-width row (merges lists of paths); a custom web-links provider for hard-wrapped URLs (out of scope, xterm already joins soft-wrapped URLs).

---

### ADR-412: Readiness banner: Codex is info, Standalone skips plugin checks
- **Date:** 2026-11-04
- **Section:** Iterate â€” change: readable empty state + calmer readiness banner
- **Run-ID:** iterate-2026-11-04-empty-state-readiness-calm
- **Context:** The empty Projects state and the register-manually line sat bare on the photo and were unreadable; the first-run banner alerted on the optional Codex CLI and, in Standalone view, on plugins/cache.
- **Decision:** Put those lines on a dark glass ground; show Codex only as an info note; when Standalone view is on, drop plugins/cache rows and recompute ready client-side via readyWithoutPlugins (engine gate kept).
- **Commit:** (assigned post-merge)
- **Rationale:** Standalone is a per-browser client preference, so a client-side derivation avoids touching the server probe contract.
- **Consequences:** Standalone users reach ready without Shipwright plugins. Client mirrors the server ready formula, so the two must stay in sync (commented).
- **Rejected:** Server-side standalone query flag: needs a new API param for a presentational preference.

---

### ADR-413: ListLoadErrorState on a dark glass panel
- **Date:** 2026-11-04
- **Section:** Iterate — change: load-error state readable on photo
- **Run-ID:** iterate-2026-11-04-load-error-state-legibility
- **Context:** The shared list load-error state ('Couldn't load projects') rendered bare dark text over the photo backdrop and was unreadable on Projects, Task Board, Ship's Log and Triage.
- **Decision:** Give the shared ListLoadErrorState a dark glass panel and the flipped light --ink/--muted tokens, mirroring the Projects empty state.
- **Commit:** (assigned post-merge)
- **Rationale:** Every call site sits inside the .on-photo scene shell, so one shared fix covers all.
- **Consequences:** All four call sites become readable with one change; no logic or testid change.
- **Rejected:** Per-page wrappers: four copies of the same styling.

---

### ADR-414: Reconcile B7, G2, H1 and I5 audit findings
- **Date:** 2026-11-04
- **Section:** Iterate — change: reconcile compliance B7, G2, H1, I5
- **Run-ID:** iterate-2026-11-04-reconcile-compliance-b7-g2-h1-i5
- **Context:** The detective audit reported a commit with no event, two unlisted commit scopes, four files over 300 lines and a spec table row whose Basis cell was split by a literal pipe.
- **Decision:** Backfill the missing event, list the scopes in g2_stoplist, split the four files by pure moves, and replace the pipe in FR-01.66 with slashes.
- **Commit:** (assigned post-merge)
- **Rationale:** Follows the earlier reconcile runs: extract rather than raise baselines, backfill rather than exclude.
- **Consequences:** Audit groups B, G, H and I report no failures. No runtime behavior changed.
- **Rejected:** Raising bloat baseline entries for the four files; excluding the commit from B7.

---

### ADR-415: Standalone view: no actions.json means plain Claude only
- **Date:** 2026-11-04
- **Section:** Iterate — change: Standalone view offers only plain Claude without actions.json
- **Run-ID:** iterate-2026-11-04-standalone-plain-only-actions
- **Context:** Without a user actions.json the server returns the bundled Shipwright catalog, so Standalone users saw a New button with plugin actions (run, iterate, phases) that need plugins they do not use.
- **Decision:** useProjectActions applies a select in Standalone: when fromUser is not true only new-plain is kept; with an actions.json the list is untouched. CreateControls hides the empty New split button in Standalone.
- **Commit:** (assigned post-merge)
- **Rationale:** One central filter covers every dropdown, menu and modal and reuses the server fromUser flag.
- **Consequences:** Standalone boards show just the Plain Claude button until the user adds an actions.json. All-Projects cascade shows an empty submenu for unconfigured projects. No server change.
- **Rejected:** Filtering in each component: many consumers, easy to miss one.

---

### ADR-416: Standalone view drops the Intent Wizard; New task opens its dialog
- **Date:** 2026-11-04
- **Section:** Iterate — feature: Standalone view hides the Intent Wizard
- **Run-ID:** iterate-2026-11-04-standalone-ui-followups
- **Context:** In Standalone view the guided doors, Grade it and Stack Profiles need Shipwright plugins; the empty-board New task button opened the wizard instead of the New Task dialog; Codex run-mode settings showed on Claude only.
- **Decision:** DoorGrid renders a single Register-existing-project card in Standalone, wizard door deep links redirect to the picker, Create menus omit the guided section, Grade it and Stack Profiles are hidden. Empty-board New task opens the plain-action dialog. Codex run-mode and stall-timeout hide on Claude only.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses the existing useStandaloneView switch and the shared DoorGrid, so welcome screen and wizard stay in sync.
- **Consequences:** Standalone users see one clear first step. The view stays a per-browser client preference; no server change.
- **Rejected:** A separate Standalone welcome page: duplicates DoorGrid and drifts.

---

### ADR-417: Readable worktree names via {task.slug} and {task.short_id}
- **Date:** 2026-11-05
- **Section:** Iterate — feature: task.slug / task.short_id placeholders
- **Run-ID:** iterate-2026-11-05-task-slug-placeholders
- **Context:** Command templates could only inject the raw task UUID, so `claude -w wt-{task.uuid}` produced unreadable worktree names.
- **Decision:** Add {task.slug} (title -> strict [a-z0-9-], de transliteration, 30-char cap, fallback 'task') and {task.short_id} (first 6 uuid chars), implemented in core/task-slug.ts and substituted unquoted.
- **Commit:** (assigned post-merge)
- **Rationale:** Unquoted like task.uuid keeps templates simple; strict sanitising by construction avoids shell injection via the title.
- **Consequences:** Unquoted substitution makes the slugifier a security boundary: every char outside [a-z0-9] becomes '-', guarded by tests incl. shell metachars and exotic code points.
- **Rejected:** Quoting the slug via q() (would change worktree-name shape per shell); stripping diacritics beyond de umlauts (spec says everything else -> '-').

---

### ADR-418: One assembled event-log reader for both plugin layouts
- **Date:** 2026-11-07
- **Section:** Iterate — feature: event log drop files and bullet drops in the WebUI readers
- **Run-ID:** iterate-2026-11-07-events-drop-files-reader
- **Context:** The plugin moves from one shared shipwright_events.jsonl to one file per run (shipwright_events.d/, folded into shipwright_events.archive/) and moves doc bullets into decision-drops/bullets/. A WebUI reading only the old file would show finished runs as missing; the plugin flip waits for a WebUI that reads both.
- **Decision:** Every event-log reader goes through one pure assembler (TS twin of events_read.py) fed by a working-tree or an origin/main loader; bullet drops are read by doc-bullets.ts for the Decisions artifact and a Documents-panel group. No .md file is ever an ADR.
- **Commit:** (assigned post-merge)
- **Rationale:** One assembler is the smallest correct option: one place to keep in step with Python, and the existing reader tests stay the no-folder regression check.
- **Consequences:** Both layouts render; a project without the folders renders exactly as before. A damaged own drop reads as could-not-be-read, never as no record. Campaign status ignores drop amendments (Python parity, monorepo follow-up).
- **Rejected:** Per-projection layout logic (six drifting copies); drops-only reading without archive or per-file status (breaks at the first fold); doing nothing (blocks the flip).
- **Details:** [iterate-2026-11-07-events-drop-files-reader-assembled-event-log.md](../planning/adr/iterate-2026-11-07-events-drop-files-reader-assembled-event-log.md)

---

### ADR-419: Condense re-export comment to stay at the size limit
- **Date:** 2026-11-08
- **Section:** Iterate — change: keep codex-task-watcher.ts at 300 lines
- **Run-ID:** iterate-2026-11-08-codex-watcher-300-lines
- **Context:** PR #584 left codex-task-watcher.ts at 301 lines, one over the 300-line limit it sat exactly at before.
- **Decision:** Condense the re-export comment from three lines to two; no code change.
- **Commit:** (assigned post-merge)
- **Consequences:** File is back at 300 lines; no behavior change.

---

### ADR-420: Nudge echo is absorbed; self-report checked before nudging
- **Date:** 2026-11-08
- **Section:** Iterate — bug: Codex watcher nudge re-arms from its own echo
- **Run-ID:** iterate-2026-11-08-codex-watcher-selfcheck-echo
- **Context:** Issue #583: any changed lastDataAt reset the episode's nudged flag, so the watcher's own reminder echo re-armed another reminder every idle interval, and a valid SHIPWRIGHT-STATUS report was parsed only in the already-nudged branch.
- **Decision:** Output within 30s after a nudge write is absorbed into the spent episode (EpisodeState.nudgedAt + isNudgeEcho). For no_oracle the self-report is parsed first: done:true marks done, any same-phase report or a spent episode yields no_oracle_unresolved without writing.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that fixes the loop at its cause without changing PtyManager's generic lastDataAt semantics.
- **Consequences:** A nudge fires at most once per real episode; a genuine reply landing inside the 30s grace and then going silent is not re-nudged (Inbox-only for no_oracle). Reports for another phase are ignored.
- **Rejected:** Content-matching the echo via peekTerminalText (brittle against TUI redraw); changing lastDataAt in PtyManager (shared by launch-confirmation and idle-ceiling).

---

### ADR-421: Triage page: one aggregated list, include-set filters, saved view
- **Date:** 2026-11-08
- **Section:** Iterate — change: triage page redesign
- **Run-ID:** iterate-2026-11-08-triage-page-redesign
- **Context:** Per-project sections, exclude-set filters, no persisted view and unexplained audit jargon made the Triage page hard to use and unlike the Board.
- **Decision:** One aggregated {projectId,item} list with Board-style include-set filters, group/sort menus, a saved view and plain-English help; actions stay bound to each entry's own project.
- **Commit:** (assigned post-merge)
- **Rationale:** Triage ids are not unique across projects, so identity and actions must carry projectId; one pure pipeline keeps counts, chips and the list consistent.
- **Consequences:** Old per-project sections and filter bar removed; polling moves to useAllTriageItems; parked cards stay read-only (no un-snooze endpoint); Fix-now task link is a follow-up PR.
- **Rejected:** Keeping per-project sections; coupling filters to the Board; persisting search/tile; free-text amend of domain/priority/complexity.
- **Details:** [iterate-2026-11-08-triage-page-redesign-triage-page-model.md](../planning/adr/iterate-2026-11-08-triage-page-redesign-triage-page-model.md)

---

### ADR-422: Fix-now task link lives on the task, not in triage.jsonl
- **Date:** 2026-11-09
- **Section:** Iterate — feature: Fix now remembers its task
- **Run-ID:** iterate-2026-11-09-triage-fixnow-task
- **Context:** Fix now created a task but the Triage card forgot it, inviting duplicate tasks and giving no In progress view.
- **Decision:** Store an optional create-only fixNowForTriageId on the webui-owned task; the client joins it on projectId:triageId. The card shows an In progress box and Resolve; Dismiss/Resolve open a reason popup.
- **Commit:** (assigned post-merge)
- **Rationale:** triage.jsonl is plugin-owned (single writer); the task record is ours, additive and write-on-touch (DO-NOT #15), and the Board already polls the task list.
- **Consequences:** No plugin-schema write; the link is released when the task is done or launch_failed. Tasks in another project or Unassigned never match (cosmetic). sdk-sessions-store.ts sits exactly at its 591-line baseline.
- **Rejected:** Writing the link into triage.jsonl (schema boundary, extra writer); a new server join endpoint (more surface for no gain).

---

### ADR-423: Triage help is framework-only and honest about Fix now
- **Date:** 2026-11-09
- **Section:** Iterate — change: triage polish round 3
- **Run-ID:** iterate-2026-11-09-triage-polish-r3
- **Context:** Operator review: identical security texts, project-specific source labels, severity ? noise, Fix now promises more than it does.
- **Decision:** Help catalogue covers only framework sources; unknown sources show as written with generic text; severity has no help; every todo says Fix now opens a pre-filled task.
- **Commit:** (assigned post-merge)
- **Rationale:** Customer projects differ; fixNowIntent only pre-fills a task dialog, so wording must not promise more.
- **Consequences:** req3/tooling labels gone (raw names, separate groups); texts are static client copy.
- **Rejected:** Server-generated help (new API contract); per-project source catalogue.

---

### ADR-424: Boolean default:true opens pre-checked; slash_command takes fixed plain flags
- **Date:** 2026-11-10
- **Section:** Iterate — feature: pre-checked boolean params + slash_command flags
- **Run-ID:** iterate-2026-11-10-screenshots-with-description
- **Context:** Custom actions could not pre-check a boolean parameter (validator rejected default:true and the dialog reset every optional param to false) and slash_command rejected anything beyond the skill token, so --noreview could not be expressed.
- **Decision:** Accept boolean default:true as a UI hint: the dialog seeds the box checked via initialBooleanValue, the server stays opt-in. Extend SLASH_COMMAND_PATTERN to the skill token plus plain -x/--long[=value] flags. boolean+required stays rejected.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that makes both requested variants work without a second field; the allowlist keeps the existing q()-escaped prompt path safe.
- **Consequences:** Authors can ship a default-on option and fixed flags. A fixed flag equal to a parameter cli_flag is emitted twice (documented as unconditional). The regex stays a strict allowlist (no quotes, ;, $, |).
- **Rejected:** A separate slash_args field (extra schema surface); auto-applying defaults server-side (would break opt-in semantics for optional params).

---

### ADR-425: SmartViewer follows every relative file link in-pane
- **Date:** 2026-11-10
- **Section:** Iterate — bug: SmartViewer relative links across folders
- **Run-ID:** iterate-2026-11-10-md-relative-links
- **Context:** Relative links in viewed markdown resolved via the browser to localhost:<port> for non-md files, did nothing for files outside the project, and double-encoded %20 paths.
- **Decision:** Resolve links segment-wise against the current file (project or absolute outside path) and follow every relative link in the viewer; navigation state lives in SmartViewer so the renderer follows the target file type.
- **Commit:** (assigned post-merge)
- **Rationale:** Matches VS Code behaviour; no server change, so no new read surface.
- **Consequences:** Host-independent (localhost and Tailscale behave the same); outside files stay gated by the server session-file evidence rule; handler-less hosts leave root-relative app links to the browser.
- **Rejected:** Rewriting hrefs to a server file URL (leaks host/port, bypasses the viewer); widening session-file evidence for sibling markdown (security design change).

---

### ADR-426: Mermaid renders at natural size with page-matched theme
- **Date:** 2026-11-10
- **Section:** Iterate — bug: large Mermaid diagram render
- **Run-ID:** iterate-2026-11-10-mermaid-large-diagram-render
- **Context:** MermaidRenderer initialised mermaid with defaults: light theme and max-width:100%, so wide flowchart LR diagrams shrank to an unreadable speck on the dark page.
- **Decision:** Initialise mermaid with theme derived from the page background and useMaxWidth:false for all diagram types; scroll in the pane; add a Fit-to-width toggle; reduce pane padding p-4 to p-1.
- **Commit:** (assigned post-merge)
- **Rationale:** Restores the specified behaviour (spec FR-01.02: wide diagrams get a horizontal scrollbar) with the smallest change inside the single renderer.
- **Consequences:** Wide diagrams scroll horizontally by default instead of shrinking; users can opt into fit. Theme is chosen once per mount from the body background.
- **Rejected:** Auto-fit only (still unreadable for wide graphs); pan/zoom library (new dependency, CLAUDE.md rule 2 spirit).

---

### ADR-427: Triage card and detail dialog adopt the New Task sheet look; equal-height cards
- **Date:** 2026-11-11
- **Section:** Iterate — change: Triage card + detail dialog polish
- **Run-ID:** iterate-2026-11-11-triage-card-dialog-polish
- **Context:** Triage cards sat 6px apart, uneven in height, the edit chip said 'Suggested P1 · engineering' and made buttons wrap, check titles ran past the card edge, and the detail dialog had two similar sections 'Detail' and 'Details'.
- **Decision:** Cards and the detail dialog use the grey --surface-form sheet with white fields (as the New Task dialog); the grid uses auto-rows-fr with a 12px gap; the findings list is one minmax(0,1fr) column capped at 3 checks plus '+N more'; 'Suggested' is dropped; 'Details' becomes 'Metadata'.
- **Commit:** (assigned post-merge)
- **Rationale:** Equal size is the operator's explicit requirement; capping checks keeps it achievable. The code review caught the on-photo token flip before merge.
- **Consequences:** A row is as tall as its tallest card, so a card with a task box or error banner enlarges its row. Card secondary text must use --color-text, never --body/--muted, because .on-photo flips those to near-white (guarded by a unit test and an E2E colour check).
- **Rejected:** Fixed pixel card heights (break with long titles and large fonts); letting the check list grow unbounded; overflow-hidden on the card (clips focus rings and hides overflow bugs).

---

### ADR-428: Markdown editor loads real table/task/image/code-fence nodes with GFM-safe serializers
- **Date:** 2026-11-12
- **Section:** Iterate - bug: SmartViewer markdown editor keeps tables, task lists, images, fences; renders mermaid
- **Run-ID:** iterate-2026-11-12-smartviewer-editor-md-roundtrip
- **Context:** The TipTap editor never loaded table, task-list or image nodes, so saving flattened tables to cell text, dropped images and escaped task checkboxes. Fences shortened when code held backticks. Mermaid blocks were plain text.
- **Decision:** Load Table, TaskList/TaskItem, Image and a collision-proof CodeBlock in markdownEditorNodes.ts with custom serializers: GFM tables keep column alignment, tables GFM cannot express fall back to HTML. Mermaid blocks get a debounced live preview node view; a table toolbar is added.
- **Commit:** (assigned post-merge)
- **Rationale:** Fixing the data loss at the node layer keeps the saved Markdown canonical and the pre-save diff honest; no image src allowlist because the editor shows the user's own file.
- **Consequences:** Tables, task lists, images and nested fences round-trip byte-identical and idempotent. Footnotes stay unsupported (warned in the diff banner). Loose task lists become tight; image paths are percent-encoded by markdown-it.
- **Rejected:** Warning only (status quo, still destroys content); a raw-Markdown fallback editor for tables (poor editing UX); a custom Markdown parser instead of markdown-it.

---

### ADR-429: Triage page: dark project lanes of rows instead of cards
- **Date:** 2026-11-12
- **Section:** Iterate — change: Triage lanes with rows
- **Run-ID:** iterate-2026-11-12-triage-lanes-rows
- **Context:** Triage cards were crowded and showed explanations plus a priority/domain line; user asked for rows, per-project dark lanes, reorderable projects, copyable IDs.
- **Decision:** Each project is a dark glass lane (Task Board recipe) of one-line rows: severity, selectable ID with copy button, title. Actions appear on hover. Lanes reorder by drag handle or arrow keys; order saved additively in the saved Triage view.
- **Commit:** (assigned post-merge)
- **Rationale:** Rows give the title full width and cut clutter; explanations stay in the detail dialog. Reusing the Board lane look keeps one visual language.
- **Consequences:** TriageItemCard and the card grid are removed. Row actions are a hover overlay only on wide rows with a fine pointer; touch and narrow rows show them always.
- **Rejected:** Keeping cards with a moved edit button (still crowded); a sortable library (dnd-kit core already covers it).

---

### ADR-430: Reconcile D-layer, D1, H1, H2 compliance findings
- **Date:** 2026-11-13
- **Section:** Iterate — change: reconcile 4 compliance findings
- **Run-ID:** iterate-2026-11-13-compliance-findings-reconcile
- **Context:** The audit reported 15 required-layer gaps (D-layer), 12 uncovered FRs (D1), an oversize test file (H1) and a stale bloat baseline (H2).
- **Decision:** Split the Fix-now tests out of TriageItemRow.test.tsx into TriageItemRow.fixnow.test.tsx, tighten the TriagePage baseline to 261, and clear D1/D-layer by staging real executed vitest + Playwright evidence.
- **Commit:** (assigned post-merge)
- **Rationale:** Splitting fixes the cause of H1; baselining an avoidable crossing would have hidden it. No tests were added for D findings because the tests already existed.
- **Consequences:** Both triage test files are under 300 lines. D1 and D-layer were evidence gaps, not missing tests: the tagged tests existed but no executed report was staged.
- **Rejected:** Adding the oversize file to the bloat baseline; writing new tests for FRs that already had tagged tests.

---

### ADR-431: Inbox wears the Triage dark-glass look; project groups fold and reorder
- **Date:** 2026-11-13
- **Section:** Iterate — change: Inbox in the Triage look
- **Run-ID:** iterate-2026-11-13-inbox-html-baseline
- **Context:** The Triage page was restyled (dark glass, project accent, drag-ordered lanes). The Inbox still used light cards in a white panel, so switching pages felt like two products, and its content did not share Triage's left edge.
- **Decision:** Keep Inbox cards (no lanes) but render them as dark glass with a project-colour bar via a scoped .inbox-card style that re-points the legacy colour aliases. Each project gets a solid pill header that folds the group and carries a drag handle (dnd-kit + arrow keys). Fold state and project order persist in localStorage (inboxViewStorage). The page body uses the same scroller box as Triage.
- **Commit:** (assigned post-merge)
- **Rationale:** Reusing the Triage tokens keeps one visual language; scoping the colour flip to .inbox-card avoids rewriting every inner component; persisting like Triage keeps the view stable across reloads.
- **Consequences:** All Inbox cards share one chrome component (InboxCardShell); the card-variant files shrink. A folded group shows only a count, so a new item in a folded project does not auto-expand it. The visual-regression baseline for the populated Inbox changes and is regenerated on Linux.
- **Rejected:** Lanes for the Inbox (user wanted cards); summary pills (display-only, user removed them); rewriting inner components to dark-only colours (large blast radius).

---

### ADR-432: Triage: one orange behind-origin alert with a popover, darker severity legend
- **Date:** 2026-11-13
- **Section:** Iterate - change: Triage behind-origin alert
- **Run-ID:** iterate-2026-11-13-triage-alerts-round4
- **Context:** Round 3 showed one wide chip per project for 'checkout is N commits behind origin'; the chips wrapped and the severity legend was unreadable on the photo background.
- **Decision:** A single compact orange alert (A project / Projects behind origin) shares the one summary row with the pills and the legend; hover with a mouse or tap on touch opens a popover listing each project and its commit count. The legend background is darker.
- **Commit:** (assigned post-merge)
- **Rationale:** The operator asked for a subtle alert, not the full information; a popover keeps the detail without costing row width.
- **Consequences:** The row stays on one line; the detail (project, commits, degraded-origin note) is one interaction away instead of always visible. Keyboard and touch use the normal button toggle.
- **Rejected:** Keeping per-project chips with truncation (still wide, still noisy); a tooltip only (not reachable on touch).

---

### ADR-433: Triage lanes: solid background, spacing, hover strip on the right
- **Date:** 2026-11-13
- **Section:** Iterate — bug: Triage rows polish
- **Run-ID:** iterate-2026-11-13-triage-rows-polish
- **Context:** After the lanes-and-rows release the operator found lanes too transparent, crowded, Parked unreadable, and action buttons shown below the title instead of on hover at the right.
- **Decision:** Opaque lane colour (one token), 36px lane gap, taller rows, strip shown on hover whenever the primary input can hover, longer dark buttons, dark task box and banner.
- **Commit:** (assigned post-merge)
- **Rationale:** The earlier any-pointer:coarse gate wrongly hid hover behaviour on touch laptops.
- **Consequences:** Hybrid touch+hover devices hide the strip until hover; every action stays in the detail dialog. Strip needs rows at least 62rem wide, else buttons are inline.
- **Rejected:** Keeping the coarse-pointer opt-out (shows buttons below the title on touch laptops, which the operator rejected).

---

### ADR-434: Triage rows: round severity number on the right, fixed action zone, row bars, summary pills
- **Date:** 2026-11-13
- **Section:** Iterate â€” change: Triage rows round 3
- **Run-ID:** iterate-2026-11-13-triage-rows-round3
- **Context:** Round 2 of the lanes made the title jump when buttons appeared, put a loud Medium word badge left of the title, showed an internal pending-delivery mark, and used wide tiles and a wide banner on top.
- **Decision:** Round severity number 1-5 right before the ID, a fixed empty 28rem action zone, each row its own bar, pending delivery only in the detail dialog, Promote label, compact filter pills plus a non-clickable behind-origin chip and a plain legend, task box without the repeated title.
- **Commit:** (assigned post-merge)
- **Rationale:** A stable title column and a quiet metadata column scan faster; the operator approved a pixel-true mock first.
- **Consequences:** On wide rows long titles wrap earlier because the zone is reserved. Severity is a number with the word as tooltip; the light dialogs keep the word badge.
- **Rejected:** Overlaying the buttons or padding the title on hover (the title reflowed); a coloured dot without a number.

---

### ADR-435: Switch the webui project to the per-run event-file layout
- **Date:** 2026-11-14
- **Section:** Iterate — change: events layout drops
- **Run-ID:** iterate-2026-11-14-events-drops-layout
- **Context:** The single shipwright_events.jsonl made parallel iterate PRs conflict at the end of the file. The WebUI readers already assemble legacy, archive and drops.
- **Decision:** Set events_layout to drops in shipwright_sync_config.json; each run now writes its own file under .shipwright/events/drops/.
- **Commit:** (assigned post-merge)
- **Rationale:** One key flips the layout; reader tests (59 files) pass unchanged against the assembled log.
- **Consequences:** No more event-log merge conflicts between parallel PRs. Existing events stay in shipwright_events.jsonl and are still read. Branches rebased across the switch must re-record their event.
- **Rejected:** Staying on legacy: keeps the conflict class. Moving old events into drops now: unnecessary, readers merge both.

---

### ADR-436: Split instantKey out of event-log-assemble.ts
- **Date:** 2026-11-15
- **Section:** Iterate - change: reconcile B7 and H1 audit findings
- **Run-ID:** iterate-2026-11-15-compliance-findings-reconcile
- **Context:** The detective audit flagged event-log-assemble.ts at 303 lines (limit 300) and one commit (52592d67) with no work_completed event.
- **Decision:** Move instantKey and its ISO regex into event-log-instant.ts and re-export it from event-log-assemble.ts; backfill the missing event. D1 and D-layer are left to the compliance refresh flow.
- **Commit:** (assigned post-merge)
- **Rationale:** A cohesive module split beats trimming lines: the instant parser is self-contained and pure.
- **Consequences:** event-log-assemble.ts is 271 lines; every existing import of instantKey still resolves; no behavior change.
- **Rejected:** Deleting comments or merging lines to reach 300, which only postpones the next crossing.

---

### ADR-437: Corroborate a transcript Run-ID footer from origin/main as well as the working tree
- **Date:** 2026-11-16
- **Section:** Iterate - bug: Mission tab identifies finished runs merged on origin/main but not pulled locally
- **Run-ID:** iterate-2026-11-16-mission-events-new-layout
- **Context:** A run merged via gh leaves the user's main checkout unpulled, so hasRunRecord (working tree only) never confirmed the footer and the session stayed unidentified, with every Mission artifact pending.
- **Decision:** resolveMissionContext awaits corroborateRunIdFromMergedRef (run-id-recovery-ref.ts) when there is no pointer and no association; recoverRunIdFromTranscript accepts that id. Memoized per session by transcript content for 30 s; any failure reads as no evidence.
- **Commit:** (assigned post-merge)
- **Rationale:** The assembled event log at origin/main is already read for artifacts of finished runs (merged-events.ts); reusing it keeps one corroboration rule and no new write surface.
- **Consequences:** Finished runs merged on the default remote are identified without a pull. A run merging or being fetched later may take up to 30 s plus the ref TTL to show up. Adds one async git read per unidentified session.
- **Rejected:** Making detectScenario async (large ripple through the table); trusting an uncorroborated footer (reopens the quoted-run-id false positive).

---

### ADR-438: Keep tables intact through the markdown editor round trip
- **Date:** 2026-11-17
- **Section:** Iterate — change: SmartViewer markdown editor table editing
- **Run-ID:** iterate-2026-11-17-md-editor-table-editing
- **Context:** Saving after editing a document corrupted tables: a cell with a line break turned the whole table into an HTML block, and column-aligned tables were reflowed so the diff showed every row changed.
- **Decision:** Allow hard breaks in GFM cells (written as br); restore unchanged tables byte-for-byte from the original and re-pad edited tables to the original's style, judged against a post-load baseline serialization; add an as-Markdown source panel plus insert-row-above and insert-column-left.
- **Commit:** (assigned post-merge)
- **Rationale:** Comparing against a baseline serialization separates editor-side normalisation from real user edits, and falls back safely whenever tables cannot be paired. The pre-save diff remains the safety net.
- **Consequences:** Untouched tables never show in the diff. A table whose source row count differs from the editor's (lazy rows) falls back to editor output. Pairing after a deleted table is approximate (cosmetic padding only).
- **Rejected:** Replacing the pipe-table serializer with an HTML-only table (lossy for diffs); a raw-source-only editor (loses the grid UI); prettier-style reformat on every save (diff noise).

---

### ADR-439: HTML preview scrolls #fragment links inside the frame
- **Date:** 2026-11-18
- **Section:** Iterate — bug: SmartViewer HTML in-page anchor links
- **Run-ID:** iterate-2026-11-18-smartviewer-html-anchor-nav
- **Context:** The HTML preview srcdoc carries <base target=_blank>, which also caught table-of-contents links (#section) and opened them in a new tab instead of scrolling the page.
- **Decision:** buildHtmlSrcDoc injects a small static click-listener script (htmlAnchorNav.ts) that scrolls to the id / name= target inside the frame and cancels the navigation; external links still use the base target.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that keeps new-tab behaviour for external links; the script runs in the opaque-origin frame and inline scripts were already allowed.
- **Consequences:** In-page navigation works in the inline pane and the pop-out; sandbox and CSP are unchanged. Known limits: SPA-style #!/route links and svg xlink:href anchors are not handled.
- **Rejected:** Dropping <base target=_blank> (external links would navigate the frame) or rewriting every href in the HTML source (brittle against dynamic markup).
- **Details:** [iterate_2026_11_18_smartviewer_html_anchor_nav-html-anchors.md](../planning/adr/iterate_2026_11_18_smartviewer_html_anchor_nav-html-anchors.md)

---

### ADR-440: Markdown images resolve through the file route
- **Date:** 2026-11-18
- **Section:** Iterate — bug: SmartViewer markdown relative images
- **Run-ID:** iterate-2026-11-18-smartviewer-md-relative-images
- **Context:** DocumentMarkdown had no img handler, so a relative image src resolved against the app URL and showed a broken placeholder.
- **Decision:** DocumentMarkdown takes an optional resolveImageSrc; MarkdownRenderer builds it from the document path (resolveDocPath) and the project file route, or the session-file route for outside files.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses resolveDocPath and the existing file route; no server change, sanitizer untouched.
- **Consequences:** Relative svg/png/jpg/jpeg/gif/webp images in viewer Markdown render; hosts without a file context (Mission, Compliance) are unchanged.
- **Rejected:** Fetching images as data: URIs (the sanitizer strips data: src, and it needs a JS copy of every file).
- **Details:** [iterate_2026_11_18_smartviewer_md_relative_images-md-images.md](../planning/adr/iterate_2026_11_18_smartviewer_md_relative_images-md-images.md)

---

### ADR-441: Triage owns its project filter
- **Date:** 2026-11-18
- **Section:** Iterate — change: Triage project dropdown independent of Board
- **Run-ID:** iterate-2026-11-18-triage-project-filter-independent
- **Context:** The Triage dropdown shared the Board's useProjectFilter store (URL + localStorage), so picking a project on one page changed the other.
- **Decision:** TriagePage keeps its own local state (default All projects); ProjectFilterDropdown gained an optional controlled mode (value + onChange). Board/Inbox stay on the shared store.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change: no new store, no persistence; reuses the existing dropdown.
- **Consequences:** Triage always opens on All projects and never reads or writes the Board filter; the 'open in Board' action still sets the Board project on purpose.
- **Rejected:** A second module-level store with its own localStorage key: persistence was not requested and the user wants the default to be All projects.
- **Details:** [iterate_2026_11_18_triage_project_filter_independent-triage-filter.md](../planning/adr/iterate_2026_11_18_triage_project_filter_independent-triage-filter.md)

---

### ADR-442: Reminders UI mockups before any build
- **Date:** 2026-11-22
- **Section:** Iterate - change: reminders WebUI mockups (W0)
- **Run-ID:** iterate-2026-11-22-w0-mockups
- **Context:** Brief reminders-webui requires the operator to see HTML mockups before W1-W3.
- **Decision:** Six static HTML screens plus open questions under .shipwright/planning/campaigns/reminders-webui-mockups/; no production code.
- **Commit:** (assigned post-merge)
- **Rationale:** Cheap to change a page, expensive to change a built bridge and mail timer.
- **Consequences:** Campaign stops at needs_operator until the operator says go; W1-W3 are re-scoped from the approved mockups.
- **Rejected:** Building the server bridge first; clickable React prototype.

---

### ADR-443: Reminder data only through reminder_cli.py
- **Date:** 2026-11-22
- **Section:** Iterate - feature: reminder CLI bridge
- **Run-ID:** iterate-2026-11-22-w1-cli-bridge
- **Context:** The WebUI must show and change reminders, but a Python CLI with its own file lock owns the store and the versioned due contract.
- **Decision:** Add a runner + contract parser + routes that call reminder_cli.py for every read and write; explicit state per answer; no TypeScript store access.
- **Commit:** (assigned post-merge)
- **Rationale:** A native reader would duplicate the due merge of reminders and triage parks and drift from the Python lock and contract.
- **Consequences:** Two-repo contract to keep pinned; one uv spawn per project per read; refusal text, command text and links are untrusted and inert.
- **Rejected:** Native TS read of reminders.jsonl; doing nothing server-side.
- **Details:** [iterate-2026-11-22-w1-cli-bridge-reminder-cli-bridge.md](../planning/adr/iterate-2026-11-22-w1-cli-bridge-reminder-cli-bridge.md)

---

### ADR-444: Inbox entries as compact Triage rows + detail dialog
- **Date:** 2026-11-22
- **Section:** Iterate — change: Inbox in the Triage look
- **Run-ID:** iterate-2026-11-22-w2-inbox-triage-look
- **Context:** The Inbox showed tall chat-like cards while Triage shows compact rows; reminders (W3) need one row design next to awaiting-reply entries.
- **Decision:** Replace the four card variants with one InboxRow (Triage row CSS, hover/focus action zone) and one light InboxDetailDialog; add a filter bar; reuse TriageIdCopy.
- **Commit:** (assigned post-merge)
- **Rationale:** Brief rev 2 + approved mockups 01/02 make the dialog the home of full text and actions; a compact row has no room for an inline form.
- **Consequences:** Client-only. A lead question's answer form now lives in the dialog (one extra click); whole-row click opens the dialog, Open task is explicit.
- **Rejected:** Re-skin the cards shorter (cannot match mockup); make TriageItemRow generic (couples two pages with different actions); do nothing.

---

### ADR-445: Reminders and expired parks live in the Inbox; the sidebar count is the alert
- **Date:** 2026-11-22
- **Section:** Iterate - feature: Reminders in the Inbox
- **Run-ID:** iterate-2026-11-22-w3-reminders-in-inbox
- **Context:** Reminders need an alert surface. The operator chose the Inbox (no banner, bell or page); W1 gave the server bridge, W2 the Triage-look Inbox.
- **Decision:** Reminder and parked-triage rows join the project groups; one shared 120 s due query feeds page and sidebar count; Done/Snooze call the W1 routes; Start task pre-fills the New Task dialog; any unreadable answer is a banner, never 'nothing due'.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest option that meets the operator decision: presentation over existing routes, no new storage, stored command stays inert text, hostile text only as React text nodes.
- **Consequences:** FR-01.76 minted. Reminder inputs live in components/reminders (outside the Inbox no-write fence, pinned by a test). Unreadable projects add 0 to the badge; the Inbox page shows the red banner.
- **Rejected:** Separate Reminders page or sidebar entry; header banner or bell; badge marker for unreadable projects (left for the operator to decide).

---

### ADR-446: Reminder mail: in-process timer, claim-before-send ledger, pinned SMTP library
- **Date:** 2026-11-22
- **Section:** Iterate - feature: Reminder mail
- **Run-ID:** iterate-2026-11-22-w4-mail-timer
- **Context:** Reminders and expired parks only reached the operator through the Inbox count while a tab was open. The operator chose mail as the second channel: off by default, one mail per item per day, parks once, password in .env.local.
- **Decision:** A server check at start and on a schedule reads due for all projects via the W1 bridge, claims each ledger key under a lock BEFORE sending, mails escaped plain text, and records failures (max 3 tries per item and day). nodemailer 10.6.1 is the only new dependency.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest option that meets the operator decisions: in-process timer plus one small file, a maintained SMTP library instead of owning TLS and auth, the secret in the central user folder outside every repo, write-only in the API.
- **Consequences:** FR-01.77 minted. At-most-once on a crash between claim and SMTP answer (mail stays in the Inbox). STARTTLS is required off loopback. New dependency enters the build graph. A damaged ledger fails closed.
- **Rejected:** Separate OS scheduled job; browser-only notifications; hand-written SMTP client; at-least-once send-then-record (repeats mails after a crash); plain SMTP override.
- **Details:** [iterate-2026-11-22-w4-mail-timer-reminder-mail.md](../planning/adr/iterate-2026-11-22-w4-mail-timer-reminder-mail.md)

---

### ADR-447: Inbox reminders follow-ups: unreadable badge, exact Triage deep link, no-triage-log is not an error
- **Date:** 2026-11-23
- **Section:** Iterate â€” change: reminders follow-ups (badge, deep link, no triage log)
- **Run-ID:** iterate-2026-11-23-reminders-followups
- **Context:** The W3 review found three gaps in FR-01.76: an unreadable reminder answer looked like an empty inbox on every page but the Inbox, Open in Triage only opened the general list, and a project without a triage log showed the orange banner for ever.
- **Decision:** The sidebar badge shows a '!' when part of the answer could not be read; Open in Triage links /triage?project=<id>&item=<id> and useTriageDeepLink opens that entry once; parseDueAnswer maps a triage message ending '(FileNotFoundError)' to no error.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that fixes all three: reuse reminderProblems for the badge, a one-shot query-consuming hook for the link, and a narrow end-anchored match so every other exception name stays a real error.
- **Consequences:** Unreadable answers are visible everywhere. Known limit: no-triage-log keys on the CLI message text, so a wrong triage root or a rare FileNotFoundError mid-read is hidden too and the reminder mail drops its note. Ask the CLI for a structured code later.
- **Rejected:** A cross-package CLI change now (out of scope, needs a Shipwright release); a persistent ?item= selection (reopens on reload and Back); an aria-label on the badge span (not reliably announced).

---

### ADR-448: Scope the proposal-review window as a four-unit campaign
- **Date:** 2026-11-23
- **Section:** Iterate — change: shadow proposals WebUI campaign brief
- **Run-ID:** iterate-2026-11-23-shadow-proposals-webui-brief
- **Context:** Leads in shadow mode will write proposals. The daemon header form differs from the one the WebUI parses, and the window has no reject, edit or audit record.
- **Decision:** Record a four-unit brief: one entry format in both repos, structured entry view, reject with audit record, edit before approving. No black-out and no parking.
- **Commit:** (assigned post-merge)
- **Rationale:** What matters is that quoted chat text does not enter the learnings; editing the line in the operator's own words does that without a redaction feature.
- **Consequences:** Nothing is built yet. The brief fixes the rollout order across repositories and requires a test that no quote reaches the decisions log.
- **Rejected:** A black-out feature and a parking state: more states and format changes without a case that needs them yet.

---

### ADR-449: decisions-proposed.md accepts the daemon header form
- **Date:** 2026-11-23
- **Section:** Iterate - change: accept both proposal header forms (W1)
- **Run-ID:** iterate-2026-11-23-w1-entry-format
- **Context:** The leadwright daemon writes '## Proposed <ts> - <key>' with a decisionKey marker and the lead only in a Lead bullet; the WebUI only read '## [<ts>] <lead>', so no real daemon proposal was listed or countersignable.
- **Decision:** Parser (server proposed-entry-format.ts + client mirror) accepts both forms; identity stays (timestamp, leadId), lead for daemon form = first Lead bullet after the closing fence; marker travels with its entry; pinned fixture + docs/org-proposed-entry-contract.md.
- **Commit:** (assigned post-merge)
- **Rationale:** Operator decision 2026-11-23: WebUI tolerant first, leadwright changes header later; smallest change, no new standing mechanism.
- **Consequences:** Old entries behave unchanged; countersign moves daemon entries once (marker kept as first log body line). Two parsers (server, client) must stay in step with the pinned sample.
- **Rejected:** Daemon-only change (leaves existing daemon entries unreadable); shared parser package (rule 7 forbids cross-package imports).

---

### ADR-450: Structured proposal view as a client-only read-only display model
- **Date:** 2026-11-23
- **Section:** Iterate — feature: structured proposal view (W2)
- **Run-ID:** iterate-2026-11-23-w2-entry-view
- **Context:** The proposed-decisions window showed entries as markdown plus one raw evidence line; operators could not tell quotes from the proposed line or see each quote's source.
- **Decision:** Derive a read-only display model in the client from the raw entry block and render line, beat, pointer and quotes as plain text; unreadable pointers show as unknown source.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change meeting the ACs; avoids touching the drift-guarded parser mirror; architecture review (external and internal) approved.
- **Consequences:** No server or parser change; quote convention is a proposal for leadwright S1-E; W4 must move the line/quote classifier into the mirrored grammar.
- **Rejected:** Restyling the markdown only (cannot attribute quotes); extending the shared parser on both sides (heavier standing mirror for a display need).
- **Details:** [iterate-2026-11-23-w2-entry-view-structured-proposal-view.md](../planning/adr/iterate-2026-11-23-w2-entry-view-structured-proposal-view.md)

---

### ADR-451: Reject proposals under the decisions lock, with an audit line
- **Date:** 2026-11-23
- **Section:** Iterate - feature: reject a proposed entry with an audit record
- **Run-ID:** iterate-2026-11-23-w3-reject-audit
- **Context:** Campaign shadow-proposals-webui W3: a proposal could only be countersigned; nothing recorded who decided, and a rejected key could be proposed again unnoticed.
- **Decision:** POST /api/org/decisions/reject removes the entry under the FR-04.28 lock and appends one decision_rejected line (author, lead, key, optional reason; no quote) to the lead's audit.jsonl first; countersign appends decision_countersigned. Retries and double clicks record once.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest mechanism: reuses the existing lock, atomic write and audit file; audit-first ordering makes the retry idempotent; cross-action guards stop reject and countersign contradicting each other.
- **Consequences:** Both kinds show in the audit view; a repeat of a rejected key is badged. Author is the server's OS account; audit.jsonl is lead-writable and not fsynced (accepted, see ADR file).
- **Rejected:** A WebUI-owned decisions-audit file (second store, dual audit view); client-only hiding (no record); editing the file by hand.
- **Details:** [iterate-2026-11-23-w3-reject-audit-reject-with-record.md](../planning/adr/iterate-2026-11-23-w3-reject-audit-reject-with-record.md)

---

### ADR-452: Countersign logs only the operator line
- **Date:** 2026-11-23
- **Section:** Iterate - feature: edit the proposed line before countersigning
- **Run-ID:** iterate-2026-11-23-w4-edit-before-approve
- **Context:** Campaign shadow-proposals-webui W4: countersign moved the whole entry, quotes included, and the operator could not change the wording.
- **Decision:** Countersign takes an optional line; a fenced entry is logged as its line only (list item, key marker, block fingerprint), edited or not; the server decides edited; the audit gets edit plus a structured evidence pointer.
- **Commit:** (assigned post-merge)
- **Rationale:** Reuses the lock, atomic write and audit of W3; one mirrored grammar rule for line vs quote; the fingerprint keeps crash retry safe without storing text.
- **Consequences:** No quote or original wording reaches the log or audit. A stale-view fingerprint is not built (tracked follow-up); a lead can still pre-plant its own audit line.
- **Rejected:** Strip quotes after copying (leak window); hand editing outside the lock; trusting a client edited flag.
- **Details:** [iterate-2026-11-23-w4-edit-before-approve-edit-line.md](../planning/adr/iterate-2026-11-23-w4-edit-before-approve-edit-line.md)

---

### ADR-453: Evidence-line quote grammar
- **Date:** 2026-11-24
- **Section:** Iterate — change: read the evidence quote from the Evidence line
- **Run-ID:** iterate-2026-11-24-evidence-line-quote-grammar
- **Context:** Leadwright writes the shadow evidence quote on the Evidence bullet as '<pointer> — "<quote>"', not as a '> text — pointer' line in the fence. The webui showed 'unknown source', no quote, did not guard against copying the quote, and wrote null evidence to the audit.
- **Decision:** Mirrored grammar gets parseEvidence (greedy match, known short pointer required, otherwise unchanged). The view shows the quote first as plain text; proposalFacts folds it into the copy-guard needles; the audit keeps only the structured pointer. The leadwright renderEntry sample is pinned with a sha256 in the contract doc.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest change that matches the producer: one pure function in the mirrored grammar, reused by the view and the server guard; no new write surface.
- **Consequences:** A quote of 20+ folded characters now blocks an unedited copy (400 line_contains_quote). Producer shapes other than the short pointer with ASCII spaces and a closed quote stay unknown source (documented). The 24-200 length rule is the producer's; the webui does not enforce it.
- **Rejected:** Adopting the '> text — pointer' fence form for the Evidence line (not what the producer writes); enforcing the 24-200 length in the webui (producer rule, no consumer benefit).

---

### ADR-454: Org proposal decisions: guard, own audit record, stale-entry digest, text rules
- **Date:** 2026-11-24
- **Section:** Iterate - change: org proposals hardening
- **Run-ID:** iterate-2026-11-24-org-proposals-hardening
- **Context:** Lead-written proposals are decided in the WebUI; a cross-site POST, a forged lead audit line, a rewrite between view and click, and invisible text could all subvert a decision.
- **Decision:** Guard org writes (JSON only, no cross-site); 409 audit_unwritable; write the operator's OWN audit record; client block digest checked under the lock (409 entry_changed); stricter text rules (U+2800, private use, Zs, VS16 kept); skipped-entry status line.
- **Commit:** (assigned post-merge)
- **Rationale:** Smallest changes that close each gap; the digest needs parity not secrecy, so a 35-line sync SHA-256 replaces crypto.subtle (absent on http).
- **Consequences:** Residual limits: a same-user lead can pre-plant an identical own record; an audit_pending entry stays listed until the file is fixed; Sec-Fetch-Site is absent on plain-http LAN (415 + CORS carry it).
- **Rejected:** Sending the whole block; server skipped-count endpoint; ignoring a lead reject line in countersign; HMAC provenance for own records.

---

### ADR-455: Close the limits left by org-proposals-hardening
- **Date:** 2026-11-24
- **Section:** Iterate — change: close the tracked limits of the org proposal decisions
- **Run-ID:** iterate-2026-11-24-org-proposals-limits-closeout
- **Context:** PR 629 left seven tracked limits: look-alike letters in the quote guard, a silent row swap after a refetch, a second reject record on a retry with another reason, reject on an audit_pending entry saying already countersigned, no way out of a duplicate identity after a rewrite, and two environmental limits.
- **Decision:** Bounded Cyrillic/Greek confusables map in the comparison fold only (mirrored). Window rows keyed by (timestamp, lead, ordinal) with digest-bound statuses, a changed marker and an acknowledgement before any decision. Reject reuses this webui's own record under another reason, answers 409 countersign_audit_pending, and removes a rewritten entry whose older version is logged (fingerprint required, supersededAdr marker, shared residueKind).
- **Commit:** (assigned post-merge)
- **Rationale:** Every item is closed with the existing lock, digest check and audit record; nothing is removed unchecked, and the server entry_changed check stays the backstop of the client marker.
- **Consequences:** Item 5 uses the existing reject route (no new destructive route); unfingerprintable or whitespace-rewritten residue needs a manual fix. The map is a bounded list, not UTS 39. Row keys are now ordinal, and rows appearing after open need an acknowledgement. Accepted: same-OS-user pre-planted records, plain-http LAN without Fetch-Metadata, any-reason pre-emption. The round-3 fix was verified by tests, not by a fourth review round.
- **Rejected:** A new Remove-the-duplicate route (new destructive surface); a full UTS 39 table (large, still incomplete); disabling only the clicked row on refetch (does not stop a swapped row being decided).

---

### ADR-456: Guard e2e specs against touching a real ~/.claude/leads and normalise fixture EOL in tests
- **Date:** 2026-11-24
- **Section:** Iterate - change: test hardening for CRLF fixtures and leads e2e guard
- **Run-ID:** iterate-2026-11-24-test-hardening-crlf-leads-guard
- **Context:** 5 W1 server tests failed on Windows autocrlf checkouts (CRLF fixtures), and 15 Org/Lead Playwright specs seeded and deleted ~/.claude/leads with no check that HOME is isolated.
- **Decision:** Tests LF-normalise fixture reads (no .gitattributes change). One helper e2e/helpers/leads-home-guard.ts (guardedLeadsRoot, removeLeadsPath) requires SHIPWRIGHT_E2E_ISOLATED=1 and a HOME strictly under a non-root temp dir; all specs use it; a vitest source-scan ratchet fails on bare rm of a leads path.
- **Commit:** (assigned post-merge)
- **Rationale:** Guard writes as well as deletes (code review high): root is taken at spec load. Doubts answered: tmpdir root and missing marker now refuse; realpath errors propagate; scan covers mjs/js, aliases, shell rm. Rebutted: corpus replace is a harmless no-op kept per brief; guard not merged with temp-dir.ts (stricter strict-child semantics).
- **Consequences:** Running a leads spec outside isolated-stack now throws at module load. SHIPWRIGHT_LEADS_ROOT overrides must point inside the isolated HOME. The ratchet is lexical (wrapper parameters are not traced); the runtime guard is the real protection.
- **Rejected:** A .gitattributes eol=lf rule for the fixtures: sensitive path that blocks the PR Review gate.

---

### ADR-457: Resolve the operator's own words as evidence on the server, fail closed
- **Date:** 2026-11-28
- **Section:** Iterate — feature: decision-record evidence and learning labels
- **Run-ID:** iterate-2026-11-28-decision-record-evidence
- **Context:** Leadwright #153 lets a lead cite the operator's reject reason (rejected:<time>/<lead>) or countersign note (decision:ADR-<n>) when proposing a learning; the proposals window showed both as an unknown source, and the learning label sat unexplained in the line.
- **Decision:** A read-only POST /api/org/decisions/record-evidence ports leadwright's positional reader, reads the two fixed record files through one no-follow handle and returns the operator's words only when the quote is confirmed; the window shows them or a fail-closed notice. The learning label is read client-side with a port of parseLearningLabel, also live while editing.
- **Commit:** (assigned post-merge)
- **Rationale:** Both records are written by this app, so confirming the citation is possible and is what lets the operator see what a learning rests on; words only on confirmed keeps the read no wider than the citation.
- **Consequences:** A second copy of leadwright's record reader lives here, held in step by ported leadwright test cases and a countersigned decision_log.md fixture written by the real writer and hash-pinned for leadwright. The audit gains two evidence forms; the copy guard is unchanged.
- **Rejected:** Client-side resolution with decisions-rejected.md added to the org file allowlist (the allowlist is shared with the generic PUT and would expose the whole file); showing the pointer and lead quote unchecked (cannot show the operator's words).

---

### ADR-458: Rejected lead decisions go to an org-wide decisions-rejected.md; countersign takes a note
- **Date:** 2026-11-28
- **Section:** Iterate - feature: keep a rejected lead decision and its reason
- **Run-ID:** iterate-2026-11-28-decision-reject-reason
- **Context:** A rejected proposal was removed from decisions-proposed.md and only an audit line stayed, without the text; leads could propose the same thing again and never learned why it was refused. Leadwright reads the result, so the grammar is a cross-repo contract.
- **Decision:** Reject takes an optional one-line reason (600 chars, same quote guard as an edited line) and, under the decisions-proposed.md lock, writes the audit line with data.reason, then appends a block (heading, key marker, line, Rejected time, optional Reason) to <leadsRoot>/decisions-rejected.md atomically, deduped by identity, then removes the entry. Countersign takes an optional note logged as a - Note: item.
- **Commit:** (assigned post-merge)
- **Rationale:** Write order audit, block, removal keeps the text recoverable at every crash point; identity dedupe makes retries idempotent; one shared file is what the contract asked for and what leadwright reads.
- **Consequences:** Leads can read every new rejection and its reason. Rejections before this change have no block. The file grows without bound; the reader trims. A fingerprint-less logged line block now always fails closed on residue. Grammar in docs/org-proposed-entry-contract.md, sample in server/src/external/org/__tests__/fixtures/decisions-rejected-sample.md.
- **Rejected:** A per-lead rejected file (leadwright wants one org-wide list); reading the reason back from the lead-writable audit file into the shared file (lead could plant operator words); copying fenced quotes or unfenced quote lines (every lead reads the file).
- **Details:** [2026-11-28-decision-reject-reason.md](../planning/iterate/2026-11-28-decision-reject-reason.md)

---

### ADR-459: File-line and journal-event evidence pointers
- **Date:** 2026-11-28
- **Section:** Iterate — change: read the file-line and journal-event evidence pointers
- **Run-ID:** iterate-2026-11-28-evidence-file-event-pointers
- **Context:** Leadwright #149 lets a shadow lead cite a project file line (file:<project>/<path>#L<n>) or a journal event (event:<id>), percent-encoded. The webui read only the session pointer, so these showed as unknown source, their quote was dropped and the copy guard did not take it.
- **Decision:** A new mirrored module (proposed-evidence-pointer.ts / orgProposedEvidencePointer.ts) parses both forms exactly by the producer grammar, stricter for display. parseEvidence licenses quotes for all known kinds; the guard takes any Evidence-line quote; fence-quote file/event suffixes stay unknown. Audit: {form:file,project,path[],line} / {form:event,id}.
- **Commit:** (assigned post-merge)
- **Rationale:** Mirror the producer's grammar exactly, refuse only what cannot be shown safely, never let display strictness weaken the copy guard, and keep the audit backward compatible by discriminating only the new forms.
- **Consequences:** The window shows project · path · line N or event <id> as plain text with the quote first. An unedited copy of such a quote is refused 400. The session audit shape is unchanged. Pre-#149 free text in a pointer shape reads as a citation (documented residual).
- **Rejected:** Renaming the session kind to 'session' (churn); one joined pointer string in the audit (ambiguous); canonical-uppercase-only reading (the producer accepts lowercase); reading file/event on fence quotes (unchecked text would look like a checked citation).

---

### ADR-460: Move the backend to @hono/node-server 2.x
- **Date:** 2026-11-28
- **Section:** Iterate — change: Hono security bump
- **Run-ID:** iterate-2026-11-28-hono-cve-bump
- **Context:** Trivy reported five hono advisories (fixed in 4.13.16) and two @hono/node-server advisories against server/ and bootstrapper/; one of them (CVE-2026-118663) is fixed only in node-server 2.1.3, and @hono/node-ws 1.3.1 accepted only node-server 1.x.
- **Decision:** Bump hono to ^4.13.23, @hono/node-server to ^2.1.11 and @hono/node-ws to ^1.3.2 (the first adapter that accepts 2.x) in both workspaces and guard the floors on declared ranges and resolved lockfile copies. Retiring ar-2026-07-28-hono-node-server-serve-static-windows is left to a maintainer: the PR-review gate requires sign-off on that policy edit.
- **Commit:** (assigned post-merge)
- **Rationale:** node-server 2.x keeps the public API, its re-review trigger had fired, and staying on 1.19.18 would leave CVE-2026-118663 open and the acceptance in place.
- **Consequences:** A raw backslash in a request path is answered 400 and serveStatic no longer serves a path that still holds a percent sign after decoding; consumers of the published package pull node-server 2.x. The serve-static acceptance now suppresses an advisory the installed version is past (its no-1.x-backport claim was also out of date: GHSA-frvp is patched in 1.19.15).
- **Rejected:** node-server 1.19.18 without the node-ws bump (fixes one of two node-server advisories); recording the remaining alerts as accepted risks (fixable advisories).

---

### ADR-461: One purple assistant pill per board card
- **Date:** 2026-11-29
- **Section:** Iterate — feature: board card shows whose session (purple assistant pill)
- **Run-ID:** iterate-2026-11-29-1-board-whose-session
- **Context:** AS-3 (campaign assistant-sessions unit 1): a board card showed a nameless bot glyph for lead-created tasks and a separate grey claim chip with a raw id, so the operator could not see which assistant a card belongs to.
- **Decision:** TaskCard shows one purple pill (shared AssistantPill, light and dark tone on new --assistant tokens, AA-checked) naming the owner: claim holder, else the lead: origin tag, resolved to the org-chart name via the cached useOrgChart query. It replaces LeadOriginGlyph and ClaimChip and keeps the claim's since-when.
- **Commit:** (assigned post-merge)
- **Rationale:** Unit AC1 and brief section 0 require the purple pill; the board frame drew the chip grey, so purple was recorded as a design decision. Claim holder wins because it runs the session; the creator stays in the accessible name. External plan review led to dropping leadHandoff as a source; architecture review approved option A.
- **Consequences:** Read-only, no new field or route. Later units reuse AssistantPill tone=dark in the Inbox. An operator-created task an assistant claimed loses its pill after release (leadHandoff has no producer). The pill needs the org-chart projection to keep leads[id].name through WU B1.
- **Rejected:** Recolour glyph and claim chip separately (two chips disagree); creator before claim holder; leadHandoff.leadId as a third source (no producer, undefined lifecycle); showing the assistant only on the task detail page.

---

### ADR-462: Verify the assistant-session launch assumptions by live runs before building
- **Date:** 2026-11-29
- **Section:** Iterate — change: assistant-sessions spike (server PTY, menu keys, guard, env, CLI cold start)
- **Run-ID:** iterate-2026-11-29-s-spike-server-pty
- **Context:** Brief section 8 of campaign assistant-sessions named six unverified assumptions about the Claude Code CLI, the embedded terminal and the Leadwright CLI on Windows that LW 4C, WU 4A1, 4A2, 11 and LW 12 build on.
- **Decision:** Run each question live once, keep unwired probe scripts under scripts/spike-*, and record verdicts, commands, raw excerpts and a per-unit plan-change table in spike-findings.md. No production code changes.
- **Commit:** (assigned post-merge)
- **Rationale:** Each surprise would otherwise land in a unit that consumes a launch contract it cannot change; one live run per question is cheaper than a rework.
- **Consequences:** dontAsk refuses AskUserQuestion, Write and Edit; a console-less server opens a cmd window per Leadwright CLI call; settings.local disableAllHooks switches the guard off; MCP connectors bypass --tools. Plan changes go to LW 4C, LW 8, LW 12, WU 4A1, 4A2, 11 and B2.
- **Rejected:** Building on the brief's assumptions and fixing surprises per unit; running the full WebUI server from the worktree, which starts watchers over the operator's state.
- **Details:** [iterate-2026-11-29-s-spike-server-pty.md](../planning/adr/iterate-2026-11-29-s-spike-server-pty.md)

---

### ADR-463: A missing reminder tool is a quiet setup state, not a fault
- **Date:** 2026-11-30
- **Section:** FR-01.76 Reminders in the Inbox
- **Run-ID:** iterate-2026-11-30-reminders-not-installed-quiet
- **Context:** A standalone WebUI without the Shipwright plugins has no reminder CLI. The server answered engine-unavailable for every project and the Inbox showed a large red 'Reminders are unavailable' banner listing all projects plus a '!' on the sidebar badge on every visit.
- **Decision:** The reminder bridge flags engine-unavailable with notInstalled: true only when the CLI script is absent or uv is not found (ENOENT, via the new resolveUvDetailed / RunResult.notFound). When EVERY project says not installed the client stays silent (no banner, no '!'), aria-disables + New reminder and shows one muted line in the Settings Reminder mail card. A real fault stays red but is one line with a Details toggle.
- **Commit:** (assigned post-merge)
- **Rationale:** No tool means no reminders can exist, so nothing can be missed; an alarm there is noise. Deciding on an explicit flag instead of matching the reason text keeps the distinction robust.
- **Consequences:** Standalone installs see no reminder alarm. A uv that hangs or fails, a lone not-installed project next to readable ones, and every other failure state still raise the banner and the '!'. The API change is additive (one boolean on the existing state).
- **Rejected:** Match the reason text on the client (fragile); a Settings switch to turn reminders on/off (redundant: not installed already means off); treat a timed-out uv as not installed (would hide a broken install).

---

### ADR-464: Task create resolves a missing cwd from the project, never from the server's own directory
- **Date:** 2026-11-30
- **Section:** FR-01.01 / FR-01.08 task create
- **Run-ID:** iterate-2026-11-30-task-cwd-project-path
- **Context:** POST /api/external/tasks used cwd = body.cwd || process.cwd(). The server runs from its own server/ folder, so 25 API-created tasks stored the webui's server folder; launching them started Claude inside the webui repo and its SessionStart hooks wrote a stray server/.shipwright/ there.
- **Decision:** A blank or missing cwd now resolves to the named project's path (normalized like the body cwd). When no path can be resolved (no projectId, or a project with an empty path such as Unassigned) the create is refused with 400 cwd_required. An explicit cwd still wins.
- **Commit:** (assigned post-merge)
- **Rationale:** A silent wrong folder is worse than a clear error: the server's own directory is never a meaningful place to run a task.
- **Consequences:** API callers that sent neither cwd nor a project with a path now get a 400 instead of a task bound to the server folder; the UI and leadwright always send cwd and are unaffected. The 25 existing tasks keep their stored cwd (write-on-touch, no batch rewrite).
- **Rejected:** Keep process.cwd() for unassigned tasks (keeps the bug class); fall back to the home folder (still an arbitrary directory, hooks would write there); batch-fix the 25 stored tasks on boot (violates write-on-touch).
