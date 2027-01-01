/*
 * Thin fetch wrappers for /api/external/*.
 *
 * Kept deliberately separate from TanStack Query calls so hooks can layer
 * caching, optimistic updates, and SSE invalidation on top without
 * duplicating endpoint strings.
 */

import type { InboxItem } from "./inboxItemTypes";
import type { AssistantSessionInfo } from "./assistantSession";
import type { WorkSessionFields } from "./workSession";
import type { LaunchResult } from "./launchResult";

export const EXTERNAL_API = "/api/external";

export type ExternalTaskState =
  | "draft"
  | "awaiting_external_start"
  | "active"
  | "idle"
  | "jsonl_missing"
  | "launch_failed"
  | "done";

export interface ExternalTaskInboxState {
  pendingToolUseIds: string[];
  dismissedToolUseIds: string[];
  lastProcessedByteOffset: number;
}

export interface ExternalTask extends WorkSessionFields {
  taskId: string;
  sessionUuid: string;
  cwd: string;
  pluginDirs: string[];
  parentTaskId?: string;
  parentSessionUuid?: string;
  title: string;
  /**
   * Iterate 3 section 02 — ADR-037. Always present on v2 server responses.
   * The reserved literal "unassigned" represents the synthesized
   * pseudo-project bucket.
   */
  projectId: string;
  /**
   * 2026-04-23 — persisted by the server on successful /launch when
   * NewIssueModal passes the action context. Optional for legacy tasks.
   * TaskDetailHeader prefers `phaseLabel` over the title-regex fallback
   * so the badge reflects the user's explicit choice.
   */
  /**
   * 2026-04-25 — iterate-custom-actions-generic-mode. Widened from the
   * 4-id union to `string` so user-defined actions in `.shipwright-webui/actions.json`
   * flow through. The server validates against the project's actions
   * catalog (`unknown_action_id` 400 on miss).
   */
  actionId?: string;
  phase?: string;
  phaseLabel?: string;
  description?: string;
  autonomy?: "guided" | "autonomous";
  swFix?: true; // a 2.0 change card that is a defect repair
  /**
   * Codex Light (Spec/codex-light-webui.md §2.1/§3.5) — which CLI this
   * task's launch commands are built for. Non-optional on the SERVER
   * record (backfilled `"claude"` for every pre-existing task); kept
   * optional here (default read as `task.runtime ?? "claude"`) so the
   * many existing test fixtures across this workspace that construct an
   * `ExternalTask` literal don't all need updating for this one field.
   * Immutable once the task has started (taskEditability.ts
   * FROZEN_WHEN_STARTED).
   */
  runtime?: "claude" | "codex";
  codexIntegrationMode?: "light" | "codextender"; // fixed at first launch; "codextender" drives claude, not Codex
  /** Codex Light §4 — the Codex thread id, stored at launch for resume. */
  threadId?: string;
  state: ExternalTaskState;
  /** v4 sticky board-column override; canonical type/derive in lib/boardColumnApi.ts. */
  boardColumn?: "backlog" | "in_progress" | "done";
  view?: "terminal"; // FR-01.86 unit 4: per-task switch to the terminal; absent follows Settings
  createdAt: string;
  launchedAt?: string;
  firstJsonlObservedAt?: string;
  lastJsonlSeenMtimeMs?: number;
  inbox: ExternalTaskInboxState;
  /**
   * Iterate G (ADR-095) — server-computed flag, NOT persisted on disk.
   * Reflects whether `PtyManager.entries` currently holds an entry for
   * this task at response-time (i.e. an embedded-terminal pty is alive,
   * which is NOT the same as "Claude is running in the pty").
   *
   * NOT load-bearing in the client CTA matrix: resume-cta-rework
   * (2026-05-16) made Resume unconditional for idle|active. The
   * empirical reproducer showed `liveSession=true` conflates "Claude
   * foreground" (correct to hide Resume) with "Claude exited, parent
   * shell still alive" (wrong to hide Resume) — webui cannot observe
   * Claude process-liveness. Kept exposed for diagnostics + back-compat
   * with code that already consumes it.
   */
  liveSession?: boolean;
  /**
   * iterate-2026-05-14 lead-foundation-task-schema — leadwright Phase 1.
   *
   * Verbatim mirror of `server/src/core/sdk-sessions-store.ts`'s ExternalTask
   * extension (canonical: leadwright/lib/lead-task-extension.ts, separate
   * repo; drift caught by the cross-package import guard).
   *
   * User-creatable: domain, priority, complexityHint, tags, blockedBy,
   * leadParentTaskId. PATCH-only: poFeedback. Daemon-owned (not
   * webui-writable at all): claimToken, claimedBy, claimedAt, claimPid,
   * leadHandoff, promotedFromTriageId. All optional + additive.
   */
  domain?: string;
  priority?: "P0" | "P1" | "P2" | "P3";
  complexityHint?: "small" | "medium" | "large";
  tags?: string[];
  blockedBy?: string[];
  /** User-owned Task state id (lib/taskStates.ts) — not the session `state`. */
  taskStateId?: string;
  leadParentTaskId?: string;
  poFeedback?: string;
  claimToken?: string;
  claimedBy?: string;
  /** Leadwright task kind awaiting its claim; any value marks the task as an assistant's (chat is not offered, FR-01.86 E-11). */
  leadTaskKind?: string;
  claimedAt?: string;
  claimPid?: number;
  leadHandoff?: {
    leadId: string;
    status: "completed" | "escalated" | "failed";
    beatsUsed: number;
    subIterateIds?: string[];
    summary: string;
    escalationReason?: string;
    learningsExtracted?: boolean;
  };
  promotedFromTriageId?: string;
  /** iterate-2026-11-09-triage-fixnow-task — triage item this Fix-now task was started from. */
  fixNowForTriageId?: string;
  /** WU 4A2 — the assistant session record (start route); `interruptedAt` = its process is gone. */
  assistantSession?: AssistantSessionInfo;
  /**
   * iterate-2026-05-14 — passed through from sdk-sessions.json's
   * `parentRunMaster` flag. When true, this task is the "master
   * conversation" shadow for its `runId`. MasterTaskCard uses
   * (runId, parentRunMaster === true) to find the source of header-level
   * leadwright badges (priority / domain / blockedBy).
   */
  parentRunMaster?: boolean;
  runId?: string;
}

