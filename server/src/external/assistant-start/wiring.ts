/*
 * wiring.ts — builds the assistant start route and the terminal ownership
 * gate from the server's singletons (assistant-sessions WU 4A1). Called once
 * by `external-routes-wiring.ts`.
 *
 *   - Installs the pty create gate: no shell pty is created for an
 *     assistant's task (WS attach, prewarm, paste-image), see
 *     terminal/pty-create-gate.ts and assistant-task.ts.
 *   - Returns the launch route's refusal check (`launchRefusal`): the
 *     ordinary launch never types a command for an assistant's task.
 *   - Returns the start router, with the operator-route guard built on the
 *     SAME TrustedOriginPolicy object the CORS middleware uses, its audit in
 *     the WebUI's data folder, after the org write guard.
 *   - Returns that one operator-route guard (WU 14A), so every other
 *     operator route (the Org page's restore) shares the same policy and
 *     the same audit file instead of opening a second sink on it.
 *
 *   - WU 11: mounts the watcher answer route (POST .../answer, daemon token
 *     only) and its Mission activity read (GET .../answers) on the same
 *     router; the route keeps its own audit in the data folder.
 *
 *   - WU 4A2: mounts the liveness read (GET on the start route's path, same
 *     auth), records an interrupted session when its pty exits (the pty
 *     manager's exit listener) and, when `sweepAtBoot` is set, once at boot
 *     (a WebUI restart kills every pty), and returns the
 *     inbox's `assistant_session` notices (presence-gated: none without a
 *     usable leadwright.json), plus the waiting work sessions (FR-01.82).
 *
 * When the policy trusts any Origin (HONO_HOST, or the `open` network
 * profile) the operator-route guard reduces to "an Origin is present" plus the Sec-Fetch-Site check; that
 * is logged once here, at startup (WU B2 carry-over).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { verifyDaemonToken } from "../../core/leadwright-daemon-token.js";
import { fileAnswerAudit } from "../assistant-answer/answer-audit.js";
import { fileAnswerItems } from "../assistant-answer/answer-items.js";
import { registerAnswerRoutes } from "../assistant-answer/answer-route.js";
import { readLeadwrightState } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { AggregatedEntry } from "../inbox/_types.js";
import { createOperatorRouteGuard, fileOperatorRouteAudit, type OperatorRouteAuditSink } from "../../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { MiddlewareHandler } from "hono";
import { wireAssistantWork, type AssistantWorkWiringDeps } from "../assistant-work/wiring.js";
import { workWaitingNotices } from "../assistant-work/session-view.js";
import type { WorkProject } from "../assistant-work/project-check.js";
import type { WorkStore } from "../assistant-work/route.js";
import { classifyAssistantTask, shellRefusalFor, type ReadStateFn } from "./assistant-task.js";
import { chatSessionRefusal } from "../../chat/chat-registry.js";
import { resolveClaudeExecutable } from "./claude-launch.js";
import { createStartAuth } from "./start-auth.js";
import { assistantSessionNotices, createLivenessRouter, sweepInterrupted, type LivenessStore } from "./liveness-route.js";
import { SPAWNED_RUNS, STARTS_IN_FLIGHT, recordInterrupted } from "./session-run.js";
import { createStartRouter } from "./start-route.js";
import { isSwDraft, type SwDraftProject } from "../../core/sw-draft.js";
import { createWakeCloseRouter, type WakeCloseStore } from "./wake-close.js";
import { createTaskClaimOnDisk, type TaskClaimFields } from "./task-claim-on-disk.js";

/** How long the exit listener waits before its one retry of an unrecorded interruption. */
const EXIT_RETRY_MS = 2_000;

/** The checkout this server runs from: server/{src,dist}/external/assistant-start -> four levels up. */
export const WEBUI_CHECKOUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

