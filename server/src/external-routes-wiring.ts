import type { UpgradeWebSocket } from "hono/ws";
/*
 * server/src/external-routes-wiring.ts — builds the `createExternalRoutes`
 * injection object from index.ts's already-constructed singletons. Split
 * out (iterate-2026-09-07-leadwright-setup-wizard) to keep index.ts under
 * the bloat ceiling — pure object construction, no new behavior.
 */
import path from "node:path";

import { getProfilesDir, loadProfile as loadProfileReal } from "./core/profile-loader.js";
import { createPreviewProfileResolver, type ResolvedPreviewProfile } from "./core/custom-profile-loader.js";
import type { ProjectManager } from "./core/project-manager.js";
import type { SdkSessionsStore } from "./core/sdk-sessions-store.js";
import type { SessionWatcher } from "./core/session-watcher.js";
import type { PreviewSessionManager } from "./core/preview-session-manager.js";
import type { ScrollbackStore } from "./terminal/scrollback-store.js";
import type { SnapshotStore } from "./terminal/snapshot-store.js";
import type { PtyManager } from "./terminal/pty-manager.js";
import type { ServerConfig } from "./config.js";
import type { CreateExternalRoutesArgs } from "./external/create-external-routes-args.js";
import type { CodexTaskObserver } from "./core/codex-task-observer.js";
import { createSetupAccess } from "./core/setup-access.js";
import type { TrustedOriginPolicy } from "./lib/resolveTrustedOrigins.js";
import { wireAssistantStart, type AssistantStartWiring } from "./external/assistant-start/wiring.js";
import { sharedOperatorRouteAudit } from "./lib/operator-route-guard.js";
import { registerLearningLineRoutes } from "./routes/org-learning-lines.js";
import { registerLearningFoldRoute } from "./routes/org-learnings.js";
import { registerApprovalRoutes } from "./routes/org-approvals.js";
import { registerWatchWriteRoute } from "./routes/org-watch.js";
import { createAssistantWizardRouter } from "./routes/org-assistant-wizard.js";
import { registerAssistantEditRoutes } from "./routes/org-assistant-edit.js";
import { registerOrgPrincipalRoute } from "./routes/org-principal.js";
import { registerSkillWriteRoute } from "./routes/org-skill-write.js";
import { registerWorkReviewsRoutes } from "./routes/org-work-reviews.js";
import { registerAssistantChatRoutes } from "./routes/org-assistant-chats.js";
import { registerSkillCreatorRoute } from "./routes/org-skill-creator.js";
import { registerSkillEvolutionRoute } from "./routes/org-skill-evolution.js";
import { registerSkillImprovementRoute } from "./routes/org-skill-improvement.js";
import { createSkillCheckLedger, type SkillCheckLedger } from "./core/skill-check-ledger.js";

export interface ExternalRoutesWiringDeps {
  upgradeWebSocket?: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>;
  sdkSessionsStore: SdkSessionsStore;
  sessionWatcher: SessionWatcher;
  projectManager: ProjectManager;
  previewManager: PreviewSessionManager;
  scrollbackStore: ScrollbackStore;
  snapshotStore: SnapshotStore;
  ptyManager: PtyManager;
  honoHost: string;
  config: ServerConfig;
  /** Codex Light AC6 — feeds `codex_watcher` inbox rows. */
  codexWatcher?: Pick<CodexTaskObserver, "snapshot">;
  /** Codextender integration Part B.6 — see `CreateExternalRoutesArgs`. */
  getCodexIntegrationMode?: () => Promise<"light" | "codextender" | undefined>;
  getCodextenderPort?: () => Promise<number | undefined>;
  getCodexDefaultModel?: () => Promise<string | undefined>;
  /** WU 4A1 — the SAME policy object the CORS middleware uses (index.ts); the
   *  one operator-route guard is built on it and fronts every operator route:
   *  the assistant start route (and its liveness GET), fold, approvals (item
   *  approve/decline, output confirm, trust), the new-assistant wizard, the
   *  assistant page's Edit dialogs (WU 9B), the SKILL.md save (FR-01.81) and the archived restore. Without it none of them is mounted. */
  trustedOriginPolicy?: TrustedOriginPolicy;
}

