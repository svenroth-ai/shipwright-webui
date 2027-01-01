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
 * A task with a live terminal and no file is looked for where Claude would put
 * it, on every call, and keeps the walk at the short interval.
 * What the walk found is kept in the server's data folder, so the first page after a
 * restart is answered from it and the walk runs behind it.
 * A vanished file is dropped by the `stat` or the next walk; a file that could
 * not be read keeps its last answer. Keys are session
 * UUIDs, so an answer can never belong to another task.
 */

import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import { createKeptStateFile } from "../../core/kept-state-file.js";
import { PROJECTS_DIR, type JsonlLocation, type SessionWatcher } from "../../core/session-watcher.js";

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
  private state: ReturnType<typeof createKeptStateFile> | null = null;
  private restored = false;

  constructor(
    private readonly watcher: Pick<SessionWatcher, "findManyByUuid">,
    private readonly now: () => number = Date.now,
    private readonly projectsDir: string = PROJECTS_DIR,
  ) {}

  /** Takes what an earlier server found and keeps what this one finds in `file`. */
  keepIn(file: string, stored?: () => Iterable<string>): void {
    this.state = createKeptStateFile(file, () => {
      const keep = stored ? new Set(Array.from(stored(), (u) => u.toLowerCase())) : null;
      const of = ([u]: [string, unknown] | [string]) => !keep || keep.has(u);
      return JSON.stringify({ covered: [...this.covered].filter((u) => of([u])), found: [...this.locations].filter(of) });
    });
    try {
      const { covered, found } = JSON.parse(readFileSync(file, "utf-8")) as { covered: string[]; found: Array<[string, JsonlLocation]> };
      for (const [u, loc] of found) {
        // Only a session file of this session, where the walk itself would have found it.
        if (path.basename(loc.encodedCwd) !== loc.encodedCwd) continue;
        if (loc.path.toLowerCase() !== path.join(this.projectsDir, loc.encodedCwd, `${u}.jsonl`).toLowerCase()) continue;
        this.locations.set(u, loc);
      }
      for (const u of covered) {
        this.covered.add(u);
        this.wanted.add(u);
      }
      this.restored = covered.length > 0;
    } catch {
      /* nothing kept yet, or not readable: the first call waits for the walk */
    }
  }

  /** Keys of the answer are LOWERCASE uuids; a session without a file is absent. */
  async locate(
    uuids: Iterable<string>,
    hot: Iterable<string> = [],
    /** Sessions with a live terminal, uuid to working directory. */
    live: ReadonlyMap<string, string> = new Map(),
    /** Working directory by session, for a session nothing is kept about yet. */
    cwds: ReadonlyMap<string, string> = new Map(),
  ): Promise<Map<string, JsonlLocation>> {
    const asked = Array.from(uuids, (u) => u.toLowerCase());
    for (const u of asked) this.wanted.add(u);
    const uncovered = () => asked.filter((u) => !this.covered.has(u)).length;
    const mustWait = () => uncovered() > (this.walkedAt === null && !this.restored ? 0 : NEW_SESSION_TOLERANCE);
    // A walk already running may predate these sessions: then one more.
    if (mustWait()) await this.walk();
    if (mustWait()) await this.walk();

    const hotSet = new Set(Array.from(hot, (u) => u.toLowerCase()));
    // Until the first walk ends nothing kept is confirmed: look at every file asked for.
    const unwalked = this.walkedAt === null;
    if (unwalked) {
      for (const [uuid, cwd] of cwds) {
        const u = uuid.toLowerCase();
        if (hotSet.has(u) && !this.locations.has(u)) await this.probe(u, cwd);
      }
    }
    const recent = this.now() - HOT_MTIME_MS;
    await Promise.all(
      asked.map(async (u) => {
        const loc = this.locations.get(u);
        if (!loc || !(unwalked || hotSet.has(u) || loc.mtimeMs > recent)) return;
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
    for (const [uuid, cwd] of live) {
      const u = uuid.toLowerCase();
      if (!this.locations.has(u)) await this.probe(u, cwd);
      if (!this.locations.has(u)) expecting = true;
    }
    for (const u of hotSet) {
      if (this.locations.has(u)) this.missingSince.delete(u);
      else {
        const since = this.missingSince.get(u) ?? this.now();
        this.missingSince.set(u, since);
        if (this.now() - since < EXPECTING_FILE_MS) expecting = true;
      }
    }
    const due = expecting ? MISSING_WALK_EVERY_MS : WALK_EVERY_MS;
    // Answered from what was kept: the walk that confirms it starts now.
    if (this.walkedAt === null ? this.restored : this.now() - this.walkedAt >= due) void this.walk();

    const out = new Map<string, JsonlLocation>();
    for (const u of asked) {
      const loc = this.locations.get(u);
      if (loc) out.set(u, loc);
    }
    return out;
  }

  /** One `stat` where Claude names the folder after the directory; a miss is left to the walk. */
  private async probe(uuid: string, cwd: string): Promise<void> {
    const encodedCwd = cwd.replace(/[^a-zA-Z0-9]/g, "-");
    const file = path.join(this.projectsDir, encodedCwd, `${uuid}.jsonl`);
    try {
      const s = await stat(file);
      this.locations.set(uuid, { path: file, encodedCwd, mtimeMs: s.mtimeMs, sizeBytes: s.size });
    } catch {
      /* not there (yet) */
    }
  }

  /** One walk at a time; never rejects (the next call simply tries again). */
  private walk(): Promise<void> {
    this.inflight ??= (async () => {
      const set = new Set(this.wanted);
      const unread: string[] = [];
      // Under a path the walk could not read, "not found" means nothing.
      const hidden = (loc: JsonlLocation) => unread.some((p) => loc.path === p || loc.path.startsWith(p + path.sep));
      try {
        const found = await this.watcher.findManyByUuid(set, (p) => unread.push(p));
        for (const u of set) {
          const loc = found.get(u);
          const last = this.locations.get(u);
          if (loc) this.locations.set(u, loc);
          else if (last && !hidden(last)) this.locations.delete(u);
          this.covered.add(u);
        }
        void this.state?.save();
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
