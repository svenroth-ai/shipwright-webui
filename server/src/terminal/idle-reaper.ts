/*
 * idle-reaper.ts — embedded-terminal orphan-GC (attachment-gated idle ceiling).
 * iterate-2026-06-02-terminal-idle-attachment-gate.
 *
 * WHY THIS EXISTS
 * ---------------
 * The pty for a task must be reaped when it is genuinely ORPHANED so its
 * process tree does not leak — but NOT while a user is still using it. The
 * historical bug (session 42feb775, 2026-06-02): a pty where Claude waited
 * at an interactive AskUserQuestion prompt produced no I/O for 30 min, so
 * `pty-manager`'s pure I/O-silence ceiling reaped it WHILE a WS client was
 * attached and watching. Claude's final, un-persisted turn lived only in
 * the killed process's memory, so `claude --resume` (rebuilds from the
 * JSONL only) lost it.
 *
 * THE GATE
 * --------
 * "Orphan" = idle AND no WS client attached. The grace timer is armed ONLY
 * when `attachCount === 0`. A watching client makes the pty immortal,
 * however long Claude waits. When the last client detaches the grace arms;
 * a re-attach before it elapses disarms it. We deliberately do NOT gate on
 * "Claude alive in the pty" — process-liveness is un-observable from the
 * webui (4 signals falsified; Resume-gate removed in PR #29). Attachment is
 * the only reliable signal.
 *
 * ASSISTANT SESSIONS (assistant-sessions WU 4A2, brief 4b)
 * ---------------------------------------------------------
 * A pty that runs Claude Code itself for one of Leadwright's assistants
 * (`touch(..., assistant = true)`) gets a longer grace,
 * ASSISTANT_GRACE_FACTOR x the timeout, and a hint first: when the ordinary
 * timeout elapses the task is listed by `hint(taskId)` (the inbox shows it,
 * with the time it will be closed), and only the rest of the grace later is
 * it reaped. Any activity or an attach clears the hint and starts over.
 * Reaping such a pty interrupts the session (assistant-start/session-run.ts);
 * the WebUI never starts it again by itself.
 *
 * COHESION (ADR-101/103): extracted from the at-ceiling `pty-manager.ts`
 * deep module as a dedicated neutral, timer-seam-injectable, fully
 * unit-testable unit — the same shape as `ws-heartbeat.ts` /
 * `terminal-reset.ts`. `pty-manager` keeps a one-field wire + thin calls.
 */

/**
 * Default detached-grace before an orphaned pty is reaped: 12 h.
 *
 * The 30-min default this replaces was too aggressive for remote/mobile
 * use (leave a session waiting at a prompt, return after a commute → killed
 * + work lost). For a single-user local tool the asymmetry favours a
 * generous value: a lingering pty costs a few processes on your own PC; a
 * premature reap costs lost work. Overridable via
 * `SHIPWRIGHT_TERMINAL_IDLE_TIMEOUT_MS` (resolved in `config.ts`).
 */
export const DEFAULT_IDLE_TIMEOUT_MS = 43_200_000;

/** An assistant's pty is reaped only after this many timeouts (default 48 h), with a hint after the first. */
export const ASSISTANT_GRACE_FACTOR = 4;

const MAX_TIMER_MS = 2_147_483_647;

export interface IdleReaperOpts {
  /** Grace, in ms, after the last client detaches before the pty is reaped. */
  timeoutMs: number;
  /** Invoked with the taskId when a task's grace elapses. */
  onReap: (taskId: string) => void;
  /** Clock for the hint's reap time (default Date.now). */
  now?: () => number;
  /** Scheduler seams for deterministic tests. Default to the globals. */
  setTimeoutFn?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (timer: ReturnType<typeof setTimeout>) => void;
}

/**
 * Per-task idle grace manager. `touch(taskId, attachCount)` is the single
 * entry point: callers invoke it on every lifecycle event that bears on
 * orphan status (attach, detach, pty output, pty input, spawn). The reaper
 * decides arm-vs-disarm from `attachCount` alone, so the gating policy
 * lives in exactly one place.
 */
export class IdleReaper {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly timeoutMs: number;
  private readonly onReap: (taskId: string) => void;
  private readonly setT: NonNullable<IdleReaperOpts["setTimeoutFn"]>;
  private readonly clearT: NonNullable<IdleReaperOpts["clearTimeoutFn"]>;
  private readonly now: () => number;
  /** Assistant ptys past the first timeout: taskId -> when they will be reaped (epoch ms). */
  private readonly hints = new Map<string, number>();

  constructor(opts: IdleReaperOpts) {
    this.timeoutMs = opts.timeoutMs;
    this.onReap = opts.onReap;
    this.setT = opts.setTimeoutFn ?? setTimeout;
    this.clearT = opts.clearTimeoutFn ?? clearTimeout;
    this.now = opts.now ?? Date.now;
  }

  /**
   * Re-evaluate a task's idle grace.
   *   - `attachCount > 0`  → a client is watching → disarm (never an orphan).
   *   - `attachCount === 0` → arm (or re-arm) the grace; on expiry `onReap`
   *     fires and the timer is forgotten.
   */
  touch(taskId: string, attachCount: number, assistant = false): void {
    this.cancel(taskId);
    // Arm ONLY for exactly 0 attached. A corrupted/negative count (caller
    // bug or race) disarms rather than reaps — the safe direction for a
    // data-loss-averse GC (external review, openai medium).
    if (attachCount !== 0) return;
    if (!assistant) {
      this.arm(taskId, this.timeoutMs, () => this.onReap(taskId));
      return;
    }
    const rest = this.timeoutMs * (ASSISTANT_GRACE_FACTOR - 1);
    this.arm(taskId, this.timeoutMs, () => {
      this.hints.set(taskId, this.now() + rest);
      this.arm(taskId, rest, () => {
        this.hints.delete(taskId);
        this.onReap(taskId);
      });
    });
  }

  private arm(taskId: string, ms: number, fire: () => void): void {
    // Node fires a timer above 2^31-1 ms after 1 ms: wait in steps instead (a huge configured timeout).
    if (ms > MAX_TIMER_MS) {
      this.arm(taskId, MAX_TIMER_MS, () => this.arm(taskId, ms - MAX_TIMER_MS, fire));
      return;
    }
    const timer = this.setT(() => {
      this.timers.delete(taskId);
      fire();
    }, ms);
    // Never keep the event loop alive solely for an idle-grace timer.
    (timer as { unref?: () => void }).unref?.();
    this.timers.set(taskId, timer);
  }

  /** An assistant pty past its first timeout: when it will be reaped (epoch ms), else null. */
  hint(taskId: string): number | null {
    return this.hints.get(taskId) ?? null;
  }

  /** Disarm a task's grace (used on cleanup / explicit kill). Idempotent. */
  cancel(taskId: string): void {
    this.hints.delete(taskId);
    const timer = this.timers.get(taskId);
    if (timer !== undefined) {
      this.clearT(timer);
      this.timers.delete(taskId);
    }
  }

  /** Whether a grace is currently armed for the task (tests / observability). */
  isArmed(taskId: string): boolean {
    return this.timers.has(taskId);
  }
}