export function buildExternalRoutesArgs(deps: ExternalRoutesWiringDeps): CreateExternalRoutesArgs {
  const {
    sdkSessionsStore,
    sessionWatcher,
    projectManager,
    previewManager,
    scrollbackStore,
    snapshotStore,
    ptyManager,
    honoHost,
    config,
    codexWatcher,
    getCodexIntegrationMode,
    getCodextenderPort,
    getCodexDefaultModel,
    trustedOriginPolicy,
  } = deps;

  // WU 9B: the skills the wizard's skill check reported; the assistant page's skill Edit sets only those.
  const skillCheckLedger = createSkillCheckLedger();
  const previewProfiles = createPreviewProfileResolver({
    bundled: (n) => loadProfileReal(n, getProfilesDir()) as ResolvedPreviewProfile | null,
  });

  const args: CreateExternalRoutesArgs = {
    store: sdkSessionsStore,
    watcher: sessionWatcher,
    // Section 02 — PATCH/POST projectId validation. Excludes the
    // synthesized Unassigned row (that sentinel is hard-coded valid
    // inside validateProjectIdOrError).
    getKnownProjectIds: () =>
      new Set(projectManager.getAll().filter((p) => !p.synthesized).map((p) => p.id)),
    // Section 03 — actions / preview / stub routes. Synthesized row
    // has no filesystem path so it's skipped by getProjectById.
    getProjectById: (id) => {
      const p = projectManager.getById(id);
      if (!p || p.synthesized) return undefined;
      return {
        id: p.id,
        name: p.name,
        path: p.path,
        profile: p.profile,
        synthesized: p.synthesized,
        // Without this every actions route would resolve the central dir for a
        // `shared` project (iterate-2026-10-29 doubt D1, kept for the new model).
        shared: p.shared,
        settings: p.settings ? { color: p.settings.color, shipwrightVersion: p.settings.shipwrightVersion } : undefined,
      };
    },
    previewManager,
    // Bundled profiles keep the sync snapshot loader; the user's own project / user
    // profiles are resolved through the shipwright resolver (custom-profile-loader).
    loadProfile: async (name: string, projectPath?: string, opts?: { fresh?: boolean }) =>
      (await previewProfiles.resolve(name, projectPath ?? "", opts)).profile,
    // ADR-068-A1: cascade-clean scrollback on DELETE /tasks/:id.
    scrollbackClearBestEffort: (taskId: string) => scrollbackStore.clearBestEffort(taskId),
    // Iterate C (ADR-087, MEDIUM-B1): cascade-clean the cell-state
    // snapshot on DELETE (secrets; privacy boundary). D19/F26: clear()
    // also sweeps the task's orphaned `.snapshot.tmp-*` strays.
    snapshotClearBestEffort: (taskId: string) => snapshotStore.clearBestEffort(taskId),
    // iterate-2026-05-08 v0.8.7 AC-1: live-pty lookup so transcript
    // poll can flip new-plain `active → idle` after pty-kill.
    // iterate-2026-05-18-inbox-terminal-prompts: peekTerminalText so
    // the inbox can detect a waiting AskUserQuestion picker from the
    // live @xterm/headless mirror.
    ptyManager: {
      get: (taskId: string) => ptyManager.get(taskId),
      kill: (taskId: string) => ptyManager.kill(taskId), // D01/F01 — teardown before clears
      stoppingSince: (taskId: string) => ptyManager.stoppingSince(taskId), // FR-01.86 unit 4: the view switch
      preflight: (taskId: string) => ptyManager.preflight(taskId),
      peekTerminalText: (taskId: string) => ptyManager.peekTerminalText(taskId),
    },
    honoHost, // FR-04.38 org-directory route family
    leadsRoot: config.leadsRoot,
    leadsRouteSecret: config.leadsRouteSecret,
    // iterate-2026-09-07-leadwright-setup-wizard (W14)
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    codexWatcher,
    getCodexIntegrationMode,
    getCodextenderPort,
    getCodexDefaultModel,
    primeOnStart: true,
    locationsFile: config.registryDir ? path.join(config.registryDir, "session-locations.json") : undefined,
    // WU 12: "already answered in the terminal" is read from the watched session's own task row and transcript.
    watchedSessions: { task: (id) => sdkSessionsStore.get(id), transcriptPath: async (uuid) => (await sessionWatcher.findByUuid(uuid))?.path ?? null },
    // WU 4A1 — also installs the pty create gate on the real ptyManager (assistant-start/wiring.ts).
    assistantStart: trustedOriginPolicy ? wireOperatorRoutes(deps, trustedOriginPolicy, skillCheckLedger) : undefined,
  };
  // WU 9A: the new-assistant wizard; its operator calls sit behind the start route's guard (and so its audit sink).
  if (args.assistantStart && trustedOriginPolicy) args.assistantWizard = wireAssistantWizard(deps, args.assistantStart, trustedOriginPolicy, skillCheckLedger);
  return args;
}

