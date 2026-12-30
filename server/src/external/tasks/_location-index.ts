/*
 * external/tasks/_location-index.ts — where each session's JSONL lives, kept
 * between requests so the board and inbox polls do not walk
 * `~/.claude/projects` (thousands of directories) while a page waits.
 *
 * Shared by `GET /api/external/tasks` and the inbox. Freshness:
 *   - HOT sessions (the caller's open tasks, plus any file written in the last
 *     ten minutes) are `stat`ed on every call, so their mtime is always live.
 *   - everything else is refreshed by a walk that runs in the BACKGROUND, at
 *     most every `WALK_EVERY_MS` (sooner for the first minute in which an open
 *     task has no file, which is when a just-launched session writes one).
 *     A new or long-quiet file therefore shows up one or two polls later.
 *   - a walk is only AWAITED when there is nothing to answer from: the first
 *     call, or a call asking for many sessions never walked for.
 * A vanished file is dropped by the `stat` or the next walk. Keys are session
 * UUIDs, so an answer can never belong to another task.
 */

import { stat } from "node:fs/promises";

import type { JsonlLocation, SessionWatcher } from "../../core/session-watcher.js";

export const WALK_EVERY_MS = 10_000;
export const MISSING_WALK_EVERY_MS = 2_000;
export const EXPECTING_FILE_MS = 60_000;
export const HOT_MTIME_MS = 10 * 60_000;
/** More never-walked sessions than this: wait for the walk (a new task or two does not). */
export const NEW_SESSION_TOLERANCE = 10;

export class SessionLocationIndex {
  private readonly locations = new Map<string, JsonlLocation>();
  private readonly wanted = new Set<string>();
  private readonly covered = new Set<string>();
  /** Open sessions without a file, by when that was first seen. */
  private readonly missingSince = new Map<string, number>();
  private walkedAt: number | null = null;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly watcher: Pick<SessionWatcher, "findManyByUuid">,
    private readonly now: () => number = Date.now,
  ) {}

  /** Keys of the answer are LOWERCASE uuids; a session without a file is absent. */
  async locate(uuids: Iterable<string>, hot: Iterable<string> = []): Promise<Map<string, JsonlLocation>> {
    const asked = Array.from(uuids, (u) => u.toLowerCase());
    for (const u of asked) this.wanted.add(u);
    const uncovered = () => asked.filter((u) => !this.covered.has(u)).length;
    const mustWait = () => uncovered() > (this.walkedAt === null ? 0 : NEW_SESSION_TOLERANCE);
    // A walk already running may predate these sessions: then one more.
    if (mustWait()) await this.walk();
    if (mustWait()) await this.walk();

    const hotSet = new Set(Array.from(hot, (u) => u.toLowerCase()));
    const recent = this.now() - HOT_MTIME_MS;
    await Promise.all(
      asked.map(async (u) => {
        const loc = this.locations.get(u);
        if (!loc || !(hotSet.has(u) || loc.mtimeMs > recent)) return;
        try {
          const s = await stat(loc.path);
          this.locations.set(u, { ...loc, mtimeMs: s.mtimeMs, sizeBytes: s.size });
        } catch (err) {
          // Only a vanished file is forgotten; a locked one keeps its last answer.
          if ((err as NodeJS.ErrnoException).code === "ENOENT") this.locations.delete(u);
        }
      }),
    );

    let expecting = false;
    for (const u of hotSet) {
      if (this.locations.has(u)) this.missingSince.delete(u);
      else {
        const since = this.missingSince.get(u) ?? this.now();
        this.missingSince.set(u, since);
        if (this.now() - since < EXPECTING_FILE_MS) expecting = true;
      }
    }
    const due = expecting ? MISSING_WALK_EVERY_MS : WALK_EVERY_MS;
    if (this.walkedAt !== null && this.now() - this.walkedAt >= due) void this.walk();

    const out = new Map<string, JsonlLocation>();
    for (const u of asked) {
      const loc = this.locations.get(u);
      if (loc) out.set(u, loc);
    }
    return out;
  }

  /** One walk at a time; never rejects (the next call simply tries again). */
  private walk(): Promise<void> {
    this.inflight ??= (async () => {
      const set = new Set(this.wanted);
      try {
        const found = await this.watcher.findManyByUuid(set);
        for (const u of set) {
          const loc = found.get(u);
          if (loc) this.locations.set(u, loc);
          else this.locations.delete(u);
          this.covered.add(u);
        }
      } catch (err) {
        console.warn(JSON.stringify({ level: "warn", message: "session walk failed", error: String(err).slice(0, 200) }));
      } finally {
        this.walkedAt = this.now();
        this.inflight = null;
      }
    })();
    return this.inflight;
  }
}

const indexes = new WeakMap<object, SessionLocationIndex>();

/** The one index of a watcher, so both polls share its walks. */
export function locationIndexFor(watcher: Pick<SessionWatcher, "findManyByUuid">): SessionLocationIndex {
  let index = indexes.get(watcher);
  if (!index) {
    index = new SessionLocationIndex(watcher);
    indexes.set(watcher, index);
  }
  return index;
}
