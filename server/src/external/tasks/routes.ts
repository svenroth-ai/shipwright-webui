/*
 * external/tasks/routes.ts — task lifecycle registration shell.
 *
 * Owns:
 *   POST   /api/external/tasks                  (create.ts)
 *   GET    /api/external/tasks                  (list-get.ts)
 *   GET    /api/external/tasks/:id              (list-get.ts)
 *   PATCH  /api/external/tasks/:id              (patch.ts)
 *   POST   /api/external/tasks/:id/fork         (lifecycle.ts)
 *   POST   /api/external/tasks/:id/close        (lifecycle.ts)
 *   POST   /api/external/tasks/:id/backlog      (lifecycle.ts)
 *   POST   /api/external/tasks/:id/reopen       (lifecycle.ts)
 *   DELETE /api/external/tasks/:id              (lifecycle.ts)
 *   POST   /api/external/tasks/:id/view         (../task-view/routes.ts)
 *
 * Per-endpoint handlers split into siblings to keep this shell ≤ 300 LOC.
 */

import { Hono, type MiddlewareHandler } from "hono";

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { SdkSessionsStore, type ExternalTask } from "../../core/sdk-sessions-store.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

import { registerTasksCreate } from "./create.js";
import { registerTasksListGet } from "./list-get.js";
import { registerTasksPatch } from "./patch.js";
import { registerTasksLifecycle } from "./lifecycle.js";
import { registerTasksFork } from "./fork.js";
import { registerTaskView } from "../task-view/routes.js";
import { createSwTaskRouter } from "../sw-task/routes.js";

export interface TasksRouterDeps {
  store: SdkSessionsStore;
  watcher: SessionWatcher;
  // D01/F01 — `kill` tears down the live embedded pty on DELETE (optional:
  // legacy/test harnesses pass `{ get }` only).
  ptyManager: {
    get(taskId: string): unknown;
    kill?(taskId: string): void | Promise<void>;
    // FR-01.86 unit 4 - the view switch waits for the pty to be gone (optional like `kill`).
    stoppingSince?(taskId: string): number | null;
    preflight?(taskId: string): Promise<void>;
  };
  getKnownProjectIds?: () => Set<string>;
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  scrollbackClearBestEffort?: (taskId: string) => Promise<void>;
  snapshotClearBestEffort?: (taskId: string) => Promise<void>;
  /** Codextender integration Part B.6 — see `CreateExternalRoutesArgs`. */
  getCodextenderPort?: () => Promise<number | undefined>;
  getCodexDefaultModel?: () => Promise<string | undefined>;
  /** WU 4A2 — the same refusal as the ordinary launch: no fork of an assistant's task. */
  launchRefusal?: (task: ExternalTask) => string | null;
  /** Wake-session WU 4: Leadwright's leads folder (a wake task's default cwd). */
  leadsRoot?: string;
  /** In front of the write routes of a 2.0 project; without it they refuse. */
  operatorGuard?: MiddlewareHandler;
  /** Test seam: the daemon-token check for the create of a wake task. */
  verifyToken?: (presented: string) => DaemonTokenCheck;
}

export function createTasksRouter(deps: TasksRouterDeps): Hono {
  const app = new Hono();
  // Shipwright 2.0 change ids (`sw:...`) are answered or refused here; this router is mounted before every other task route.
  const drafts = {
    // Read from disk first, as the launch route does: a claim is written by another process.
    get: async (taskId: string) => (await deps.store.refreshRowFromDisk(taskId)) ?? deps.store.get(taskId),
    // The ordinary delete, so that a shell or chat opened on the draft's page goes with it.
    remove: async (taskId: string) => {
      const res = await app.request(`/api/external/tasks/${taskId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`draft not deleted: HTTP ${res.status}`);
    },
  };
  app.route("/", createSwTaskRouter({ getProjectById: deps.getProjectById, drafts, operatorGuard: deps.operatorGuard }));
  registerTasksCreate(app, {
    store: deps.store,
    ptyManager: deps.ptyManager,
    getKnownProjectIds: deps.getKnownProjectIds,
    getProjectById: deps.getProjectById,
    leadsRoot: deps.leadsRoot,
    verifyToken: deps.verifyToken,
    operatorGuard: deps.operatorGuard,
  });
  registerTasksListGet(app, {
    store: deps.store,
    watcher: deps.watcher,
    ptyManager: deps.ptyManager,
    listProjects: () => [...(deps.getKnownProjectIds?.() ?? [])].flatMap((id) => deps.getProjectById?.(id) ?? []),
  });
  registerTasksPatch(app, {
    leadsRoot: deps.leadsRoot,
    operatorGuard: deps.operatorGuard,
    store: deps.store,
    ptyManager: deps.ptyManager,
    getKnownProjectIds: deps.getKnownProjectIds,
    getProjectById: deps.getProjectById,
  });
  registerTasksLifecycle(app, {
    store: deps.store,
    ptyManager: deps.ptyManager,
    scrollbackClearBestEffort: deps.scrollbackClearBestEffort,
    snapshotClearBestEffort: deps.snapshotClearBestEffort,
  });
  registerTaskView(app, { store: deps.store, ptyManager: deps.ptyManager }); // FR-01.86 unit 4: POST /tasks/:id/view
  registerTasksFork(app, {
    store: deps.store,
    ptyManager: deps.ptyManager,
    getProjectById: deps.getProjectById,
    getCodextenderPort: deps.getCodextenderPort,
    getCodexDefaultModel: deps.getCodexDefaultModel,
    launchRefusal: deps.launchRefusal,
  });
  return app;
}
