/*
 * jsonl-records.ts — record-boundary + newline-termination primitives for the
 * append-only logs (triage store + outbox, and the events log on the read side).
 *
 * A NEUTRAL LEAF, deliberately: reader and writer both need one agreed answer to
 * "where does a record end?", and parking that in either would cycle them.
 *
 * WHY THIS EXISTS (iterate-2026-07-18-triage-jsonl-record-boundary)
 * ----------------------------------------------------------------
 * TS port of `shared/scripts/lib/jsonl_records.py` (monorepo PR #399). Writers
 * appended a terminated line without checking the file they appended TO was
 * terminated, so an unterminated predecessor put two records on one physical
 * line; the reader then failed `JSON.parse` on the whole line and skipped it,
 * discarding BOTH. On an append-only log, corruption must never read as absence.
 *
 * The two halves:
 *   - `endsWithoutNewline` — the writer-side probe (prevention).
 *   - `splitRecords` / `parseJsonlRecords` / `recordsFromLines` — recovery,
 *     PARTIAL by design: a valid record followed by an unrecoverable fragment
 *     yields the valid record AND the fragment. All-or-nothing recovery would
 *     reproduce the very bug it is meant to fix.
 *
 * This module NEVER logs. Corruption is returned as data; reporting belongs at
 * the command boundary, so background callers, tests and routes all agree.
 *
 * This file is the PUBLIC face and answers "what records are on this line, and
 * is the file safely appendable?". The primitives that answer "where does ONE
 * JSON object end?" live in `jsonl-decode.ts` — extracted to keep both files
 * inside the 300-line rule (iterate-2026-07-21-compliance-audit-reconcile).
 * Nothing outside this pair imports them; consumers import from here.
 *
 * PORT DEVIATIONS from the Python leaf, all deliberate:
 *   1. Python's `read_jsonl_records(path)` is path-based; this reader is
 *      STRING-based (it also serves the `git show` blob path in
 *      `triage-origin.ts`), so it is ported as `parseJsonlRecords(raw)`.
 *      `endsWithoutNewline` stays path-based — the writer probes a file.
 *   2. Python's `JSONDecoder.raw_decode` has no `JSON.parse` equivalent, so the
 *      splitter is NEW code — see `splitRecords` for fast-path / slow-path.
 *   3. Python reads with `errors="surrogateescape"`, round-tripping invalid
 *      UTF-8 so the monorepo repair CLI can quarantine a fragment byte-exact.
 *      TS uses `readFileSync(p, "utf-8")`, which substitutes U+FFFD and is
 *      LOSSY on a truncated multi-byte sequence. Safe ONLY because the WebUI
 *      never writes a recovered record back. If a WebUI repair path is ever
 *      added, this becomes a correctness bug and must be revisited.
 *
 *   4. Two bounds that Python does not have, both in the safe direction (the
 *      span is reported as a fragment, never mis-read): a line over
 *      MAX_RECOVERY_LINE_BYTES gets no forward decode, resync is refused past
 *      64 KB of damaged remainder, and an object holding more than 1024 `}`
 *      characters in its strings exhausts the decode budget.
 *
 * KNOWN CROSS-LANGUAGE BOUNDARY: Python's default `JSONDecoder` accepts `NaN` /
 * `Infinity` / `-Infinity`; `JSON.parse` rejects them. Verified by probe. The
 * triage record schema carries only strings and null (no float fields), so this
 * is unreachable from the real producers — but it IS a divergence, so such a
 * line degrades to a fragment (safe) rather than throwing.
 */

import { closeSync, fstatSync, openSync, readSync } from "node:fs";

import {
  CH_LBRACE,
  CH_LF,
  decodeObjectAt,
  MAX_RECOVERY_LINE_BYTES,
  resync,
  skipJsonWs,
  tryParseObject,
} from "./jsonl-decode.js";

