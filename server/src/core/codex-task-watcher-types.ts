/*
 * core/codex-task-watcher-types.ts — types, deps interfaces, and tunable
 * defaults for `CodexTaskWatcher` (`codex-task-watcher.ts`). Split out to
 * keep the class file under the 300-line guideline; re-exported verbatim
 * from `codex-task-watcher.ts` so every existing import site is unaffected.
 */

import type { ExternalTask } from "./sdk-sessions-store.js";
import type { OracleOutcome, RunCodexOracleInput } from "./codex-oracle-runner.js";

/** Settings default per §5 (min 5 — Settings enforces the floor, not this module). */
export const DEFAULT_STALL_TIMEOUT_MS = 15 * 60 * 1000;
/** §5.2 launch-confirmation window — distinct from, and shorter than, the
 *  mid-task stall trigger above. */
export const DEFAULT_LAUNCH_CONFIRM_TIMEOUT_MS = 90 * 1000;

export type CodexWatcherNoticeKind =
  | "nudge_sent"
  | "nudge_limit_reached"
  | "delivery_error"
  | "no_oracle_unresolved"
  | "launch_confirmation_failed";

export interface CodexWatcherNotice {
  taskId: string;
  kind: CodexWatcherNoticeKind;
  detail: string;
  at: number;
}

export interface CodexTaskWatcherStore {
  list(): ExternalTask[];
  get?(taskId: string): ExternalTask | undefined;
  patch(taskId: string, patch: Partial<ExternalTask>): ExternalTask | undefined;
  persist(): Promise<void>;
}

export interface CodexTaskWatcherPtyManager {
  getLastDataAt(taskId: string): number | null;
  lastInputAt?(taskId: string): number | null;
  attachCount(taskId: string): number;
  /** `"server"`: the nudge is not operator input (WU 11, `PtyManager.lastInputAt`). */
  write(taskId: string, data: string, from?: "operator" | "server"): void;
}

export interface CodexTaskWatcherDeps {
  store: CodexTaskWatcherStore;
  ptyManager: CodexTaskWatcherPtyManager;
  getProjectById: (id: string) => { path: string } | undefined;
  runOracle: (input: RunCodexOracleInput) => Promise<OracleOutcome>;
  isAutonomousCampaign?: (projectRoot: string, sessionUuid: string) => boolean;
  canSubmitNudge?: (task: ExternalTask, screen: string) => boolean;
  submitNudge?: (taskId: string, bytes: string) => Promise<boolean>;
  replaceBudget?: (taskId: string, expected: ExternalTask["codexNudgeBudget"], replacement: ExternalTask["codexNudgeBudget"]) => Promise<boolean>;
  /**
   * §4 — best-effort, filename-first discovery of a fresh launch's thread
   * id (`core/codex-thread-discovery.ts`). Optional: omitting it just means
   * no task ever gets a `threadId`, i.e. `resume` never fires (§4's earlier,
   * pre-discovery behavior) — tests that don't care about §4 can skip it.
   */
  discoverThreadId?: (args: {
    cwd: string;
    sinceIso: string;
    excludeThreadIds?: ReadonlySet<string>;
  }) => Promise<string | null>;
  now?: () => number;
  /**
   * Settings-backed (`GlobalSettings.codexStallTimeoutMinutes`) — a plain
   * number OR a (possibly async) getter, so a caller that re-reads
   * settings.json can hand in `async () => (await readSettings())...` and
   * have a live-edited Settings value take effect on the very next tick,
   * without reconstructing the watcher (which would drop in-flight
   * episode/notice state).
   */
  stallTimeoutMs?: number | (() => number | Promise<number>);
  launchConfirmTimeoutMs?: number | (() => number | Promise<number>);
  /**
   * §5.4 — best-effort visible-viewport text for the self-report parser
   * (`codex-status-report.ts`). Optional and best-effort by design, same
   * as `PtyManager.peekTerminalText` itself: `null`/omitted just means no
   * self-report signal is available (headless mirror disabled, no live
   * entry) — the oracle-only classification path is unaffected either way.
   */
  peekTerminalText?: (taskId: string) => string | null;
}

export interface EpisodeState {
  /** The `lastDataAt` value this episode "belongs to" — a newer value
   *  means fresh output arrived, which starts a brand-new episode. */
  lastSeenDataAt: number;
  lastSeenInputAt?: number | null;
  nudged: boolean;
  /** Watcher clock at the nudge `write` — output landing within
   *  `NUDGE_ECHO_GRACE_MS` of it is the nudge's own echo/redraw, not agent
   *  progress, and must not re-arm the episode (issue #583). */
  nudgedAt?: number;
}

/** Output within this window after a nudge write is treated as the nudge's
 *  own terminal echo/redraw. */
export const NUDGE_ECHO_GRACE_MS = 30 * 1000;

export const MAX_TASK_NUDGES = 2;

export function readNudgeBudget(value: unknown): Pick<ExternalTask, "codexNudgeBudget"> {
  if (!value || typeof value !== "object") return {};
  const { sent, lastSentAt } = value as Record<string, unknown>;
  if (typeof sent !== "number" || !Number.isSafeInteger(sent) || sent < 1 ||
      typeof lastSentAt !== "number" || !Number.isSafeInteger(lastSentAt) || lastSentAt < 0) return {};
  return { codexNudgeBudget: { sent, lastSentAt } };
}

export function nudgeBytes(title: string): string {
  // Keep terminal controls and shell metacharacters out of the dynamic text.
  const work = title.replace(/[^\p{L}\p{M}\p{N}.,_ -]+/gu, " ").trim() || "this task";
  return `\x1b[200~[Shipwright] Checking in on: ${work}. Reply with a SHIPWRIGHT-STATUS block whether you are done or still working. If you are still working, continue after the reply.\x1b[201~\r`;
}

/** True when `lastDataAt` is only the echo/redraw of the nudge just written
 *  (issue #583): the episode is spent and the output landed inside the grace. */
export function isNudgeEcho(prev: EpisodeState, lastDataAt: number): boolean {
  return (
    prev.nudged &&
    prev.nudgedAt !== undefined &&
    prev.lastSeenDataAt !== lastDataAt &&
    lastDataAt >= prev.nudgedAt &&
    lastDataAt - prev.nudgedAt <= NUDGE_ECHO_GRACE_MS
  );
}