export interface CopyCommandForms {
  powershell: string;
  cmd: string;
  posix: string;
}

import type { TranscriptResponse } from "./transcriptTypes";
export type { TranscriptChunk, TranscriptResponse } from "./transcriptTypes";

export type {
  InboxItem,
  InboxItemBase,
  AskToolInboxItem,
  TextQuestionInboxItem,
  PhaseGateInboxItem,
  TerminalPromptInboxItem,
  CodexWatcherInboxItem,
  CodexApprovalInboxItem,
  CodexErrorInboxItem,
  AssistantSessionInboxItem,
} from "./inboxItemTypes";

export interface DiagnosticsSnapshot {
  app: { name: string; version: string };
  shipwrightPlugin: { version: string | null };
  claudeCli: {
    raw: string;
    parsed: { major: number; minor: number; patch: number } | null;
    supported: boolean;
    minSupported: string;
  };
  sessions: { total: number; byState: Record<string, number> };
  launchers: {
    copy: { available: true };
    terminal: { available: false; reason: string };
    vscode: { available: false; reason: string };
    desktop: { available: false; reason: string };
  };
  /** iterate-2026-09-07-leadwright-setup-wizard (W14) — config-pointer
   *  presence only, surfaced outside the setup wizard. */
  org: { leadwrightCheckout: "unconfigured" | "configured" };
}

export async function httpJson<T>(input: string, init?: RequestInit): Promise<T> {
  const r = await fetch(input, init);
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`HTTP ${r.status} ${input}: ${text.slice(0, 200)}`);
  }
  return (await r.json()) as T;
}

