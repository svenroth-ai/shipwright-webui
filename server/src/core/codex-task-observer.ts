import type { ExternalTask } from "./sdk-sessions-store.js";
import type { OracleOutcome, RunCodexOracleInput } from "./codex-oracle-runner.js";

export const LAUNCH_CONFIRM_TIMEOUT_MS = 90 * 1000;
// Preserve the former default cadence for completion checks, not reminders.
export const COMPLETION_CHECK_QUIET_MS = 15 * 60 * 1000;

export interface CodexObserverNotice {
  taskId: string;
  kind: "delivery_error" | "launch_confirmation_failed";
  detail: string;
  at: number;
}

interface CodexTaskObserverDeps {
  store: {
    list(): ExternalTask[];
    patch(taskId: string, patch: Partial<ExternalTask>): ExternalTask | undefined;
    persist(): Promise<void>;
  };
  ptyManager: {
    getLastDataAt(taskId: string): number | null;
    lastInputAt?(taskId: string): number | null;
  };
  getProjectById(id: string): { path: string } | undefined;
  runOracle(input: RunCodexOracleInput): Promise<OracleOutcome>;
  isAutonomousCampaign?(projectRoot: string, sessionUuid: string): boolean;
  discoverThreadId?(args: {
    cwd: string;
    sinceIso: string;
    excludeThreadIds: ReadonlySet<string>;
  }): Promise<string | null>;
  now?: () => number;
}

/** Reads terminal activity; only the task store and ephemeral notices can change. */
export class CodexTaskObserver {
  private readonly notices = new Map<string, CodexObserverNotice>();
  private readonly now: () => number;
  private ticking = false;

  constructor(private readonly deps: CodexTaskObserverDeps) {
    this.now = deps.now ?? Date.now;
  }

  snapshot(): CodexObserverNotice[] {
    return [...this.notices.values()];
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const allTasks = this.deps.store.list();
      const tasks = allTasks.filter((task) => task.runtime === "codex" &&
        (task.state === "active" || task.state === "awaiting_external_start"));
      const states = new Map(allTasks.map((task) => [task.taskId, task.state]));
      for (const [id, notice] of this.notices) {
        const state = states.get(id);
        // A launch may be acknowledged and become idle between ticks. An idle
        // transcript resolves a launch warning, but not a delivery failure.
        if (!state || state === "done" ||
          (notice.kind === "launch_confirmation_failed" && state !== "awaiting_external_start")) {
          this.notices.delete(id);
        }
      }
      const claimedThreadIds = new Set(allTasks.flatMap((task) => task.threadId ? [task.threadId] : []));
      for (const task of tasks) await this.checkTask(task, claimedThreadIds);
    } finally {
      this.ticking = false;
    }
  }

  private async checkTask(task: ExternalTask, claimedThreadIds: Set<string>): Promise<void> {
    const { taskId } = task;
    const { ptyManager, store, discoverThreadId } = this.deps;
    const lastDataAt = ptyManager.getLastDataAt(taskId);
    if (lastDataAt === null) {
      this.notices.delete(taskId);
      return;
    }

    if (!task.threadId && task.launchedAt && discoverThreadId) {
      const threadId = await discoverThreadId({
        cwd: task.cwd, sinceIso: task.launchedAt, excludeThreadIds: claimedThreadIds,
      });
      if (threadId) {
        claimedThreadIds.add(threadId);
        store.patch(taskId, { threadId });
        await store.persist();
      }
    }

    const project = this.deps.getProjectById(task.projectId);
    const campaignOwnsSession = () => project &&
      this.deps.isAutonomousCampaign?.(project.path, task.sessionUuid);
    const lastInput = () => ptyManager.lastInputAt?.(taskId) ?? null;
    const lastInputAt = lastInput();
    const silenceMs = this.now() - Math.max(lastDataAt, lastInputAt ?? lastDataAt);
    if ((this.notices.has(taskId) || silenceMs >= LAUNCH_CONFIRM_TIMEOUT_MS) && campaignOwnsSession()) {
      this.notices.delete(taskId);
      return;
    }

    if (task.state === "awaiting_external_start") {
      if (silenceMs >= LAUNCH_CONFIRM_TIMEOUT_MS) {
        this.setNotice(taskId, "launch_confirmation_failed",
          "Codex never produced output after launch — the terminal may not have started correctly.");
      }
      // Terminal output alone does not confirm that the session started.
      return;
    }
    // The launch can be acknowledged while thread discovery awaits.
    if (this.notices.get(taskId)?.kind === "launch_confirmation_failed") this.notices.delete(taskId);
    if (silenceMs < COMPLETION_CHECK_QUIET_MS || !project) return;

    const outcome = await this.deps.runOracle({
      projectRoot: project.path, phase: task.phase ?? "", session: task.sessionUuid, since: task.launchedAt,
    });
    if (campaignOwnsSession()) {
      this.notices.delete(taskId);
      return;
    }
    if (ptyManager.getLastDataAt(taskId) !== lastDataAt || lastInput() !== lastInputAt || outcome.kind !== "ok") return;

    const { verdict, evidence } = outcome.result;
    if (verdict === "delivery_pending" && evidence.delivery_state === "error") {
      this.setNotice(taskId, "delivery_error", "Codex's PR delivery failed (CI failed or the PR was closed) — needs your attention.");
      return;
    }
    this.notices.delete(taskId);
    if (verdict === "done") {
      // Mirror /close so the board cannot show a completed task in another column.
      store.patch(taskId, { state: "done", boardColumn: "done" });
      await store.persist();
    }
  }

  private setNotice(taskId: string, kind: CodexObserverNotice["kind"], detail: string): void {
    this.notices.set(taskId, { taskId, kind, detail, at: this.now() });
  }
}
