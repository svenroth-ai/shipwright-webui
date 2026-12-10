/*
 * Codex Light §5.1: observe detached, stalled terminals without spawning or
 * stopping them. The completion oracle determines completion and delivery;
 * a terminal report can confirm completion only when no oracle exists.
 *
 * Thread discovery remains independent of reminder policy. Reminders are
 * limited per stall episode and per task. The task store carries the budget
 * across restarts; episodes and the Inbox snapshot are in memory.
 */

import type { ExternalTask } from "./sdk-sessions-store.js";
import type { OracleEvidence, OracleVerdict } from "./codex-oracle-runner.js";
import { parseShipwrightStatusReport } from "./codex-status-report.js";
import { extractCodexApprovalPrompt } from "./codex-terminal-signal-detect.js";
import { extractTerminalPrompt } from "./terminal-prompt-detect.js";
import {
  DEFAULT_STALL_TIMEOUT_MS,
  DEFAULT_LAUNCH_CONFIRM_TIMEOUT_MS,
  type CodexWatcherNoticeKind,
  type CodexWatcherNotice,
  type CodexTaskWatcherDeps,
  MAX_TASK_NUDGES,
  nudgeBytes,
  isNudgeEcho,
  type EpisodeState,
} from "./codex-task-watcher-types.js";

// Types/constants live in `codex-task-watcher-types.ts` (300-line guideline);
// re-exported here so every existing import site is unaffected.
export {
  DEFAULT_STALL_TIMEOUT_MS,
  DEFAULT_LAUNCH_CONFIRM_TIMEOUT_MS,
  type CodexWatcherNoticeKind,
  type CodexWatcherNotice,
  type CodexTaskWatcherStore,
  type CodexTaskWatcherPtyManager,
  type CodexTaskWatcherDeps,
} from "./codex-task-watcher-types.js";

export class CodexTaskWatcher {
  private readonly episodes = new Map<string, EpisodeState>();
  private readonly notices = new Map<string, CodexWatcherNotice>();
  private readonly nowFn: () => number;
  private readonly stallTimeoutMs: number | (() => number | Promise<number>);
  private readonly launchConfirmTimeoutMs: number | (() => number | Promise<number>);
  /** The timer does not wait; overlapping ticks would race thread claims and reminders. */
  private ticking = false;

  constructor(private readonly deps: CodexTaskWatcherDeps) {
    this.nowFn = deps.now ?? Date.now;
    this.stallTimeoutMs = deps.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
    this.launchConfirmTimeoutMs = deps.launchConfirmTimeoutMs ?? DEFAULT_LAUNCH_CONFIRM_TIMEOUT_MS;
  }

  private async resolveStallTimeoutMs(): Promise<number> {
    return typeof this.stallTimeoutMs === "function" ? await this.stallTimeoutMs() : this.stallTimeoutMs;
  }

  private async resolveLaunchConfirmTimeoutMs(): Promise<number> {
    return typeof this.launchConfirmTimeoutMs === "function"
      ? await this.launchConfirmTimeoutMs()
      : this.launchConfirmTimeoutMs;
  }

  /** Ephemeral, in-memory Inbox feed — see the module header. */
  snapshot(): CodexWatcherNotice[] {
    return [...this.notices.values()];
  }

  async tick(): Promise<void> {
    if (this.ticking) return; // reentrancy guard — see the field doc above
    this.ticking = true;
    try {
      const allTasks = this.deps.store.list();
      const unfinished = new Set(allTasks.filter((task) => task.state !== "done").map((task) => task.taskId));
      for (const map of [this.episodes, this.notices]) {
        for (const id of map.keys()) if (!unfinished.has(id)) map.delete(id);
      }
      // A rollout file already claimed by a task must not be assigned again.
      const claimedThreadIds = new Set(
        allTasks.map((t) => t.threadId).filter((id): id is string => Boolean(id)),
      );
      const tasks = allTasks.filter(
        (t) =>
          t.runtime === "codex" &&
          (t.state === "active" || t.state === "awaiting_external_start"),
      );
      // Resolved ONCE per tick, not per task — the production getter
      // re-reads settings.json on every call, so per-task was an N+1 read
      // (code-review finding). A live edit still lands next tick either way.
      const stallTimeoutMs = await this.resolveStallTimeoutMs();
      const launchConfirmTimeoutMs = await this.resolveLaunchConfirmTimeoutMs();
      for (const task of tasks) {
        await this.checkTask(task, claimedThreadIds, stallTimeoutMs, launchConfirmTimeoutMs);
      }
    } finally {
      this.ticking = false;
    }
  }