export interface AssistantStartWiringDeps {
  store: LivenessStore & Pick<WakeCloseStore, "patch"> & WorkStore;
  /** FR-01.82: the registered projects an assistant work start may use; without them none starts. */
  projects?: () => WorkProject[];
  /** Test seams of the work route. */
  workOverrides?: AssistantWorkWiringDeps["overrides"];
  ptyManager: PtyManager;
  policy: TrustedOriginPolicy;
  /** The WebUI's data folder (`config.registryDir`): audit file, task list. */
  dataDir: string;
  leadsRoot: string;
  leadwrightCheckoutRoot: string | undefined;
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  /** The transcript's mtime (ms) or null; did_not_start for a resumed session (WU 4A3). */
  transcriptMtimeMs?: (sessionUuid: string) => Promise<number | null>;
  /** WU 11 — the transcript file of a session, or null; without it the answer route finds no transcript. */
  transcriptPath?: (sessionUuid: string) => Promise<string | null>;
  readState?: ReadStateFn;
  audit?: OperatorRouteAuditSink;
  /** The claim fields on disk (default: read from `<dataDir>/sdk-sessions.json`). */
  claimOnDisk?: (taskId: string) => TaskClaimFields | null | undefined;
  /** WU 4A2 — record interrupted sessions once at boot (a restart kills every pty); off in tests. */
  sweepAtBoot?: boolean;
}

export interface AssistantStartWiring {
  router: ReturnType<typeof createStartRouter>;
  /** 409 code for the ordinary launch: an assistant's task, or a claimed task while Leadwright's state is unusable. */
  launchRefusal: (task: ExternalTask, ignoreLiveChat?: boolean) => string | null;
  /** The operator-route guard the start route uses; mounted by every other operator route (WU 14A). */
  operatorRouteGuard: MiddlewareHandler;
  /** WU 4A2 — the liveness read (GET .../start-in-terminal). */
  livenessRouter: ReturnType<typeof createLivenessRouter>;
  /** WU 4A2 — inbox rows for interrupted and idle assistant sessions. */
  inboxNotices: () => AggregatedEntry[];
}