export async function listTasks(args: { projectId?: string | null } = {}): Promise<ExternalTask[]> {
  // Section 02 (iterate 3) — optional projectId filter. Null / undefined =
  // all projects (server omits the filter). Reserved literal "unassigned"
  // is a valid filter value.
  const q = new URLSearchParams();
  if (args.projectId) q.set("projectId", args.projectId);
  const suffix = q.size > 0 ? `?${q.toString()}` : "";
  const json = await httpJson<{ tasks: ExternalTask[] }>(`${EXTERNAL_API}/tasks${suffix}`);
  return json.tasks;
}

export async function getTask(taskId: string): Promise<ExternalTask> {
  const json = await httpJson<{ task: ExternalTask }>(`${EXTERNAL_API}/tasks/${taskId}`);
  return json.task;
}

export async function createTask(args: {
  title: string;
  cwd: string;
  pluginDirs?: string[];
  /**
   * iterate-2026-05-18-edit-task-dialog — the task brief / initial
   * prompt. Previously the description was only sent on /launch, so a
   * "Save to Backlog" task lost it entirely. Sent on create when
   * non-empty.
   */
  description?: string;
  /** Kept on create for a 2.0 draft only. */
  autonomy?: "guided" | "autonomous";
  /** Iterate 3 section 02 — optional; server defaults to "unassigned". */
  projectId?: string;
  /**
   * 2026-04-23 — iterate-20260423-chat-livetest-2 AC-B. Phase id only;
   * server derives phaseLabel from the project's actions catalog.
   * Omit when the user picks "Save to Backlog" with no selected phase
   * or when the project has no actions catalog (unassigned).
   */
  phase?: string;
  /**
   * 2026-05-05 — Save-to-Backlog wiring. Persists the user's chosen
   * action id on creation so a later TaskCard "Launch" click recovers
   * the correct command_template via routes.ts:421 fallback. Without
   * this, `draft` tasks resolved at /launch time fall through to the
   * legacy buildCopyCommands path and produce a vanilla `claude` with
   * no slash command.
   */
  actionId?: string;
  /**
   * iterate/multi-session-run-orchestrator-v2 — Phase-task linkage. When
   * the caller is creating a Continue Pipeline shadow, all four fields
   * travel together. The server validates shapes + idempotency:
   *   - phaseTaskId already linked to a non-terminal task → reuses it
   *   - sessionUuid is the framework's pre-bound uuid (overrides the
   *     auto-generated one)
   *   - parentRunMaster is reserved (always false in this iterate)
   */
  phaseTaskId?: string;
  runId?: string;
  sessionUuid?: string;
  parentRunMaster?: boolean;
  /**
   * iterate-2026-05-14 lead-foundation-task-schema — five user-creatable
   * leadwright fields. All optional + only included in the POST body
   * when the caller sets them (NewIssueModal omits keys whose input is
   * empty). The server soft-drops malformed shapes per the wire-level
   * contract. Daemon-owned fields (claimToken, leadHandoff, …) are NOT
   * accepted here — the daemon mutates them via the claim helper in the
   * leadwright repo.
   */
  domain?: string;
  priority?: "P0" | "P1" | "P2" | "P3";
  complexityHint?: "small" | "medium" | "large";
  tags?: string[];
  blockedBy?: string[];
  /** iterate-2026-11-09-triage-fixnow-task — triage item this Fix-now task is started from. */
  fixNowForTriageId?: string;
  /**
   * Codex Light §3.5 — the RuntimeToggle's value at creation time. Omitted
   * → server defaults to "claude". NewIssueModal always sends it
   * explicitly; other callers (e.g. Continue Pipeline shadows) may omit.
   */
  runtime?: "claude" | "codex";
}): Promise<ExternalTask> {
  // Server may respond with `{task, reused: true}` when an existing
  // phase-task shadow is reused (idempotency). The `reused` flag is
  // informational — callers infer the prior state from `task.state`.
  const json = await httpJson<{ task: ExternalTask; reused?: boolean }>(
    `${EXTERNAL_API}/tasks`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    },
  );
  return json.task;
}