/** One stretch of text on a physical line that could not be decoded. */
export interface CorruptFragment {
  /** 1-based physical line number within the blob. */
  lineNo: number;
  /**
   * The on-disk text apart from the surrounding whitespace the reader strips.
   * Never logged verbatim — callers report its LENGTH only, so arbitrary log
   * contents and control characters cannot reach the server log.
   */
  text: string;
}

/** Tolerant-read outcome: what was recovered, and what could not be. */
export interface RecordRead {
  records: Record<string, unknown>[];
  /**
   * The explicit side channel that keeps corruption from reading as absence.
   * Empty on a clean read.
   */
  corrupt: CorruptFragment[];
}

/**
 * Split one physical `line` into records plus the unrecoverable remainder.
 *
 * `remainder` is `""` when the whole line decoded cleanly, otherwise the
 * VERBATIM text from the first byte that could not be decoded to end of line.
 *
 * Contract (mirrors the Python leaf):
 *   - JSON whitespace between records is skipped (space/tab/CR/LF only).
 *   - A blank / whitespace-only line yields `([], "")` — formatting, not
 *     corruption.
 *   - Only JSON objects count as records; a bare scalar is a fragment.
 *   - Recovery is PARTIAL: records decoded before the bad byte are returned.
 *   - Behind an undecodable span the next record is found by `resync` — only
 *     when the caller passes `isRecord` (triage does), else the rest of the
 *     line is the remainder (fail closed). Mirrors Python `split_records`.
 *
 * Cost: the fast path is a single native `JSON.parse` and covers essentially
 * every real line. The candidate walk runs only on an already-corrupt line,
 * where lines are short and correctness matters more than throughput.
 */
export function splitRecords(
  line: string,
  isRecord?: (obj: Record<string, unknown>) => boolean,
): {
  records: Record<string, unknown>[];
  remainder: string;
} {
  const records: Record<string, unknown>[] = [];
  const first = skipJsonWs(line, 0);
  if (first >= line.length) return { records, remainder: "" };

  // Fast path — one clean record per line is the overwhelmingly common case.
  const whole = tryParseObject(line.slice(first));
  if (whole !== undefined) {
    records.push(whole);
    return { records, remainder: "" };
  }

  // Slow path — only reached on a concatenated or damaged line. A line this
  // long is not a triage record by any reading; refuse the walk rather than
  // parse megabytes of candidates on the request thread.
  if (line.length - first > MAX_RECOVERY_LINE_BYTES) {
    return { records, remainder: line.slice(first) };
  }

  let idx = first;
  while (idx < line.length) {
    idx = skipJsonWs(line, idx);
    if (idx >= line.length) break;
    // Only `{` can start a record. Anything else (a bare scalar, an array, or
    // outright garbage) is handed back verbatim.
    const decoded = line.charCodeAt(idx) === CH_LBRACE ? decodeObjectAt(line, idx) : null;
    if (decoded === null) {
      // Undecodable, or not an object. Look for the next record BEHIND it: a
      // damaged prefix must not discard the valid records after it (mirrors
      // Python `split_records`; needs the caller's `isRecord`, else fails closed).
      const found = resync(line, idx, isRecord);
      if (found === null) return { records, remainder: line.slice(idx) };
      for (const r of found.records) records.push(r);
      return { records, remainder: line.slice(idx, found.resume) };
    }
    records.push(decoded.value);
    idx = decoded.end;
  }
  return { records, remainder: "" };
}

/**
 * Tolerantly parse a whole JSONL blob, recovering concatenated records and
 * returning the rest as data.
 *
 * Order is preserved: records recovered from one physical line stay in wire
 * order relative to each other and to surrounding lines, so the store's
 * `(ts, file-order)` status resolution is unaffected.
 *
 * `trim()` here is intentionally the unicode-aware one — it absorbs a trailing
 * CR (CRLF) and mirrors Python's `raw.strip()`, which is also unicode-aware.
 * The strict JSON-whitespace rule applies BETWEEN records, inside
 * `splitRecords`.
 *
 * Line NUMBERING can differ from Python on a file containing a bare CR: this
 * splits on `\n` only, while Python iterates the handle in universal-newline
 * mode and also breaks on a lone `\r`. Resolved RECORDS are unaffected (CR is
 * JSON whitespace, so `splitRecords` skips an interior CR and recovers both
 * sides either way) — only the `lineNo` reported on a `CorruptFragment` shifts.
 * Noted so an operator correlating a WebUI warning against the monorepo repair
 * CLI's output is not misled.
 */