  private async checkTask(
    task: ExternalTask,
    claimedThreadIds: Set<string>,
    stallTimeoutMs: number,
    launchConfirmTimeoutMs: number,
  ): Promise<void> {
    const lastDataAt = this.deps.ptyManager.getLastDataAt(task.taskId);
    if (lastDataAt === null) {
      // pty gone (PR #466 preflight finding) — any notice describes a
      // state that no longer exists; don't leave it in the Inbox forever.
      this.episodes.delete(task.taskId);
      this.notices.delete(task.taskId);
      return;
    }

    if (!task.threadId && this.deps.discoverThreadId && task.launchedAt) {
      const threadId = await this.deps.discoverThreadId({
        cwd: task.cwd,
        sinceIso: task.launchedAt,
        excludeThreadIds: claimedThreadIds,
      });
      if (threadId) {
        claimedThreadIds.add(threadId);
        this.deps.store.patch(task.taskId, { threadId });
        await this.deps.store.persist();
        task = { ...task, threadId };
      }
    }

    const now = this.nowFn();
    const lastInputAt = this.deps.ptyManager.lastInputAt?.(task.taskId) ?? null;
    let sent = task.codexNudgeBudget?.sent ?? 0;
    if (task.codexNudgeBudget && lastInputAt !== null && lastInputAt > task.codexNudgeBudget.lastSentAt) {
      sent = 0;
      this.episodes.delete(task.taskId);
      this.notices.delete(task.taskId);
      if (!await this.replaceBudget(task, task.codexNudgeBudget, undefined)) return;
    }
    const silenceMs = now - Math.max(lastDataAt, lastInputAt ?? lastDataAt);
    const project = this.deps.getProjectById(task.projectId);
    const campaignOwnsSession = () =>
      project && this.deps.isAutonomousCampaign?.(project.path, task.sessionUuid);
    if ((this.notices.has(task.taskId) || silenceMs >= Math.min(stallTimeoutMs, launchConfirmTimeoutMs)) && campaignOwnsSession()) {
      this.notices.delete(task.taskId);
      return;
    }

    // Launch confirmation uses the shorter window and the PTY's generic output clock.
    if (task.state === "awaiting_external_start") {
      if (silenceMs >= launchConfirmTimeoutMs) {
        this.setNotice(task.taskId, "launch_confirmation_failed",
          "Codex never produced output after launch — the terminal may not have started correctly.");
      }
      return;
    }
    // Doubt-review finding: reaching here means state left
    // awaiting_external_start, so a stale launch_confirmation_failed
    // banner must not keep sitting in the Inbox for a healthy run.
    if (this.notices.get(task.taskId)?.kind === "launch_confirmation_failed") {
      this.notices.delete(task.taskId);
    }

    const prev = this.episodes.get(task.taskId);
    const newInput = lastInputAt !== null && prev?.lastSeenInputAt !== lastInputAt;
    if (prev && !newInput && isNudgeEcho(prev, lastDataAt)) {
      // #583: our own nudge's echo, not agent progress — don't re-arm.
      prev.lastSeenDataAt = lastDataAt;
    } else if (newInput || !prev || prev.lastSeenDataAt !== lastDataAt) {
      const lastSentAt = task.codexNudgeBudget?.lastSentAt;
      const alreadyNudged = !newInput && !prev && lastSentAt !== undefined && lastDataAt <= lastSentAt;
      this.episodes.set(task.taskId, { lastSeenDataAt: lastDataAt, lastSeenInputAt: lastInputAt,
        nudged: alreadyNudged, ...(alreadyNudged ? { nudgedAt: lastSentAt } : {}) });
      const notice = this.notices.get(task.taskId)?.kind;
      if (notice === "nudge_sent" || notice === "nudge_limit_reached" || notice === "no_oracle_unresolved") {
        this.notices.delete(task.taskId);
      }
    }
    if (silenceMs < stallTimeoutMs || !project) return;
    const outcome = await this.deps.runOracle({
      projectRoot: project.path,
      phase: task.phase ?? "",
      session: task.sessionUuid,
      since: task.launchedAt,
    });
    const stillQuiet = () => {
      if (campaignOwnsSession()) {
        this.notices.delete(task.taskId);
        return false;
      }
      return this.deps.ptyManager.getLastDataAt(task.taskId) === lastDataAt &&
        (this.deps.ptyManager.lastInputAt?.(task.taskId) ?? null) === lastInputAt;
    };
    if (!stillQuiet()) return;
    if (outcome.kind !== "ok") {
      if (sent >= MAX_TASK_NUDGES) this.setLimitNotice(task.taskId);
      return;
    }
    await this.classify(task, outcome.result.verdict, outcome.result.evidence, sent, stillQuiet);
  }

