/*
 * atomic-text-write.ts - write a text file so a reader never sees a half-written one (FR-01.86 R-19c).
 * The data goes to a temp file in the same directory, then one rename puts it in place; a failure removes the temp file.
 * On Windows the temp write and the rename can fail transiently (antivirus, a reader holding the target): both retry
 * with the shared rule-6 budget (`withFsRetry`: 6 attempts, 50 to 1600 ms), the same as the project registry's write.
 */
import { randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";

import { withFsRetry } from "./project-registry-io.js";

export interface AtomicWriteFs {
  writeFile: (path: string, data: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  unlink: (path: string) => Promise<void>;
  /** The wait between retries; tests pass an instant one. */
  sleep?: (ms: number) => Promise<void>;
}

const realFs: AtomicWriteFs = { writeFile: (p, d) => writeFile(p, d), rename, unlink };

export async function writeTextAtomic(target: string, data: string, io: AtomicWriteFs = realFs): Promise<void> {
  const tmp = `${target}.tmp-${randomUUID()}`;
  try {
    await withFsRetry(() => io.writeFile(tmp, data), io.sleep);
    await withFsRetry(() => io.rename(tmp, target), io.sleep);
  } catch (err) {
    await io.unlink(tmp).catch(() => undefined);
    throw err;
  }
}