export async function launchTask(
  taskId: string,
  args: {
    resume?: boolean;
    /** Section 03 (iterate 3) — forwarded as metadata when present. */
    description?: string;
    autonomy?: "guided" | "autonomous";
    /** 2026-04-23 — action context so server can run full substitution. */
    /**
   * 2026-04-25 — iterate-custom-actions-generic-mode. Widened from the
   * 4-id union to `string` so user-defined actions in `.shipwright-webui/actions.json`
   * flow through. The server validates against the project's actions
   * catalog (`unknown_action_id` 400 on miss).
   */
  actionId?: string;
    phase?: string;
    phaseLabel?: string;
    /** iterate/launch-cli-parameters § 5 — schema-driven CLI flag values. */
    parameters?: Record<string, string | boolean>;
    /**
     * iterate/multi-session-run-orchestrator-v2 — phase-task launch. The
     * client only ever sends the phaseTaskId; the server resolves the
     * full phase_task from run-config and verifies before producing a
     * command. Mutually exclusive with `actionId` (server returns 400
     * `mixed_launch_intents` if both are present).
     */
    phaseTaskRef?: { phaseTaskId: string };
  } = {},
): Promise<LaunchResult> {
  return await httpJson<LaunchResult>(
    `${EXTERNAL_API}/tasks/${taskId}/launch`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    },
  );
}

/**
 * Section 03 (iterate 3) — typed alias for the extended launch body. Callers
 * from NewIssueModal use this signature so TS catches accidental `resume`
 * duplication.
 *
 * 2026-04-23 — iterate-20260423-launch-command-wiring. Extended to carry
 * `actionId`, `phase`, and `phaseLabel` so the server can run
 * substitutePlaceholders against the matching action's command_template
 * and persist the phase context on the task. Omitting these fields keeps
 * the legacy three-form shape (backwards compatible with Resume/Fork
 * callers).
 */
export async function launchExternalTask(
  taskId: string,
  args: {
    description?: string;
    autonomy?: "guided" | "autonomous";
    /** iterate-custom-actions-generic-mode — widened to `string` so user-defined
   * actions flow through; server validates (`unknown_action_id` 400 on miss). */
  actionId?: string;
    phase?: string;
    phaseLabel?: string;
    /** iterate/launch-cli-parameters § 5 — schema-driven CLI flag values. */
    parameters?: Record<string, string | boolean>;
    codexPlanReviewModel?: string;
    codexReviewModel?: string;
  } = {},
): Promise<LaunchResult> {
  return await launchTask(taskId, args);
}

export async function forkTask(
  taskId: string,
  args: { title?: string } = {},
): Promise<{ task: ExternalTask; commands: CopyCommandForms }> {
  return await httpJson<{ task: ExternalTask; commands: CopyCommandForms }>(
    `${EXTERNAL_API}/tasks/${taskId}/fork`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    },
  );
}

export async function renameTask(taskId: string, title: string): Promise<ExternalTask> {
  const json = await httpJson<{ task: ExternalTask }>(`${EXTERNAL_API}/tasks/${taskId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  return json.task;
}

/**
 * Iterate 3 section 02 — PATCH the projectId of a task. Server validates
 * against the known-project-id set + the reserved "unassigned" literal.
 * Unknown id → throws (caller should surface an error toast).
 */
export async function assignTaskProject(
  taskId: string,
  projectId: string,
): Promise<ExternalTask> {
  const json = await httpJson<{ task: ExternalTask }>(`${EXTERNAL_API}/tasks/${taskId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId }),
  });
  return json.task;
}

