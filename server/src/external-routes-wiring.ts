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
import type { CodexTaskWatcher } from "./core/codex-task-watcher.js";
import type { TrustedOriginPolicy } from "./lib/resolveTrustedOrigins.js";
import { wireAssistantStart } from "./external/assistant-start/wiring.js";
import { createOperatorRouteGuard, fileOperatorRouteAudit } from "./lib/operator-route-guard.js";
import { createAssistantWizardRouter } from "./routes/org-assistant-wizard.js";

export interface ExternalRoutesWiringDeps {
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
  codexWatcher?: Pick<CodexTaskWatcher, "snapshot">;
  /** Codextender integration Part B.6 — see `CreateExternalRoutesArgs`. */
  getCodexIntegrationMode?: () => Promise<"light" | "codextender" | undefined>;
  getCodextenderPort?: () => Promise<number | undefined>;
  /** WU 4A1 — the SAME policy object the CORS middleware uses (index.ts); the
   *  assistant start route's operator-route guard is built on it. Without it
   *  the start route is not mounted. */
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
    trustedOriginPolicy,
  } = deps;

  // ONE audit sink for every operator route: each sink rotates the file on its first write.
  const operatorAudit = trustedOriginPolicy ? fileOperatorRouteAudit(config.registryDir) : undefined;

  const previewProfiles = createPreviewProfileResolver({
    bundled: (n) => loadProfileReal(n, getProfilesDir()) as ResolvedPreviewProfile | null,
  });

  return {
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
        settings: p.settings ? { color: p.settings.color } : undefined,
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
    // WU 4A1 — also installs the pty create gate on the real ptyManager (assistant-start/wiring.ts).
    assistantStart: trustedOriginPolicy
      ? wireAssistantStart({
          store: sdkSessionsStore,
          ptyManager,
          policy: trustedOriginPolicy,
          dataDir: config.registryDir,
          leadsRoot: config.leadsRoot,
          leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
          jsonlExistsOnDisk: async (uuid) => (await sessionWatcher.findByUuid(uuid)) !== null,
          audit: operatorAudit,
        })
      : undefined,
    // WU 9A — the new-assistant wizard; its two operator calls sit behind the same guard and audit.
    assistantWizard:
      trustedOriginPolicy && operatorAudit
        ? createAssistantWizardRouter({
            honoHost,
            leadsRoot: config.leadsRoot,
            leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
            sdkSessionsPath: path.join(config.registryDir, "sdk-sessions.json"),
            operatorGuard: createOperatorRouteGuard({ policy: trustedOriginPolicy, audit: operatorAudit }),
          })
        : undefined,
  };
}
