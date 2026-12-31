/*
 * kept-state-file.ts — a small state file in the server's data folder that is
 * rebuilt from memory: one chained write at a time, under a proper-lockfile lock
 * (CLAUDE.md DO-NOT 6), temp file + rename. A write queued or running when the
 * file is dropped never brings the dropped content back.
 */
import { rmSync } from "node:fs";
import { rename, rm, unlink, writeFile } from "node:fs/promises";
import * as lockfile from "proper-lockfile";

import { writeTextAtomic, type AtomicWriteFs } from "./atomic-text-write.js";

const io: AtomicWriteFs = { writeFile: (p, d) => writeFile(p, d, { mode: 0o600 }), rename, unlink };

export function createKeptStateFile(file: string, render: () => string) {
  let drops = 0;
  let written = "";
  let chain: Promise<void> = Promise.resolve();

  async function write(): Promise<void> {
    // realpath off: the file may not exist yet. `.weblock`: see triage-lock.ts.
    const release = await lockfile.lock(file, { realpath: false, lockfilePath: `${file}.weblock`, retries: { retries: 5, minTimeout: 50, maxTimeout: 800 } });
    try {
      const before = drops;
      const next = render(); // the memory of now, not of when the write was queued
      if (next === written) return;
      await writeTextAtomic(file, next, io);
      if (before !== drops) return await rm(file, { force: true });
      written = next;
    } finally {
      await release();
    }
  }

  return {
    /** Never rejects: a failed write is tried again by the next one. */
    save: (): Promise<void> => (chain = chain.then(write).catch(() => undefined)),
    /** Removes the file at once. Never throws: a locked file is overwritten by the next save. */
    drop(): void {
      drops++;
      written = "";
      try {
        rmSync(file, { force: true });
      } catch {
        /* held by another program */
      }
    },
  };
}
