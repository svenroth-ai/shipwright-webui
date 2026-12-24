/*
 * chat-history-retry.ts — one entry's earlier conversation over time (FR-01.86).
 *
 * The first read starts when the entry is made. A read is `loaded`, `absent` (no session file; a failed stat
 * of the file looks the same) or `failed` (error or limit). The rules:
 *  - `loaded` is final: the timer is cleared and no read starts again (E-8), except the re-read of a grown cut off
 *    conversation in the last rule; a failed read never replaces a seed that came from a loaded one.
 *  - After a `failed` first read the engine retries twice by itself (2 s, then 4 s later, limit 10 s each); after
 *    an `absent` first read it retries once (after 2 s, normal limit). A retry runs only while the session has no
 *    live item, no child is spawned or starting, and the entry is not stopped. At most two timer reads per entry.
 *  - A page that attaches after a failed or absent read reads once more before its snapshot (normal limit). If a
 *    RETRY is in flight it waits for it at most the normal limit, then attaches with what is there; a retry that
 *    loads later replaces the seed and every attached page gets a fresh snapshot.
 *  - A start (AC-6) waits only for a read with the normal limit that is in flight, never for a retry or a timer. That
 *    read still seeds a loaded conversation while the start is under way (no child exists before it ends); anything else late is dropped
 *    once a child exists or is being started. Simultaneous callers share one read (E-7).
 *  - `stop` clears the timer: a discarded entry is never revived.
 *  - A cut off turn in a file that may still be written is looked at again later (chat-history-rejudge.ts). If the
 *    file has grown by then, it is read again and replaces the seed, unless the chat has a live item or a child.
 */
import { HISTORY_TIMEOUT_MS, loadHistory, type Held, type HistoryDeps, type OlderCursor, type OwnFingerprint } from "./chat-history-load.js";
import { commitHistoryPictures, FIRST_OPEN_COPY_BUDGET_MS } from "./chat-picture-resolve.js";
import { InterruptedRejudge, type RejudgeTimers } from "./chat-history-rejudge.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatItem } from "./chat-types.js";

/** Waits before the first and the second retry. */
export const HISTORY_RETRY_DELAYS_MS: readonly number[] = [2000, 4000];
/** The limit of a retry: longer than the first read's. */
export const HISTORY_RETRY_LIMIT_MS = 10_000;

type State = "none" | "loaded" | "absent" | "failed";

export class HistorySeeder {
  private state: State = "none";
  private inflight: Promise<void> | null = null;
  private retrying = false; // the read in flight is a timer's (long limit)
  private timer: NodeJS.Timeout | null = null;
  private retries = 0;
  private stopped = false;
  private readonly rejudge: InterruptedRejudge;

  /** `spawned`: a child exists or is being started for the entry. */
  constructor(
    private readonly deps: HistoryDeps,
    private readonly session: ChatSession,
    private readonly uuid: string | undefined,
    private readonly spawned: () => boolean,
    /** Optional last items of every seed ("Not sent" messages, why the chat was ended); seeded, never live (E-4). */
    private readonly tail: () => ChatItem | ChatItem[] | null = () => null,
    private readonly lastOwn?: OwnFingerprint,
    rejudgeTimers?: RejudgeTimers,
    /** The pid of this chat's own child, while it has one: it does not hold the session against its own chat. */
    private readonly ownPid: () => number | undefined = () => undefined,
    /** A child exists, one only being started not counted. */
    private readonly hasChild: () => boolean = spawned,
  ) {
    this.rejudge = new InterruptedRejudge(deps, { held: this.held, over: () => session.turnSeen, interrupted: () => session.markInterrupted(), reread: () => this.reread() }, rejudgeTimers);
  }

  private readonly held: Held = async () => (this.uuid !== undefined && (await this.deps.sessionHeld?.(this.session.taskId, this.uuid, this.ownPid()))) === true;

  private seed(items: ChatItem[], older: OlderCursor | null = null, interrupted = false): void {
    this.session.seed([...items, ...this.last()], older, interrupted);
  }

