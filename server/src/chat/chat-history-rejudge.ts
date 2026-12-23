/*
 * chat-history-rejudge.ts — a second look at a cut off turn (FR-01.86). A session file written a moment ago may be
 * another Claude's, so the history read does not call its last turn interrupted (chat-history-load.ts). After a
 * server restart that is the usual cut: nobody is writing, but there is no own exit on record. So once the busy
 * window of that write is over, the file is looked at again: unchanged, nobody was writing it. Once, per read; a
 * turn that started meanwhile is the session's to know (`markInterrupted`).
 */
import { SESSION_BUSY_MS, type SessionFingerprint } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";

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
    private readonly deps: Pick<ChatDeps, "now" | "findSession">,
    private readonly unchanged: () => void,
    private readonly timers: RejudgeTimers = nodeTimers,
  ) {}

  /** `seen`: the file as the read saw it. */
  watch(sessionUuid: string, seen: SessionFingerprint): void {
    if (this.cancelled) return;
    const wait = Math.max(0, seen.mtimeMs + SESSION_BUSY_MS + REJUDGE_MARGIN_MS - this.deps.now());
    this.handle = this.timers.set(() => void this.look(sessionUuid, seen), wait);
  }

  private async look(sessionUuid: string, seen: SessionFingerprint): Promise<void> {
    this.handle = null;
    const now = await this.deps.findSession(sessionUuid).catch(() => null);
    if (!this.cancelled && now && now.sizeBytes === seen.sizeBytes && now.mtimeMs === seen.mtimeMs) this.unchanged();
  }

  /** The chat entry is gone. */
  cancel(): void {
    this.cancelled = true;
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }
}
