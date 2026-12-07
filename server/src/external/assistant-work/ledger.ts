/*
 * ledger.ts — which assistant work starts this data folder has made (FR-01.82):
 * `<dataDir>/assistant-work-ledger.json`.
 *
 * A key in the ledger never starts a second session, also after its card was
 * deleted; the entries also carry the daily and the running limits. Entries are
 * kept (a few hundred bytes per start).
 *
 * Every check-and-start runs under `locked`: an in-process queue plus a lock
 * file, so two WebUI servers on one data folder cannot both start. The file is
 * replaced atomically. A ledger that cannot be read or parsed throws: nothing
 * starts on a guess.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as lockfile from "proper-lockfile";

export interface LedgerEntry {
  key: string;
  assistant: string;
  requestId: string;
  /** The project folder (real path). */
  project: string;
  sha256: string;
  taskId: string;
  at: string;
  /** `reserved` until the process exists. A reserved entry is never started again. */
  state: "reserved" | "started";
  owner: { pid: number; instance: string };
  endedAt?: string;
}

export interface Ledger {
  entries(): LedgerEntry[];
  put(entry: LedgerEntry): void;
  /** Only for a start that provably made no process: the key is free again. */
  remove(key: string): void;
  locked<T>(work: () => Promise<T>): Promise<T>;
  /** True when the lock of the running `locked` work was lost: nothing may start then. */
  lockLost(): boolean;
}

export const LEDGER_FILE = "assistant-work-ledger.json";

export function createLedger(dataDir: string, retries = 20): Ledger {
  const file = path.join(dataDir, LEDGER_FILE);
  let queue: Promise<unknown> = Promise.resolve();
  let lost = false;

  const read = (): LedgerEntry[] => {
    if (!existsSync(file)) return [];
    const doc = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; entries?: unknown };
    if (doc.version !== 1 || !Array.isArray(doc.entries)) throw new Error(`${LEDGER_FILE} is not a version 1 ledger`);
    return doc.entries as LedgerEntry[];
  };
  const write = (entries: LedgerEntry[]): void => {
    mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify({ version: 1, entries }, null, 1)}\n`, "utf8");
    renameSync(tmp, file);
  };

  const underFileLock = async <T>(work: () => Promise<T>): Promise<T> => {
    mkdirSync(dataDir, { recursive: true });
    lost = false;
    const release = await lockfile.lock(file, {
      realpath: false,
      stale: 60_000,
      update: 5_000,
      retries: { retries, minTimeout: 100, maxTimeout: 500 },
      onCompromised: (err) => {
        lost = true;
        console.warn(`[assistant-work] ledger lock compromised: ${err.message}`);
      },
    });
    try {
      return await work();
    } finally {
      await release().catch((err: unknown) => console.warn(`[assistant-work] ledger lock not released: ${(err as Error).message}`));
    }
  };

  return {
    entries: read,
    lockLost: () => lost,
    put: (entry) => write([...read().filter((e) => e.key !== entry.key), entry]),
    remove: (key) => write(read().filter((e) => e.key !== key)),
    locked: <T>(work: () => Promise<T>): Promise<T> => {
      const run = queue.then(() => underFileLock(work));
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
