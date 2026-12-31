/*
 * chat-reaper.ts — the kill cap and the idle sweep of the chat manager (FR-01.86, E-7, E-11).
 * Split out of chat-manager.ts; structural types only, so the manager's Entry satisfies them.
 */
import { isResting, type RoomEntry } from "./chat-room.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatEndReason } from "./chat-types.js";

/** At most this many kills per child in all (E-7); then the client is told once. */
export const KILL_ATTEMPTS = 3;

export interface ReapTarget extends Omit<RoomEntry, "session" | "proc"> {
  session: Pick<ChatSession, "addNotice" | "driver"> & RoomEntry["session"];
  proc: { hasExited: boolean; kill(): void } | null;
  kills: number;
  killNoticed: boolean;
}

/** THE kill path (end, fault, sweep, repeated stop): the cap holds however often it is called. */
export function killEntry(e: ReapTarget): void {
  if (!e.proc) return;
  if (e.kills >= KILL_ATTEMPTS) {
    if (!e.killNoticed && !e.proc.hasExited) {
      e.killNoticed = true;
      e.session.addNotice(`The ${e.session.driver.client === "codex" ? "Codex" : "Claude"} process did not stop. It may need to be ended by hand.`, "error");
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
    private readonly end: (taskId: string, reason: ChatEndReason) => void,
    /** Why a resting chat must end now (its task was taken or is gone), or null; rejects when it cannot tell (nothing then ends). */
    private readonly taken: (taskId: string) => Promise<"task_taken" | "task_closed" | null> = async () => null,
  ) {}

  private readonly checking = new Set<string>();

  /**
   * E-11: a chat with no attached client and no activity for the idle limit is ended, even with a request pending
   * or a turn flagged running. With a client attached nothing is reaped. A child that survived an earlier kill is
   * killed again once per sweep (within the cap), also while a client stays attached.
   * A live, resting chat whose task the chat may no longer run ends too (`task_taken`, or `task_closed` for a task that is gone);
   * a working chat is left until it rests. The task is read fresh, so that part is asynchronous: the returned promise settles when it is done.
   */
  sweep(): Promise<void> {
    const now = this.now();
    const checks: Promise<void>[] = [];
    for (const e of Array.from(this.entries())) {
      const live = e.proc !== null && !e.proc.hasExited;
      if (live && (e.discardOnExit || e.session.isEnded)) { this.kill(e); continue; }
      if (live && e.session.listenerCount === 0 && now - e.lastActivity >= this.idleMs) this.end(e.taskId, "idle_timeout");
      else if (live && isResting(e) && !this.checking.has(e.taskId)) checks.push(this.checkTaken(e));
    }
    return Promise.all(checks).then(() => undefined);
  }

  private async checkTaken(e: ReapTarget): Promise<void> {
    this.checking.add(e.taskId);
    try {
      const reason = await this.taken(e.taskId);
      // The answer is only as good as the chat still is: same entry, still resting (a turn may have begun while the row was read).
      if (reason !== null && Array.from(this.entries()).includes(e) && isResting(e)) this.end(e.taskId, reason);
    } catch {
      /* no answer, no end (E-6) */
    } finally {
      this.checking.delete(e.taskId);
    }
  }

  ensure(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep(), Math.min(60_000, Math.max(1_000, Math.floor(this.idleMs / 4))));
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
