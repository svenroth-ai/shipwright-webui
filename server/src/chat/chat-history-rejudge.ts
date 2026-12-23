/*
 * chat-history-rejudge.ts — further looks at a cut off turn that the history read did not dare to call interrupted
 * (FR-01.86): the session file was written a moment ago, or a live process still held the session
 * (chat-history-load.ts). After a server restart that is the usual cut: there is no own exit on record, and the killed
 * server's child can be registered for a moment longer. So the file is read again, at most `MAX_LOOKS` times, one busy
 * window apart. It is said when the last turn is still cut off, the conversation has not grown since the previous look,
 * and no other live process holds the session (chat-session-holder.ts). Size and time of the file do not tell: a resume
 * without a message touches it and appends the CLI's own notes.
 *
 * The series ends early when the turn is no longer cut off, when a turn begins in this chat, or with the chat entry.
 * What remains: a session that stays held, or a conversation that keeps growing, through all the looks gets no line
 * until the chat is loaded again.
 */
import { SESSION_BUSY_MS } from "./chat-checks.js";
import { cutNow, type HistoryDeps, type Recheck } from "./chat-history-load.js";

/** Past the window's edge, so a coarse timer never looks too early. */
export const REJUDGE_MARGIN_MS = 500;
export const MAX_LOOKS = 4;

export interface RejudgeTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** Never keeps the process alive. */
const nodeTimers: RejudgeTimers = {
  set: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export interface RejudgeChat {
  held(): Promise<boolean>;
  /** A turn has begun here: the earlier conversation no longer ends the chat. */
  over(): boolean;
  interrupted(): void;
}

export class InterruptedRejudge {
  private handle: unknown = null;
  private cancelled = false;
  private looks = 0;
  private last = ""; // the end of the conversation at the previous look

  constructor(
    private readonly deps: HistoryDeps,
    private readonly chat: RejudgeChat,
    private readonly timers: RejudgeTimers = nodeTimers,
  ) {}

  watch(sessionUuid: string, seen: Recheck): void {
    if (this.cancelled) return;
    this.looks = 0;
    this.last = seen.last;
    const wait = seen.mtimeMs + SESSION_BUSY_MS + REJUDGE_MARGIN_MS - this.deps.now();
    this.arm(sessionUuid, wait > 0 ? wait : SESSION_BUSY_MS + REJUDGE_MARGIN_MS); // a quiet file that is held: a whole window
  }

  private arm(sessionUuid: string, ms: number): void {
    this.clear();
    this.handle = this.timers.set(() => void this.look(sessionUuid), ms);
  }

  private async look(sessionUuid: string): Promise<void> {
    this.handle = null;
    if (this.chat.over()) return;
    this.looks++;
    // Who holds it first, the file second: a Claude that writes its last reply and exits in between is then read.
    const held = await this.chat.held().catch(() => true);
    const seen = await cutNow(this.deps, sessionUuid).catch(() => null); // null: could not be read, which only costs a look
    if (this.cancelled || this.chat.over() || (seen && !seen.cut)) return;
    if (seen && !held && seen.last === this.last) return this.chat.interrupted();
    if (seen) this.last = seen.last;
    if (this.looks < MAX_LOOKS) this.arm(sessionUuid, SESSION_BUSY_MS + REJUDGE_MARGIN_MS);
  }

  private clear(): void {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }

  /** The chat entry is gone. */
  cancel(): void {
    this.cancelled = true;
    this.clear();
  }
}
