/*
 * Read a small regular file with ONE open and no path-based check before it
 * (CodeQL js/file-system-race: an `lstat(p)` followed by `readFile(p)` lets the
 * file change between the check and the read). The checks run on the open
 * handle instead:
 *   - `O_NOFOLLOW` (POSIX) refuses a symlink at open time; `O_NONBLOCK` keeps a
 *     FIFO planted under the name from blocking the open.
 *   - `fh.stat()` must be a regular file within `maxBytes`.
 *   - Windows has no `O_NOFOLLOW`, so a post-open `lstat` must agree: not a
 *     symlink, and the same file (dev + ino) as the one actually opened.
 * Read-only (CLAUDE.md DO-NOT #1). Returns null on anything unexpected.
 */

import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";

const FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export async function readSmallRegularFile(p: string, maxBytes: number): Promise<string | null> {
  const result = await readRegularFileRange(p, maxBytes, false);
  return result?.text ?? null;
}

/** Complete JSONL records from a bounded tail of a single regular file. */
export async function readRegularJsonlTail(p: string, maxBytes: number): Promise<string[] | null> {
  const result = await readRegularFileRange(p, maxBytes, true);
  if (result === null) return null;
  const lines = result.text.split("\n");
  lines.pop(); // The last part is either empty after a newline or an incomplete append.
  if (result.truncated) lines.shift();
  return lines;
}

async function readRegularFileRange(p: string, maxBytes: number, tail: boolean): Promise<{ text: string; truncated: boolean } | null> {
  let fh;
  try {
    fh = await open(p, FLAGS);
  } catch {
    return null; // missing, symlink (ELOOP), directory, permission
  }
  try {
    const st = await fh.stat({ bigint: true });
    if (!st.isFile() || (!tail && st.size > BigInt(maxBytes)) || (tail && st.nlink !== 1n)) return null;
    const link = await lstat(p, { bigint: true });
    if (link.isSymbolicLink() || link.dev !== st.dev || link.ino !== st.ino) return null;
    const truncated = st.size > BigInt(maxBytes);
    const buf = Buffer.alloc(truncated ? maxBytes : Number(st.size));
    const position = Number(st.size - BigInt(buf.length));
    // Node 20 does not consistently honour a bigint position on FileHandle.read().
    if (!Number.isSafeInteger(position)) return null;
    const { bytesRead } = await fh.read(buf, 0, buf.length, position);
    if (tail && bytesRead !== buf.length) return null;
    return { text: buf.subarray(0, bytesRead).toString("utf8"), truncated };
  } catch {
    return null;
  } finally {
    await fh.close().catch(() => {});
  }
}