  private last(): ChatItem[] { return [this.tail() ?? []].flat(); }

  private get normalMs(): number { return this.deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS; }

  /** The read with the normal limit in flight right now, or nothing to wait for. A start waits for this, never for a retry (AC-6). */
  get pending(): Promise<void> { return this.inflight && !this.retrying ? this.inflight : Promise.resolve(); }

  start(): void {
    if (this.last().length > 0) this.seed([]); // the notice is there from the first snapshot, whatever the read finds
    void this.read(this.normalMs, false);
  }

  /** What a page waits for before its snapshot (see the header). */
  async fresh(): Promise<void> {
    if (this.inflight && !this.retrying) return this.inflight;
    if (this.inflight) { // a retry: at most the normal limit, then the page attaches with what is there
      let t: NodeJS.Timeout | undefined;
      await Promise.race([this.inflight, new Promise<void>((r) => { t = setTimeout(r, this.normalMs); })]);
      clearTimeout(t);
      return;
    }
    if ((this.state === "failed" || this.state === "absent") && this.mayRead()) return this.read(this.normalMs, false);
  }

  /** The one read after a loaded one: the file grew. Only a loaded result counts, the shown conversation is never traded for a warning. */
  private async reread(): Promise<boolean> {
    if (this.stopped || this.hasChild() || this.session.hasLiveItem) return true; // in use: left as it is
    let loaded = false;
    await this.read(this.normalMs, false, (ok) => { loaded = ok; });
    return loaded;
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
    this.rejudge.cancel();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private mayRead(busy = this.spawned, again = false): boolean { return !this.stopped && (again || this.state !== "loaded") && !busy() && !this.session.hasLiveItem; }

  /** `again`: set for `reread`, told whether the read came back loaded. */
  private read(limitMs: number, retry: boolean, again?: (loaded: boolean) => void): Promise<void> {
    if (this.inflight) return this.inflight;
    if (this.uuid === undefined) { this.state = "absent"; return Promise.resolve(); }
    const uuid = this.uuid;
    const p: Promise<void> = loadHistory(this.deps, uuid, limitMs, this.lastOwn, this.held).then(async (r) => {
      // Pictures go onto the items before anyone sees them; still "in flight", so a page or a start waits.
      if (r.status === "loaded" && !this.stopped) await commitHistoryPictures(this.deps, this.session.taskId, uuid, r.items, r.pictures, FIRST_OPEN_COPY_BUDGET_MS);
      return r;
    }).then((r) => {
      if (this.inflight === p) { this.inflight = null; this.retrying = false; }
      if (again) { again(r.status === "loaded"); if (r.status !== "loaded") return; }
      if (!this.mayRead(!retry && r.status === "loaded" ? this.hasChild : this.spawned, again !== undefined)) return; // a start waits for a normal read: it has no child yet
      const was = this.state;
      this.state = r.status;
      if (r.status === "loaded") {
        this.clearTimer();
        this.seed(r.items, r.older, r.interrupted);
        if (r.recheck) this.rejudge.watch(this.uuid!, r.recheck);
      }
      else if (r.status === "failed") {
        if (was !== "failed") this.seed(r.items); // a repeated failure leaves the warning as it is: no new snapshot
        this.schedule();
      } else {
        if (was !== "absent") this.seed(r.items); // [] (drops a warning); an absent again sends nothing
        if (was === "none") this.schedule(); // the first read found no file: one more try, in case a failed stat looked like that
      }
    }).catch(() => undefined);
    this.inflight = p;
    this.retrying = retry;
    return p;
  }

  private schedule(): void {
    const delay = HISTORY_RETRY_DELAYS_MS[this.retries];
    if (delay === undefined || this.timer) return;
    this.retries++;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.mayRead()) void this.read(this.state === "absent" ? this.normalMs : HISTORY_RETRY_LIMIT_MS, true);
    }, delay);
    this.timer.unref?.();
  }
}