/**
 * iterate-2026-05-18-edit-task-dialog — the Edit Task dialog's save patch.
 * A field PRESENT here is an update; OMITTED is untouched server-side.
 * `""` / `[]` clears an optional scalar/array. `title` / `domain` / `tags`
 * / `blockedBy` / `poFeedback` patch in any state; the rest freeze once
 * started — see `lib/taskEditability.ts`.
 */
export interface TaskUpdatePatch {
  title?: string;
  description?: string;
  phase?: string;
  priority?: string;
  complexityHint?: string;
  domain?: string;
  tags?: string[];
  blockedBy?: string[];
  taskStateId?: string; // "" clears
  autonomy?: "guided" | "autonomous"; // always set; no clear-to-empty
  poFeedback?: string;
  /** Codex Light §3.5 — editable only pre-start; see lib/taskEditability.ts. */
  runtime?: "claude" | "codex";
}

/**
 * PATCH the editable fields of a task. Throws a typed {@link ApiError}
 * (`field_not_editable` 409, `invalid_phase` / `invalid_priority` 400,
 * lockfile 409, …) so the caller can branch on `err.code`.
 */
export async function updateTask(
  taskId: string,
  patch: TaskUpdatePatch,
): Promise<ExternalTask> {
  const json = await httpJsonTyped<{ task: ExternalTask }>(
    `${EXTERNAL_API}/tasks/${taskId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    },
  );
  return json.task;
}

export async function closeTask(taskId: string): Promise<ExternalTask> {
  const json = await httpJson<{ task: ExternalTask }>(
    `${EXTERNAL_API}/tasks/${taskId}/close`,
    { method: "POST" },
  );
  return json.task;
}

/**
 * iterate-2026-05-17-move-to-backlog (FR-01.32) — move an In-Progress
 * task back to the Backlog column (`state → draft`). Sibling of
 * `closeTask`: a pure registry-state flip, JSONL untouched. The server
 * accepts the five In-Progress states, returns 409 for `done`, and is
 * idempotent for an already-`draft` task.
 */
export async function moveTaskToBacklog(taskId: string): Promise<ExternalTask> {
  const json = await httpJson<{ task: ExternalTask }>(
    `${EXTERNAL_API}/tasks/${taskId}/backlog`,
    { method: "POST" },
  );
  return json.task;
}

export async function deleteTask(taskId: string): Promise<void> {
  await httpJson<{ ok: boolean }>(`${EXTERNAL_API}/tasks/${taskId}`, { method: "DELETE" });
}

export async function getTranscript(
  taskId: string,
  args: { fromByte?: number; expectFingerprint?: string | null; tailBytes?: number } = {},
): Promise<TranscriptResponse> {
  const q = new URLSearchParams();
  if (typeof args.fromByte === "number") q.set("fromByte", String(args.fromByte));
  if (args.expectFingerprint) q.set("expectFingerprint", args.expectFingerprint);
  if (args.tailBytes) q.set("tailBytes", String(args.tailBytes));
  const url = `${EXTERNAL_API}/tasks/${taskId}/transcript${q.size > 0 ? `?${q.toString()}` : ""}`;
  return await httpJson<TranscriptResponse>(url);
}

export async function listInbox(): Promise<InboxItem[]> {
  // The open Inbox page says so: the server then reads 2.0 projects as often as for the board.
  // A header, so the address stays the one every other reader of the list asks.
  const open = globalThis.location?.pathname === "/inbox";
  const url = `${EXTERNAL_API}/inbox`;
  const json = await httpJson<{ items: InboxItem[] }>(url, open ? { headers: { "x-shipwright-inbox": "open" } } : undefined);
  return json.items;
}

export async function dismissInboxItem(toolUseId: string): Promise<void> {
  await httpJson(`${EXTERNAL_API}/inbox/${toolUseId}/dismiss`, { method: "POST" });
}

export async function getDiagnostics(): Promise<DiagnosticsSnapshot> {
  return await httpJson<DiagnosticsSnapshot>("/api/diagnostics");
}

// -----------------------------------------------------------------------------
// Section 03 (iterate 3) — actions schema + preview + actions-stub wrappers.
// -----------------------------------------------------------------------------

import type { RenderableParamSchema } from "../types/action-schema";

export interface ActionDefinition {
  id: string;
  label: string;
  kind: "external_launch";
  description?: string;
  command_template?: string;
  /** FR-01.37 (#123) — the canonical Claude Code skill this action invokes
   *  (e.g. `/shipwright-iterate`). Read directly rather than guessed from
   *  `id` — an id-derived guess can name a skill that doesn't exist or
   *  isn't authorized. */
  slash_command?: string;
  modal_fields?: string[];
  runtime_default?: "claude" | "codex";
  /** true: the built-in "New campaign" of a 2.0 project. */
  campaign?: boolean;
  /** Phase-independent CLI parameters (new-iterate / new-pipeline). */
  parameters?: RenderableParamSchema[];
  /** Phase-bound CLI parameters keyed by phase id (new-task). */
  phase_parameters?: Record<string, RenderableParamSchema[]>;
}

export interface PhaseDefinition {
  id: string;
  label: string;
  color?: string;
  /**
   * iterate/v030-five-ux-fixes (P3) — when true, the New Task modal
   * renders the AutonomyToggle for this phase. Pipeline + Iterate modi
   * ignore this flag and always render the toggle.
   */
  supports_autonomy?: boolean;
}

export interface PreviewSpec {
  enabled: boolean;
  command: string | null;
  port: number | null;
  ready_path: string | null;
  ready_timeout_seconds: number | null;
}

export interface ResolvedProjectActions {
  actions: ActionDefinition[];
  phases: PhaseDefinition[];
  defaults: { autonomy: "guided" | "autonomous" };
  preview: PreviewSpec;
  diagnostics: Array<{ code: string; path?: string; detail?: string }>;
  /**
   * FR-01.27 — true iff the server loaded `<project.path>/.shipwright-webui/actions.json`
   * successfully (custom). false when bundled default was used. The
   * `diagnostics` array distinguishes "missing" (empty) from "malformed"
   * (contains `actions_file_malformed`). Optional in the type because
   * older WebUI builds may not include the field.
   */
  fromUser?: boolean;
}

/**
 * Typed error hierarchy. The decoder below maps a server's structured
 * `{error, detail, ...}` body to one of these classes; UI strings live in
 * the consuming components, never in this module (O11).
 */
export class ApiError extends Error {
  readonly code: string;
  readonly detail?: string;
  readonly status: number;
  readonly payload: Record<string, unknown>;
  constructor(code: string, status: number, payload: Record<string, unknown>) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.payload = payload;
    this.detail =
      typeof payload.detail === "string" ? payload.detail : undefined;
  }
}

export class InvalidPlaceholderApiError extends ApiError {
  readonly placeholder: string;
  readonly actionId: string;
  constructor(status: number, payload: Record<string, unknown>) {
    super("invalid_placeholder", status, payload);
    this.name = "InvalidPlaceholderApiError";
    this.placeholder = String(payload.placeholder ?? "");
    this.actionId = String(payload.actionId ?? "");
  }
}

export class PreviewApiError extends ApiError {
  readonly port?: number;
  readonly seconds?: number;
  constructor(code: string, status: number, payload: Record<string, unknown>) {
    super(code, status, payload);
    this.name = "PreviewApiError";
    this.port =
      typeof payload.port === "number" ? (payload.port as number) : undefined;
    this.seconds =
      typeof payload.seconds === "number"
        ? (payload.seconds as number)
        : undefined;
  }
}

const PREVIEW_ERROR_CODES = new Set([
  "preview_profile_invalid",
  "preview_port_in_use",
  "preview_spawn_failed",
  "preview_exited_early",
  "preview_timeout",
  "preview_unknown_error",
  "preview_unavailable",
]);

/**
 * Decode a Response with status ≥ 400 into a typed Error subclass. Never
 * produces UI strings — callers pick the toast copy based on `err.code`.
 */
export async function decodeApiError(r: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {};
  try {
    payload = (await r.json()) as Record<string, unknown>;
  } catch {
    payload = { error: `HTTP ${r.status}` };
  }
  const code = typeof payload.error === "string" ? payload.error : `http_${r.status}`;
  if (code === "invalid_placeholder") {
    return new InvalidPlaceholderApiError(r.status, payload);
  }
  if (PREVIEW_ERROR_CODES.has(code)) {
    return new PreviewApiError(code, r.status, payload);
  }
  return new ApiError(code, r.status, payload);
}

async function httpJsonTyped<T>(input: string, init?: RequestInit): Promise<T> {
  const r = await fetch(input, init);
  if (!r.ok) {
    throw await decodeApiError(r);
  }
  return (await r.json()) as T;
}

/**
 * Section 03 — resolved actions for a project. Hits
 * `GET /api/external/projects/:projectId/actions` and returns the full
 * shape including preview spec + loader diagnostics.
 */
export async function getProjectActions(
  projectId: string,
): Promise<ResolvedProjectActions> {
  return await httpJsonTyped<ResolvedProjectActions>(
    `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/actions`,
  );
}

/**
 * Section 03 — start the project's dev preview. Returns `{url, sessionId}`
 * on success. Throws PreviewApiError for the five structured failure codes
 * (plus `preview_unknown_error` for a bug; UI surfaces as generic toast).
 */
export async function startPreview(
  projectId: string,
): Promise<{ url: string; sessionId: string }> {
  return await httpJsonTyped<{ url: string; sessionId: string }>(
    `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/preview`,
    { method: "POST" },
  );
}

/**
 * Section 03 — invoked by the Project Wizard's "Custom" branch. Creates an
 * empty structured `.shipwright-webui/actions.json` in the user's project. Idempotent
 * on the server; a repeat call is a no-op on the disk content.
 *
 * `mode` is future-proofing — today only `"custom"` is honored server-side.
 */
export async function saveActionsStub(
  projectId: string,
  mode: "custom",
): Promise<{ path: string; created: boolean }> {
  void mode; // reserved for future server-side switches
  return await httpJsonTyped<{ path: string; created: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/actions-stub`,
    { method: "POST" },
  );
}

