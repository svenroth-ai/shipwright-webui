/*
 * The transcript text the task page holds, and the pure fold that grows it.
 * Split out of `useTaskTranscript.ts` (file-size limit); the hook re-exports
 * what callers and tests use.
 */

import type { TranscriptChunk } from "../lib/externalApi";

/** The one bound on the session log in the browser: every transcript request
 *  asks for at most this many bytes, and the held text is brought back to about
 *  this size once it passes twice of it (so it peaks at about three times) (iterate-2026-12-23-transcript-memory-
 *  bound). */
export const TRANSCRIPT_TAIL_BYTES = 2 * 1024 * 1024;

/** The accumulated transcript and the byte cursor that owns it. */
export interface TranscriptBuffer {
  content: string;
  /** Next `fromByte` to request — the last accepted chunk's `toByte`. BYTES,
   *  never `content.length`: the string is UTF-16 code units and the offsets
   *  are bytes, so they diverge on the first non-ASCII character. */
  cursor: number;
  /** File byte at which `content` starts; above 0 means the head is cut. */
  headByte: number;
  modelName: string | null;
}

export const EMPTY_BUFFER: TranscriptBuffer = { content: "", cursor: 0, headByte: 0, modelName: null };

/** Where the snapshot continues the held text: the index in `held` at which
 *  the snapshot's first line starts, or -1. The place is fixed by BYTES
 *  (`overlapBytes` = held end minus snapshot start), not searched by text: a log
 *  repeats identical lines, and a textual match at another place would drop a
 *  line or join the text of a replaced log onto the old head. One comparison,
 *  so many identical lines cost nothing extra. */
function overlapStart(held: string, snapshot: string, overlapBytes: number): number {
  if (overlapBytes <= 0) return -1;
  // How many string units of the snapshot make up exactly `overlapBytes`.
  let bytes = 0;
  let units = 0;
  while (units < snapshot.length && bytes < overlapBytes) {
    const c = snapshot.charCodeAt(units);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; units += 1; } // a pair is one 4-byte character
    else bytes += 3;
    units += 1;
  }
  const at = held.length - units;
  if (bytes !== overlapBytes || at < 0) return -1;
  if (at !== 0 && held[at - 1] !== "\n") return -1;
  return held.endsWith(snapshot.slice(0, units)) ? at : -1;
}

/**
 * Fold one chunk into the accumulated buffer. Pure, and exported so the cursor
 * protocol can be tested without a poller around it.
 *
 * The decision is made from what the server ECHOED BACK, never from what the
 * client believed it asked for, and it is committed against the cursor that is
 * CURRENTLY accepted — so a duplicate or out-of-order response is a no-op
 * rather than a splice at the wrong offset (external plan review, openai #1).
 *
 * `replace` is the baseline that brings an overgrown buffer back to the bound:
 * it never keeps the held head.
 */
export function accumulate(
  prev: TranscriptBuffer,
  chunk: TranscriptChunk,
  options: { replace?: boolean } = {},
): { next: TranscriptBuffer; accepted: boolean } {
  // No complete line in the window (one huge line, or the file shrank during
  // the read): keep what is on screen and ask for a baseline again.
  // With nothing held yet the head still counts as cut: the log has content
  // that is not shown.
  if (chunk.tail && chunk.content === "" && chunk.size > 0) {
    const headByte = prev.content === "" ? chunk.size : prev.headByte;
    return { next: { ...prev, cursor: 0, headByte }, accepted: false };
  }
  if (chunk.tail || chunk.fromByte === 0) {
    const cut = chunk.fromByte > 0;
    // A snapshot starting at or beyond the held end cannot continue it, even
    // if its first line (a repeated bookkeeping line) also occurs in the held
    // text: the overlap is checked in bytes.
    const at =
      cut && !options.replace
        ? overlapStart(prev.content, chunk.content, prev.cursor - chunk.fromByte)
        : -1;
    const model = extractModelName(chunk.content);
    return {
      next: {
        content: at >= 0 ? prev.content.slice(0, at) + chunk.content : chunk.content,
        cursor: chunk.toByte,
        headByte: at >= 0 ? prev.headByte : chunk.fromByte,
        // A whole-file snapshot is authoritative: the model must be allowed to
        // become null again, or a rotation/task-switch leaks the old one
        // (external plan review, openai #2). A cut one may simply not hold it.
        modelName: cut ? (model ?? prev.modelName) : model,
      },
      accepted: true,
    };
  }
  if (chunk.fromByte === prev.cursor) {
    return {
      next: {
        content: prev.content + chunk.content,
        cursor: chunk.toByte,
        headByte: prev.headByte,
        // Last occurrence overall = last occurrence in the newest delta that
        // has one, so carrying `prev` forward is exact, and O(delta).
        modelName: extractModelName(chunk.content) ?? prev.modelName,
      },
      accepted: true,
    };
  }
  // Neither a snapshot nor the delta we are waiting for — REACHABLE, not
  // defensive padding: a truncation between the reader's `findByUuid` and its
  // `readTailFromDisk` clamps `from` down to the live size, so a cursor past
  // that end comes back as `{fromByte: liveSize, toByte: liveSize}` (internal
  // review verified this by probe). Keep what is on screen and rewind, so the
  // next poll refetches whole instead of splicing at the wrong offset.
  return { next: { ...prev, cursor: 0 }, accepted: false };
}

/** Best-effort model name = the LAST `"model":"..."` occurrence in the raw
 *  JSONL. Returns null when none is present. Pure so it can be unit-tested
 *  and reused; previously duplicated inside TaskDetailHeader's own poller
 *  (campaign D15 / F22). */
export function extractModelName(content: string): string | null {
  if (!content) return null;
  const re = /"model"\s*:\s*"([^"]+)"/g;
  let last: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    last = m[1];
  }
  return last;
}
