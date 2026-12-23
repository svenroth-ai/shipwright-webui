/*
 * chat-history-window.ts — one window of a session JSONL as whole lines with their byte offsets (FR-01.86).
 *
 * Read-only (DO-NOT #1), positional (core/session-jsonl-io.ts, architecture rules 5 and 6). The buffer is split
 * on the newline BYTE and each line decoded on its own, so an offset is a byte position, never a string index.
 * The byte before the window start decides whether the first line is complete. A line longer than the window is
 * found by scanning backwards in bounded chunks to its start; it is never parsed.
 */
import { createHash } from "node:crypto";

import { ENOENT_FATAL, readRangeFromDisk, readWithRetry, type TailRead } from "../core/session-jsonl-io.js";
import type { ChatDeps } from "./chat-deps.js";

/** A parsed line and the byte offset its first byte has in the file. */
export interface HistoryLine { at: number; value: unknown }

/** `[from, end)` of the session file; `size` is the file's size. */
export type RangeReader = (from: number, end: number) => Promise<TailRead>;

/** The step of the backwards search for the start of an oversized line. */
export const SCAN_CHUNK_BYTES = 256 * 1024;
/** How much of the first line identifies a file. */
export const TOKEN_BYTES = 512;

export function rangeReaderOf(deps: Pick<ChatDeps, "readTail">, path: string): RangeReader {
  const { readTail } = deps; // the test seam reads to EOF; the end bound is applied to its answer
  const read: RangeReader = readTail
    ? async (from, end) => {
        const r = await readTail(path, from);
        return { bytes: r.bytes.subarray(0, Math.max(0, end - from)), size: r.size };
      }
    : (from, end) => readRangeFromDisk(path, from, end);
  return (from, end) => readWithRetry(() => read(from, end), ENOENT_FATAL);
}

export interface HistoryWindow {
  lines: HistoryLine[];
  /** Offset of the first whole line of the window. */
  start: number;
  /** Set when the line that ends the window is longer than the window: its start offset; `lines` is then empty. */
  oversizedAt: number | null;
}

/** The whole lines of `bytes`, which began at `readFrom` in the file, from index `first` on. A line that cannot be parsed is skipped (AC-5). */
export function parseLines(bytes: Buffer, readFrom: number, first: number): HistoryLine[] {
  const out: HistoryLine[] = [];
  for (let at = first; at < bytes.length; ) {
    const nl = bytes.indexOf(0x0a, at);
    const stop = nl < 0 ? bytes.length : nl;
    const text = bytes.toString("utf8", at, stop);
    if (text.trim() !== "") {
      try { out.push({ at: readFrom + at, value: JSON.parse(text) as unknown }); } catch { /* a line that cannot be understood is skipped */ }
    }
    at = stop + 1;
  }
  return out;
}

/** The start of the line that reaches back before `pos`: after the last newline before it, else 0. */
async function lineStartBefore(read: RangeReader, pos: number): Promise<number> {
  for (let hi = pos; hi > 0; ) {
    const lo = Math.max(0, hi - SCAN_CHUNK_BYTES);
    const nl = (await read(lo, hi)).bytes.lastIndexOf(0x0a);
    if (nl >= 0) return lo + nl + 1;
    hi = lo;
  }
  return 0;
}

/** The window of at most `windowBytes` that ends at `anchorEnd`. `end` bounds the read (Infinity: to EOF, the seed). */
export async function readWindow(read: RangeReader, anchorEnd: number, end: number, windowBytes: number): Promise<HistoryWindow> {
  const from = Math.max(0, anchorEnd - windowBytes);
  const readFrom = Math.max(0, from - 1); // one byte more: it says whether a line begins at `from`
  const { bytes } = await read(readFrom, end);
  let first = 0;
  if (from > 0) {
    const nl = bytes.indexOf(0x0a);
    first = nl < 0 ? bytes.length : nl + 1;
    if (first >= bytes.length && bytes.length > 0) {
      const at = await lineStartBefore(read, readFrom);
      return { lines: [], start: at, oversizedAt: at };
    }
  }
  return { lines: parseLines(bytes, readFrom, first), start: readFrom + first, oversizedAt: null };
}

/** A short hash of the file's first line: the same while the file only grows, another one for another file. */
export async function historyToken(read: RangeReader): Promise<string> {
  const { bytes } = await read(0, TOKEN_BYTES);
  const nl = bytes.indexOf(0x0a);
  return createHash("sha256").update(nl < 0 ? bytes : bytes.subarray(0, nl + 1)).digest("hex").slice(0, 16);
}
