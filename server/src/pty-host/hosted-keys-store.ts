/*
 * pty-host/hosted-keys-store.ts — which task terminals the PTY host holds, remembered on disk.
 *
 * A server that restarts, loses the host or is switched back to in-process ptys must still know a Claude
 * may be running in the host (DO-NOT #5). The in-memory set is the source of truth; the file is a mirror
 * written through ONE serialized path (proper-lockfile, temp file + rename; DO-NOT #6). A write that cannot
 * get the lock is retried later and never dropped.
 *
 * Fail-closed reading: a missing or unreadable file is reported as such, so the caller can refuse instead
 * of assuming "nothing is hosted".
 */
import { existsSync, readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import lockfile from "proper-lockfile";

export type KeysFile = { state: "missing" | "corrupt" } | { state: "ok"; keys: Set<string> };

const RETRY_MS = 500;

export class HostedKeysStore {
  private readonly keys = new Set<string>();
  private retry: NodeJS.Timeout | null = null;
  private readonly file: string;

  constructor(private readonly dir: string, private readonly log: (m: string) => void = () => {}) {
    this.file = path.join(dir, "hosted-keys.json");
  }

  /** What is on disk right now (never throws). */
  read(): KeysFile {
    if (!existsSync(this.file)) return { state: "missing" };
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as { v?: unknown; keys?: unknown };
      if (j.v !== 1 || !Array.isArray(j.keys) || !j.keys.every((k) => typeof k === "string")) return { state: "corrupt" };
      return { state: "ok", keys: new Set(j.keys as string[]) };
    } catch {
      return { state: "corrupt" };
    }
  }

  /** Load the file into memory and return it. */
  load(): KeysFile {
    const f = this.read();
    this.keys.clear();
    if (f.state === "ok") for (const k of f.keys) this.keys.add(k);
    return f;
  }

  has(key: string): boolean {
    return this.keys.has(key);
  }

  all(): string[] {
    return [...this.keys];
  }

  /** Reserve a key BEFORE its spawn frame is sent (write-ahead), so a crash cannot leave a session unrecorded. */
  reserve(key: string): void {
    if (key === "" || this.keys.has(key)) return;
    this.keys.add(key);
    this.flush();
  }

  release(key: string): void {
    if (!this.keys.delete(key)) return;
    this.flush();
  }

  /** Replace the whole set (boot reconciliation against the host's own list). */
  replaceAll(keys: Iterable<string>): void {
    const next = new Set([...keys].filter((k) => k !== ""));
    const same = next.size === this.keys.size && [...next].every((k) => this.keys.has(k));
    this.keys.clear();
    for (const k of next) this.keys.add(k);
    if (!same || this.read().state !== "ok") this.flush();
  }

  private flush(): void {
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    let release: (() => void) | undefined;
    try {
      mkdirSync(this.dir, { recursive: true });
      // Lock the directory (the file may not exist yet); the lock file lives beside it.
      release = lockfile.lockSync(this.dir, { lockfilePath: path.join(this.dir, "hosted-keys.lock"), stale: 10_000, realpath: false });
      const tmp = `${this.file}.tmp-${process.pid}`;
      writeFileSync(tmp, JSON.stringify({ v: 1, keys: [...this.keys].sort() }), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (err) {
      this.log(`[pty-host] could not save the hosted task list (${(err as Error).message}); retrying`);
      this.retry = setTimeout(() => { this.retry = null; this.flush(); }, RETRY_MS);
      this.retry.unref?.();
    } finally {
      try { release?.(); } catch { /* lock already gone */ }
    }
  }
}