export function wireAssistantStart(deps: AssistantStartWiringDeps): AssistantStartWiring {
  const readState = deps.readState ?? ((root: string) => readLeadwrightState(root));
  const verdictOf = (task: TaskClaimFields) => classifyAssistantTask(task, deps.leadsRoot, readState);

  // The in-memory row is stale until a refresh: a claim the daemon just wrote is on disk only.
  const claimOnDisk = deps.claimOnDisk ?? createTaskClaimOnDisk(path.join(deps.dataDir, "sdk-sessions.json"));
  // FR-01.82: work sessions assistants start in projects (ordinary cards, own route).
  const work = wireAssistantWork({ store: deps.store, ptyManager: deps.ptyManager, dataDir: deps.dataDir, leadsRoot: deps.leadsRoot, projects: deps.projects, jsonlExistsOnDisk: deps.jsonlExistsOnDisk, overrides: deps.workOverrides });
  deps.ptyManager.setCreateGate((taskId) => {
    const task = deps.store.get(taskId);
    if (task === undefined) return null;
    const starting = work.shellRefusal(task);
    if (starting !== null) return starting;
    const fromMemory = shellRefusalFor(verdictOf(task));
    if (fromMemory !== null) return fromMemory;
    const disk = claimOnDisk(taskId);
    if (disk === undefined) {
      // The task list cannot be read: a shell only when Leadwright is not set up at all; a broken leadwright.json is not "absent".
      const state = readState(deps.leadsRoot);
      return !state.ok && state.reason === "absent" ? null : "the task list cannot be read right now; an assistant's task gets no plain shell";
    }
    return disk === null ? null : shellRefusalFor(verdictOf(disk));
  });

  // The any-origin startup warning is external-routes-wiring.ts's single [operator-routes] line (it names every route).
  const operatorRouteGuard = createOperatorRouteGuard({ policy: deps.policy, audit: deps.audit ?? fileOperatorRouteAudit(deps.dataDir) });
  const auth = createStartAuth({
    verifyToken: (presented) => verifyDaemonToken(presented),
    browserGuards: [orgWriteGuard, operatorRouteGuard],
  });
  const router = createStartRouter({
    store: deps.store,
    ptyManager: deps.ptyManager,
    auth,
    leadsRoot: deps.leadsRoot,
    leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot,
    webuiCheckout: WEBUI_CHECKOUT,
    sdkSessionsPath: path.join(deps.dataDir, "sdk-sessions.json"),
    readState,
    claudeExecutable: () => resolveClaudeExecutable(),
    jsonlExistsOnDisk: deps.jsonlExistsOnDisk,
    isSwDraft: (task) => isSwDraft(task, deps.projects?.().find((pr) => pr.id === task.projectId) as SwDraftProject),
  });
  registerAnswerRoutes(router, {
    store: deps.store,
    ptyManager: deps.ptyManager,
    leadsRoot: deps.leadsRoot,
    readState,
    verifyToken: (presented) => verifyDaemonToken(presented),
    transcriptPath: deps.transcriptPath ?? (async () => null),
    audit: fileAnswerAudit(deps.dataDir),
    items: fileAnswerItems(deps.dataDir),
  });
  // Wake-session WU 4: the daemon-token-only close of a wake task (ends its terminal); the in-session `task done` uses /close.
  router.route("/", createWakeCloseRouter({ store: deps.store, ptyManager: deps.ptyManager, verifyToken: (presented) => verifyDaemonToken(presented) }));
  router.route("/", work.router);
  const launchRefusal = (task: ExternalTask, ignoreLiveChat = false): string | null => {
    const chat = ignoreLiveChat ? null : chatSessionRefusal(task.taskId); // FR-01.86: one writer per session; also refuses a fork of the task (R-19d: the launch handover asks without it, to see every other refusal)
    if (chat !== null) return chat;
    const refused = work.launchRefusal(task);
    if (refused !== null) return refused;
    const kind = verdictOf(task).kind;
    return kind === "assistant" ? "assistant_task_uses_start_route" : kind === "unknown" ? "leadwright_state_unusable" : null;
  };

  const liveness = { store: deps.store, ptyManager: deps.ptyManager, leadsRoot: deps.leadsRoot, readState, jsonlExistsOnDisk: deps.jsonlExistsOnDisk, transcriptMtimeMs: deps.transcriptMtimeMs };
  const livenessRouter = createLivenessRouter({ ...liveness, auth });
  // Claude Code's process is gone (closed, reaped, exited): a started, unfinished session is interrupted.
  deps.ptyManager.setExitListener((taskId, meta) => {
    work.onExit(taskId, meta);
    // Only the run this very pty was spawned for: a late exit never marks a newer start.
    const runId = SPAWNED_RUNS.get(meta);
    const task = deps.store.get(taskId);
    if (!isClaudeProgram(meta.shell) || runId === undefined || task === undefined || task.state === "done") return;
    const record = () => recordInterrupted(deps.store, taskId, runId, "process_exited", new Date(), () => deps.ptyManager.get(taskId) === undefined && !STARTS_IN_FLIGHT.has(taskId));
    // One retry: an unrecorded exit would read "running elsewhere" on other servers until this one restarts.
    void record()
      // unref: a pending retry never keeps the server process alive on shutdown.
      .catch(() => new Promise((r) => setTimeout(r, EXIT_RETRY_MS).unref()).then(record))
      .catch((err: unknown) => console.warn(`[assistant-start] task ${taskId}: interrupted session not recorded: ${(err as Error).message}`));
  });
  if (deps.sweepAtBoot === true) {
    void sweepInterrupted(liveness).catch((err: unknown) => console.warn(`[assistant-start] interrupted-session sweep failed: ${(err as Error).message}`));
  }
  const inboxNotices = (): AggregatedEntry[] => [
    ...(readState(deps.leadsRoot).ok ? assistantSessionNotices(deps.store, deps.ptyManager) : []),
    ...workWaitingNotices(deps.store.list(), deps.ptyManager), // FR-01.82
  ];
  return { router, launchRefusal, operatorRouteGuard, livenessRouter, inboxNotices };
}