  private async classify(
    task: ExternalTask,
    verdict: OracleVerdict,
    evidence: OracleEvidence,
    sent: number,
    stillQuiet: () => boolean,
  ): Promise<void> {
    const episode = this.episodes.get(task.taskId);

    // External-code-review (GLM MEDIUM): a delivery_error notice, once
    // set, was never cleared unless the task reached "done" — mirrors the
    // launch_confirmation_failed clearing fix in checkTask() above.
    const isDeliveryError = verdict === "delivery_pending" && evidence.delivery_state === "error";
    if (!isDeliveryError && this.notices.get(task.taskId)?.kind === "delivery_error") {
      this.notices.delete(task.taskId);
    }

    if (verdict === "done") {
      await this.markDone(task);
      return;
    }
    if (verdict === "delivery_pending") {
      if (evidence.delivery_state === "error") {
        this.setNotice(task.taskId, "delivery_error",
          "Codex's PR delivery failed (CI failed or the PR was closed) — needs your attention.");
      }
      // Absent/indeterminate: keep polling delivery and never nudge.
      if (this.notices.get(task.taskId)?.kind === "nudge_limit_reached") this.notices.delete(task.taskId);
      return;
    }
    const screen = this.deps.peekTerminalText?.(task.taskId) ?? "";
    const parsed = parseShipwrightStatusReport(screen);
    const report = parsed && (!parsed.phase || !task.phase || parsed.phase === task.phase) ? parsed : null;
    if (verdict === "no_oracle" && report?.done) {
      await this.markDone(task);
      return;
    }
    if (sent >= MAX_TASK_NUDGES) {
      this.setLimitNotice(task.taskId);
      return;
    }
    if (verdict === "no_oracle" && (report || episode?.nudged)) {
      this.setNotice(task.taskId, "no_oracle_unresolved",
        "The task has not reported completion. Check its terminal for the current status.");
      return;
    }
    // A still-working reply suppresses reminders, but cannot overrule completion.
    if (!episode || episode.nudged || report?.done === false) return;
    const canSend = () => this.deps.ptyManager.attachCount(task.taskId) === 0 &&
      (this.deps.canSubmitNudge?.(task, this.deps.peekTerminalText?.(task.taskId) ?? "") ?? true);
    if (!canSend() || extractCodexApprovalPrompt(screen) || extractTerminalPrompt(screen)) return;
    const previous = sent > 0 ? task.codexNudgeBudget : undefined;
    const reserved = { sent: sent + 1, lastSentAt: this.nowFn() };
    if (!await this.replaceBudget(task, previous, reserved)) return;
    const live = this.deps.store.get ? this.deps.store.get(task.taskId) : task;
    const owns = !this.deps.store.get || (live?.state === "active" &&
      live.codexNudgeBudget?.sent === reserved.sent && live.codexNudgeBudget?.lastSentAt === reserved.lastSentAt);
    if (!owns || !stillQuiet() || !canSend() || !await this.submitNudge(task)) {
      await this.replaceBudget(task, reserved, previous);
      return;
    }
    episode.nudged = true;
    episode.nudgedAt = this.nowFn();
    this.setNotice(task.taskId, "nudge_sent", "Sent a reminder asking for the task's current status.");
  }

  private async submitNudge(task: ExternalTask): Promise<boolean> {
    const bytes = nudgeBytes(task.title);
    if (this.deps.submitNudge) return this.deps.submitNudge(task.taskId, bytes);
    this.deps.ptyManager.write(task.taskId, bytes, "server");
    return true;
  }

  private async replaceBudget(task: ExternalTask, expected: ExternalTask["codexNudgeBudget"], replacement: ExternalTask["codexNudgeBudget"]): Promise<boolean> {
    if (this.deps.replaceBudget) return this.deps.replaceBudget(task.taskId, expected, replacement);
    this.deps.store.patch(task.taskId, { codexNudgeBudget: replacement });
    await this.deps.store.persist();
    return true;
  }

  private setLimitNotice(taskId: string): void {
    this.setNotice(taskId, "nudge_limit_reached",
      "The task is still quiet after two automatic reminders. Check its terminal when you can.");
  }

  private setNotice(taskId: string, kind: CodexWatcherNoticeKind, detail: string): void {
    this.notices.set(taskId, { taskId, kind, detail, at: this.nowFn() });
  }

  // Mirror /close so a completed task cannot remain stranded on another board column.
  private async markDone(task: ExternalTask): Promise<void> {
    this.episodes.delete(task.taskId);
    this.notices.delete(task.taskId);
    this.deps.store.patch(task.taskId, { state: "done", boardColumn: "done",
      ...(task.codexNudgeBudget ? { codexNudgeBudget: undefined } : {}) });
    await this.deps.store.persist();
  }
}
