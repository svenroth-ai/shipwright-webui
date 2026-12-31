/*
 * chat-history-rejudge.ts — further looks at a cut off turn that the history read did not dare to call interrupted
 * (FR-01.86): the session file was written a moment ago, or a live process still held the session
 * (chat-history-load.ts). After a server restart that is the usual cut: there is no own exit on record, and the killed
 * server's child can be registered for a moment longer. So the file is read again, at most `MAX_LOOKS` times, one busy
 * window apart. It is said when the last turn is still cut off, the conversation is the one the chat shows, and no
 * other live process holds the session (chat-session-holder.ts). Size and time of the file do not tell: a resume
 * without a message touches it and appends the CLI's own notes.
 *
 * A conversation that grew is never judged by the flag alone: the history is read again (chat-history-retry.ts), so
 * what is shown and what is said about it change together. That read may ask for further looks; `MAX_LOOKS` bounds
 * the whole series.
 *
 * The series ends early when the turn is no longer cut off, when a turn begins in this chat, when the chat has a live
 * item or a child and the file says more than it shows, or with the chat entry. What remains: a session that stays
 * held, or a conversation that keeps growing, through all the looks gets no line until the chat is loaded again.
 */
import { SESSION_BUSY_MS } from "./chat-live-elsewhere.js";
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
  /** The file says more than the chat shows: read it again. False when that read failed, so a later look may try. */
  reread(): Promise<boolean>;
}

export class InterruptedRejudge {
  private handle: unknown = null;
  private cancelled = false;
  private looks = 0;
  private last = ""; // the end of the conversation as the chat shows it

  constructor(
    private readonly deps: HistoryDeps,
    private readonly chat: RejudgeChat,
    private readonly timers: RejudgeTimers = nodeTimers,
  ) {}

  /** After a read that did not dare to say it; a read made by a look goes on with the same series. */
  watch(sessionUuid: string, seen: Recheck): void {
    if (this.cancelled || this.looks >= MAX_LOOKS) return;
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
    if (this.cancelled || this.chat.over()) return;
    if (seen && seen.last !== this.last) {
      if (await this.chat.reread()) return; // that read judges, and calls `watch` if it needs another look
    } else if (seen) {
      if (!seen.cut) return;
      if (!held) return this.chat.interrupted();
    }
    if (!this.cancelled && this.looks < MAX_LOOKS) this.arm(sessionUuid, SESSION_BUSY_MS + REJUDGE_MARGIN_MS);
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