/**
 * FR-01.27 — replace `<project.path>/.shipwright-webui/actions.json` with the JSON
 * content of a user-uploaded file. Server validates JSON-parse + schema
 * + contract version before writing. The body is sent as `application/
 * json`; the server caps the payload at 256 KB and emits structured
 * error codes (`invalid_json`, `schema_validation_failed`,
 * `payload_too_large`, `project_not_found`, `project_path_unavailable`).
 */
export async function uploadActionsJson(
  projectId: string,
  jsonContent: string,
): Promise<{ path: string; written: boolean }> {
  return await httpJsonTyped<{ path: string; written: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/actions-upload`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: jsonContent,
    },
  );
}

/**
 * FR-01.27 — remove the project's `.shipwright-webui/actions.json`, falling back to
 * the bundled default on subsequent loads. Idempotent on the server —
 * `removed: false` indicates the file was already absent.
 */
export async function resetActionsJson(
  projectId: string,
): Promise<{ path: string; removed: boolean }> {
  return await httpJsonTyped<{ path: string; removed: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}/actions-upload`,
    { method: "DELETE" },
  );
}

// -----------------------------------------------------------------------------
// Section 04 (iterate 3) — tree + file routes for the SmartViewer 3-pane body.
// Server-side ships in section 04a; the client wrappers below live here so
// every caller (FolderTree, SmartViewer, renderers) imports from one place.
// -----------------------------------------------------------------------------

