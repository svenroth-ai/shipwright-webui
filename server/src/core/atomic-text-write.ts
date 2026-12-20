/*
 * atomic-text-write.ts - write a text file so a reader never sees a half-written one (FR-01.86 R-19c).
 * The data goes to a temp file in the same directory, then one rename puts it in place; a failure removes the temp file.
 */
import { rename, unlink, writeFile } from "node:fs/promises";

export interface AtomicWriteFs {
  writeFile: (path: string, data: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  unlink: (path: string) => Promise<void>;
}

const realFs: AtomicWriteFs = { writeFile: (p, d) => writeFile(p, d), rename, unlink };

export async function writeTextAtomic(target: string, data: string, io: AtomicWriteFs = realFs): Promise<void> {
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  try {
    await io.writeFile(tmp, data);
    await io.rename(tmp, target);
  } catch (err) {
    await io.unlink(tmp).catch(() => undefined);
    throw err;
  }
}
