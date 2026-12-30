/*
 * wiring.ts — the assistant work route and the three places where its cards
 * differ from other cards (FR-01.82). Built once, inside the assistant start
 * wiring, which owns the pty manager's single create gate and exit listener:
 *
 *   - `shellRefusal`: no shell takes a card's terminal between card and process;
 *   - `launchRefusal`: no ordinary launch while a start is pending or the
 *     started session still runs (it would type into that session);
 *   - `onExit`: an ended session frees its running slot.
 */
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";

import { verifyDaemonToken } from "../../core/leadwright-daemon-token.js";
import { resolveSecretsDir } from "../../core/leadwright-operator-secret.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { createTriageLock } from "../../core/triage-lock.js";
import { droppingReminderDue } from "../../core/reminder-due-cache.js";
import { runTriageCli } from "../../core/triage-cli-runner.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import { resolveClaudeExecutable } from "../assistant-start/claude-launch.js";
import { checkFolderTrust } from "../assistant-start/folder-trust.js";
import { createLedger } from "./ledger.js";
import { FOREIGN_START_MS } from "./limits.js";
import type { WorkProject } from "./project-check.js";
import { createWorkRouter, type WorkRouteDeps, type WorkStore } from "./route.js";
import { workClaudeRuns } from "./session-view.js";

export interface AssistantWorkWiringDeps {
  store: WorkStore;
  ptyManager: Pick<PtyManager, "get" | "spawn" | "kill"> & Partial<Pick<PtyManager, "preflight">>;
  dataDir: string;
  leadsRoot: string;
  /** The registered projects; without them nothing is ever started. */
  projects?: () => WorkProject[];
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  /** Test seams. */
  overrides?: Partial<WorkRouteDeps>;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Settings, secrets and this program's own data: no work session starts there, below or above. */
function protectedDirs(home: string, dataDir: string): string[] {
  const secrets = resolveSecretsDir();
  return [
    path.join(home, ".claude"),
    path.join(home, ".shipwright-webui"),
    path.join(home, ".leadwright-secrets"),
    dataDir,
    ...(secrets.ok ? [secrets.dir] : []),
    ...(process.env.CLAUDE_CONFIG_DIR ? [process.env.CLAUDE_CONFIG_DIR] : []),
  ];
}

export function wireAssistantWork(deps: AssistantWorkWiringDeps) {
  const owner = deps.overrides?.owner ?? { pid: process.pid, instance: randomUUID() };
  const inFlight = deps.overrides?.inFlight ?? new Set<string>();
  const ledger = deps.overrides?.ledger ?? createLedger(deps.dataDir);
  const spawned = new WeakMap<object, string>();
  const home = deps.overrides?.homeDir ?? os.homedir();

  const router = createWorkRouter({
    store: deps.store,
    ptyManager: deps.ptyManager,
    leadsRoot: deps.leadsRoot,
    jsonlExistsOnDisk: deps.jsonlExistsOnDisk,
    projects: deps.projects ?? (() => []),
    folderTrust: (folder) => checkFolderTrust(folder),
    homeDir: home,
    protectedDirs: deps.overrides?.protectedDirs ?? protectedDirs(home, deps.dataDir),
    verifyToken: (presented) => verifyDaemonToken(presented),
    claudeExecutable: () => resolveClaudeExecutable(),
    campaignLock: createTriageLock(),
    promote: droppingReminderDue(runTriageCli),
    pidAlive,
    onSpawned: (child, key) => void spawned.set(child, key),
    ...deps.overrides,
    owner,
    inFlight,
    ledger,
  });

  const pending = (task: ExternalTask): boolean => {
    const work = task.assistantWork;
    if (work === undefined || work.spawnedAt !== undefined || task.state === "done") return false;
    if (inFlight.has(task.taskId)) return true;
    // Another server's start: only while it can still be under way (a process id is reused after a crash).
    const young = Date.now() - Date.parse(work.startedAt) < FOREIGN_START_MS;
    return work.owner.instance !== owner.instance && young && (deps.overrides?.pidAlive ?? pidAlive)(work.owner.pid);
  };

  return {
    router,
    shellRefusal: (task: ExternalTask): string | null => (pending(task) ? "a work session is starting in this task's terminal" : null),
    launchRefusal: (task: ExternalTask): string | null => {
      if (task.assistantWork === undefined) return null;
      return pending(task) || workClaudeRuns(task.taskId, deps.ptyManager) ? "assistant_work_session_running" : null;
    },
    onExit: (taskId: string, meta: object): void => {
      const key = spawned.get(meta);
      if (key === undefined) return;
      void ledger
        .locked(async () => {
          const entry = ledger.entries().find((e) => e.key === key && e.taskId === taskId);
          if (entry !== undefined) ledger.put({ ...entry, endedAt: new Date().toISOString() });
        })
        .catch((err: unknown) => console.warn(`[assistant-work] task ${taskId}: exit not recorded: ${(err as Error).message}`));
    },
  };
}