export function parseJsonlRecords(
  raw: string,
  isRecord?: (obj: Record<string, unknown>) => boolean,
): RecordRead {
  const records: Record<string, unknown>[] = [];
  const corrupt: CorruptFragment[] = [];
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const split = splitRecords(line, isRecord);
    for (const record of split.records) records.push(record);
    if (split.remainder) {
      corrupt.push({ lineNo: i + 1, text: split.remainder });
    }
  }
  return { records, corrupt };
}

/**
 * Record-by-record view over ALREADY-SPLIT physical lines, recovering
 * concatenated records (iterate-2026-07-19-events-reader-recovery).
 *
 * The events-log readers get `Iterable<string>` lines, not a raw blob, and each
 * keeps its own running index for ordering. Yielding per RECORD lets them keep
 * `idx++` unchanged: two records on one line take two consecutive indices,
 * preserving the wire order last-wins projections depend on.
 *
 * `onLine` fires once per NON-BLANK PHYSICAL LINE, so a caller can keep
 * line-based counters (`totalLines` / `skippedLines`) meaning what they always
 * meant while record-based counters move to the yielded values. Blank lines are
 * formatting and are reported to neither.
 */
export function* recordsFromLines(
  lines: Iterable<string>,
  onLine?: (info: { lineNo: number; corrupt: boolean }) => void,
): Generator<Record<string, unknown>> {
  let lineNo = 0;
  for (const rawLine of lines) {
    lineNo += 1;
    const line = rawLine.trim();
    if (!line) continue;
    const split = splitRecords(line);
    if (onLine) onLine({ lineNo, corrupt: split.remainder.length > 0 });
    for (const record of split.records) yield record;
  }
}

/**
 * True iff `path` exists, is non-empty, and its final byte is not `\n`.
 *
 * A missing or zero-byte file is safely appendable and returns false. A file
 * ending `\r\n` ends in `\n` and so counts as already terminated — prefixing
 * another newline would inject a blank line.
 *
 * Reads exactly ONE byte at `size - 1` via a positional `readSync`; it never
 * reads file contents. An O(N) read here would degrade every status flip as the
 * log grows (external review R3).
 *
 * Any error (missing, unreadable, a directory, not seekable) is treated as
 * "safely appendable". This mirrors the Python leaf, which catches OSError
 * broadly and documents that "the append itself will surface any real I/O
 * problem" — accurate here too: a swallowed EACCES is immediately re-raised by
 * `appendFileSync` and mapped to a route-level write error by its caller, so
 * no error is lost. Propagating early would diverge from the cross-language
 * contract for no behavioural gain (external review R10, rejected with reason).
 */
export function endsWithoutNewline(filePath: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, "r");
    // Size is taken from the OPEN handle, not a prior `statSync`, so the offset
    // resolves against the same file state we are about to read. Python does
    // `seek(-1, SEEK_END)`, which is inherently live-end-relative; a stat-then-
    // read pair would seek to a STALE offset if a concurrent Python writer
    // truncated or extended the file between the two calls — precisely the
    // window this module documents as its known limitation.
    const size = fstatSync(fd).size;
    if (size === 0) return false;
    const buf = Buffer.alloc(1);
    const bytesRead = readSync(fd, buf, 0, 1, size - 1);
    // `Buffer.alloc` zero-fills, so a short read would leave `buf[0] === 0`,
    // which is not CH_LF and would wrongly report "unterminated". Treat any
    // short read as safely appendable instead.
    if (bytesRead !== 1) return false;
    return buf[0] !== CH_LF;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
