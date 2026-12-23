/*
 * chat-history-rejudge.ts — a second look at a cut off turn (FR-01.86). A session file written a moment ago may be
 * another Claude's, so the history read does not call its last turn interrupted (chat-history-load.ts). After a
 * server restart that is the usual cut: there is no own exit on record. So once the busy window of that write is over,
 * the file is read again: the same conversation, still cut off, and no other live process holds the session
 * (chat-session-holder.ts), then it is said. Size and time of the file do not tell: a resume without a message touches
 * it and appends the CLI's own notes. A turn that started meanwhile is the session's to know (`markInterrupted`).
 *
 * Limits: the look happens once. If the conversation grew in the window (a dying child's last line, say), or another
 * process held the session at the read or at the look, no line appears until the chat is loaded again.
 */
import { SESSION_BUSY_MS } from "./chat-checks.js";
import { cutAsRead, type HistoryDeps, type Recheck } from "./chat-history-load.js";

/** Past the window's edge, so a coarse timer never looks too early. */
export const REJUDGE_MARGIN_MS = 500;

export interface RejudgeTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** Never keeps the process alive. */
const nodeTimers: RejudgeTimers = {
  set: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export class InterruptedRejudge {
  private handle: unknown = null;
  private cancelled = false;

  constructor(
    private readonly deps: HistoryDeps,
    private readonly held: () => Promise<boolean>,
    private readonly unchanged: () => void,
    private readonly timers: RejudgeTimers = nodeTimers,
  ) {}

  watch(sessionUuid: string, seen: Recheck): void {
    if (this.cancelled) return;
    const wait = Math.max(0, seen.mtimeMs + SESSION_BUSY_MS + REJUDGE_MARGIN_MS - this.deps.now());
    this.handle = this.timers.set(() => void this.look(sessionUuid, seen), wait);
  }

  private async look(sessionUuid: string, seen: Recheck): Promise<void> {
    this.handle = null;
    if (!(await cutAsRead(this.deps, sessionUuid, seen.conversation).catch(() => false))) return;
    const held = await this.held().catch(() => true);
    if (!held && !this.cancelled) this.unchanged();
  }

  /** The chat entry is gone. */
  cancel(): void {
    this.cancelled = true;
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }
}