/**
 * The routes that act with Leadwright's operator secret: WU 4A1's start
 * route, WU 10's fold route, WU 14C's learning-line routes and WU 6's approval routes (item approve/decline,
 * output confirm, trust). They share ONE operator-route audit sink and ONE
 * guard: a second sink over the same file would move the first one's live
 * file to `.1` on its first write (`fileOperatorRouteAudit`). The fold and
 * approval routes ride on the start router, which `external/routes.ts`
 * already mounts.
 */
function wireOperatorRoutes(deps: ExternalRoutesWiringDeps, policy: TrustedOriginPolicy, skillCheckLedger: SkillCheckLedger): AssistantStartWiring {
  const { config, sdkSessionsStore, ptyManager, sessionWatcher, honoHost } = deps;
  const audit = sharedOperatorRouteAudit(config.registryDir); // shared with the chat wiring
  const start = wireAssistantStart({
    store: sdkSessionsStore,
    ptyManager,
    policy,
    projects: () => deps.projectManager.getAll(),
    dataDir: config.registryDir,
    audit,
    leadsRoot: config.leadsRoot,
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    jsonlExistsOnDisk: async (uuid) => (await sessionWatcher.findByUuid(uuid)) !== null,
    transcriptMtimeMs: async (uuid) => (await sessionWatcher.findByUuid(uuid))?.mtimeMs ?? null,
    transcriptPath: async (uuid) => (await sessionWatcher.findByUuid(uuid))?.path ?? null, // WU 11: the answer route
    sweepAtBoot: true, // WU 4A2: sessions a restart interrupted reach the board
  });
  // The start route's own guard (WU 14A returns it): same policy, same audit sink.
  const operatorGuard = start.operatorRouteGuard;
  if (policy.mode === "any") {
    // Open profile: every Origin is trusted, so the operator guard reduces to
    // "Sec-Fetch-Site: same-origin and an Origin" (plain http is refused, WU 4A3). Say so once at startup (the only such line).
    console.warn(`[operator-routes] ${policy.describe()}: operator routes (start, liveness, fold, approve, decline, confirm, trust, watch, wizard, edit, skill write, restore, and Shipwright 2.0 new change, campaign start, answer, resume, stop) accept any browser Origin that comes with Sec-Fetch-Site: same-origin; plain http is refused`);
  }
  const learningDeps = { leadsRoot: config.leadsRoot, honoHost, leadwrightCheckoutRoot: config.leadwrightCheckoutRoot, operatorGuard };
  registerLearningFoldRoute(start.router, learningDeps);
  // WU 14C: edit and remove one learnings line, same router, guard and sink.
  registerLearningLineRoutes(start.router, learningDeps);
  registerApprovalRoutes(start.router, {
    leadsRoot: config.leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    operatorGuard,
  });
  // WU 12: the "Watched by" control of a task (`watch set|clear`), same router, guard and sink; the CLI reads the WebUI's own task list.
  registerWatchWriteRoute(start.router, {
    leadsRoot: config.leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    operatorGuard,
    sdkSessionsPath: path.join(config.registryDir, "sdk-sessions.json"),
  });
  // WU 9B: the assistant page's Edit dialogs, on the same router, guard and sink.
  registerAssistantEditRoutes(start.router, {
    leadsRoot: config.leadsRoot,
    honoHost,
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    operatorGuard,
    skillCheckLedger,
  });
  // FR-01.81: saving an assistant's SKILL.md, same router, guard and sink.
  registerOrgPrincipalRoute(start.router, learningDeps);
  registerSkillWriteRoute(start.router, learningDeps);
  registerSkillImprovementRoute(start.router, learningDeps);
  registerSkillEvolutionRoute(start.router, learningDeps);
  registerSkillCreatorRoute(start.router, learningDeps, deps.upgradeWebSocket);
  registerAssistantChatRoutes(start.router, learningDeps, deps.upgradeWebSocket);
  registerWorkReviewsRoutes(start.router, learningDeps);
  return start;
}

function wireAssistantWizard(deps: ExternalRoutesWiringDeps, start: AssistantStartWiring, policy: TrustedOriginPolicy, skillCheckLedger: SkillCheckLedger) {
  const { config, honoHost } = deps;
  return createAssistantWizardRouter({
    honoHost,
    leadsRoot: config.leadsRoot,
    leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
    sdkSessionsPath: path.join(config.registryDir, "sdk-sessions.json"),
    operatorGuard: start.operatorRouteGuard,
    setupPort: config.port,
    setupAccess: createSetupAccess({ host: honoHost, port: config.port, originAllowed: policy.isAllowed }),
    setupProjects: () => deps.projectManager.getAll().filter((project) => !project.synthesized),
    skillCheckLedger,
  });
}
