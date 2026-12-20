/*
 * chat-history-retry.ts — one entry's earlier conversation over time (FR-01.86).
 *
 * The first read starts when the entry is made. A read that FAILED (error or limit) is tried again by itself while
 * the session has no live item: after 2 s and again 4 s later, each with a longer limit. A page that attaches to
 * an entry whose last read failed or found no file reads once more before its snapshot. A result replaces the
 * seed only while no live item exists, so nothing can show twice; once a child has been spawned for the entry
 * (the CLI writes the file now) nothing seeds any more. A loaded session is never read again (E-8); simultaneous
 * callers share the one read in flight (E-7). `stop` clears the timer: a discarded entry is never revived.
 */
import { HISTORY_TIMEOUT_MS, loadHistory, type HistoryDeps } from "./chat-history-load.js";
import type { ChatSession } from "./chat-session.js";

/** Waits before the first and the second retry. */
export const HISTORY_RETRY_DELAYS_MS: readonly number[] = [2000, 4000];
/** The limit of a retry: longer than the first read's. */
export const HISTORY_RETRY_LIMIT_MS = 10_000;

type State = "none" | "loaded" | "absent" | "failed";

export class HistorySeeder {
  private state: State = "none";
  private inflight: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private retries = 0;
  private stopped = false;

  /** `spawned`: a child exists or is being started for the entry. */
  constructor(private readonly deps: HistoryDeps, private readonly session: ChatSession, private readonly uuid: string | undefined, private readonly spawned: () => boolean) {}

  /** The read in flight right now, or nothing to wait for. A start waits for this and never for a scheduled retry (AC-6). */
  get pending(): Promise<void> { return this.inflight ?? Promise.resolve(); }

  start(): void { void this.read(this.deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS); }

  /** What a page waits for before its snapshot: the read in flight, or one fresh read when the last one failed or found no file. */
  async fresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    if ((this.state === "failed" || this.state === "absent") && this.mayRead()) return this.read(this.deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private mayRead(): boolean { return !this.stopped && !this.spawned() && !this.session.hasLiveItem; }

  private read(limitMs: number): Promise<void> {
    if (this.inflight) return this.inflight;
    if (this.uuid === undefined) { this.state = "absent"; return Promise.resolve(); }
    const p: Promise<void> = loadHistory(this.deps, this.uuid, limitMs).then((r) => {
      if (this.inflight === p) this.inflight = null;
      if (!this.mayRead()) return;
      const was = this.state;
      this.state = r.status;
      if (r.status === "failed") {
        if (was !== "failed") this.session.seed(r.items); // a repeated failure leaves the warning as it is: no new snapshot
        this.schedule();
      } else this.session.seed(r.items);
    });
    this.inflight = p;
    return p;
  }

  private schedule(): void {
    const delay = HISTORY_RETRY_DELAYS_MS[this.retries];
    if (delay === undefined || this.timer) return;
    this.retries++;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.mayRead()) void this.read(HISTORY_RETRY_LIMIT_MS);
    }, delay);
    this.timer.unref?.();
  }
}
