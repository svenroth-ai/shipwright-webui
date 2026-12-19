/*
 * chat-reaper.ts — the kill cap and the idle sweep of the chat manager (FR-01.86, E-7, E-11).
 * Split out of chat-manager.ts; structural types only, so the manager's Entry satisfies them.
 */
import type { ChatSession } from "./chat-session.js";

/** At most this many kills per child in all (E-7); then the client is told once. */
export const KILL_ATTEMPTS = 3;

export interface ReapTarget {
  taskId: string;
  session: Pick<ChatSession, "addNotice" | "isEnded" | "listenerCount">;
  proc: { hasExited: boolean; kill(): void } | null;
  discardOnExit: boolean;
  lastActivity: number;
  kills: number;
  killNoticed: boolean;
}

/** THE kill path (end, fault, sweep, repeated stop): the cap holds however often it is called. */
export function killEntry(e: ReapTarget): void {
  if (!e.proc) return;
  if (e.kills >= KILL_ATTEMPTS) {
    if (!e.killNoticed && !e.proc.hasExited) {
      e.killNoticed = true;
      e.session.addNotice("The Claude process did not stop. It may need to be ended by hand.", "error");
    }
    return;
  }
  e.kills++;
  e.proc.kill();
}

export class IdleReaper {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly entries: () => Iterable<ReapTarget>,
    private readonly now: () => number,
    private readonly idleMs: number,
    private readonly kill: (e: ReapTarget) => void,
    private readonly end: (taskId: string) => void,
  ) {}

  /**
   * E-11: a chat with no attached client and no activity for the idle limit is ended, even with a request pending
   * or a turn flagged running. With a client attached nothing is reaped. A child that survived an earlier kill is
   * killed again once per sweep (within the cap), also while a client stays attached.
   */
  sweep(): void {
    const now = this.now();
    for (const e of Array.from(this.entries())) {
      const live = e.proc !== null && !e.proc.hasExited;
      if (live && (e.discardOnExit || e.session.isEnded)) { this.kill(e); continue; }
      if (live && e.session.listenerCount === 0 && now - e.lastActivity >= this.idleMs) this.end(e.taskId);
    }
  }

  ensure(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.sweep(), Math.min(60_000, Math.max(1_000, Math.floor(this.idleMs / 4))));
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