export interface TreeEntry {
  name: string;
  kind: "file" | "dir";
  ignored: boolean;
}

export interface TreeResponse {
  entries: TreeEntry[];
  /** FR-01.19: true when the server left gitignored entries out (a remote caller that did not ask for them). */
  ignoredOmitted?: boolean;
  /** FR-01.19: true when the remote default applied to this answer (the toggle starts off), even if nothing was left out. */
  ignoredDefault?: boolean;
}

/**
 * Section 04 — thrown by `fetchFileText` when either the server emits a 413
 * (file_too_large) or the client-side 1 MB cap is hit pre-flight. UI
 * components render a "File too large to preview inline" chip when they
 * catch this. Keeps renderer code free of status-code branching.
 */
export class FileTooLargeError extends Error {
  readonly maxBytes: number;
  readonly size?: number;
  readonly source: "server" | "client";
  constructor(maxBytes: number, source: "server" | "client", size?: number) {
    super("file_too_large");
    this.name = "FileTooLargeError";
    this.maxBytes = maxBytes;
    this.size = size;
    this.source = source;
  }
}

/** Client-side byte cap for text/markdown/code renderers (see plan § 7 G4 + O33). */
export const CLIENT_FILE_TEXT_MAX_BYTES = 1 * 1024 * 1024;

/**
 * Section 04 — fetch one level of the project's folder tree. `path` is a
 * project-root-relative POSIX path; the server's `pathGuard` refuses
 * traversal / absolute / drive-hop inputs.
 */
export async function fetchProjectTree(
  projectId: string,
  path?: string,
  opts: { includeIgnored?: boolean } = {},
): Promise<TreeResponse> {
  const q = new URLSearchParams();
  if (path !== undefined && path !== "") q.set("path", path);
  // FR-01.19: the explicit way to ask a remote-served app for gitignored entries.
  if (opts.includeIgnored) q.set("includeIgnored", "1");
  const url = `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/tree${
    q.size > 0 ? `?${q.toString()}` : ""
  }`;
  const r = await fetch(url);
  if (!r.ok) {
    throw await decodeApiError(r);
  }
  return (await r.json()) as TreeResponse;
}

/**
 * Section 04 — URL builder for the raw file endpoint. Used by
 * `ImageRenderer` (`<img src={fileUrl(...)}>`). No fetch here — the
 * component lets the browser stream the bytes directly.
 */
export function fileUrl(projectId: string, path: string): string {
  const q = new URLSearchParams({ path });
  return `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/file?${q.toString()}`;
}

/**
 * Section 04 — fetch file bytes as text for the Markdown / Code / Text
 * renderers. Applies the client-side 1 MB cap (plan § 7 G4 + O33) via a
 * HEAD-first round-trip when possible; when the server returns a 413 the
 * error is rethrown as {@link FileTooLargeError}.
 *
 * Returns `{text, size}` so callers can report size in a status chip. The
 * caller is responsible for UI branching on `FileTooLargeError` — this
 * function never produces a UI string.
 */
export async function fetchFileText(
  projectId: string,
  path: string,
): Promise<TextFile> {
  return fetchTextFile(fileUrl(projectId, path));
}

// -----------------------------------------------------------------------------
// iterate/multi-session-run-orchestrator-v2 — run-config wrappers.
// -----------------------------------------------------------------------------

import type { RunConfigResponse } from "./run-config-v2";
import { fetchTextFile, type TextFile } from "./fetchTextFile";

/**
 * GET /api/external/projects/:projectId/run-config
 *
 * Returns the parsed v2 config (with derived `readyToLaunchTasks` for the
 * UI's Continue Pipeline picker), or the typed status `missing | v1_legacy
 * | invalid` so the kanban falls back cleanly when no pipeline UI applies.
 *
 * Polling strategy lives in `useRunConfig()`; this wrapper is plain HTTP.
 */
export async function getRunConfig(
  projectId: string,
): Promise<RunConfigResponse> {
  return await httpJson<RunConfigResponse>(
    `${EXTERNAL_API}/projects/${encodeURIComponent(projectId)}/run-config`,
  );
}
