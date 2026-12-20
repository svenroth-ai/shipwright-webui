/*
 * chat-history-load.ts — reads the tail of a task's session JSONL for the chat's earlier conversation (FR-01.86).
 *
 * Read-only (DO-NOT #1), filename-first through the engine's `findSession` (architecture rule 3), a positional
 * tail read through core/session-jsonl-io.ts (rules 5 and 6): the first, possibly partial, line is dropped.
 * Never throws and never waits longer than the limit: a failure or a timeout yields one warning notice, so the
 * chat opens either way (E-11). A missing file is not a failure: it yields nothing.
 */
import { ENOENT_FATAL, readTailFromDisk, readWithRetry, type TailRead } from "../core/session-jsonl-io.js";
import type { ChatDeps } from "./chat-deps.js";
import { mapHistory } from "./chat-history.js";
import type { ChatItem } from "./chat-types.js";

/** The most recent part of the file that is read. */
export const HISTORY_TAIL_BYTES = 2 * 1024 * 1024;
export const HISTORY_TIMEOUT_MS = 3000;
export const HISTORY_FAILED_TEXT = "The earlier conversation could not be loaded.";

export type HistoryDeps = Pick<ChatDeps, "findSession" | "readTail" | "historyTimeoutMs" | "now">;

const warning = (): ChatItem[] => [{ kind: "notice", id: "h-failed", text: HISTORY_FAILED_TEXT, level: "warn" }];

/** The parsed lines of a byte range that began at `from`: a first partial line is dropped, a last one that does not parse is skipped. */
export function parseTail(bytes: Buffer, from: number): unknown[] {
  let start = 0;
  if (from > 0) {
    const nl = bytes.indexOf(0x0a);
    if (nl < 0) return [];
    start = nl + 1;
  }
  const out: unknown[] = [];
  for (const line of bytes.subarray(start).toString("utf8").split("\n")) {
    if (line.trim() === "") continue;
    try { out.push(JSON.parse(line) as unknown); } catch { /* a line that cannot be understood is skipped (AC-5) */ }
  }
  return out;
}

/** loaded: the file was read (items may be none); absent: there is no session file; failed: an error or the limit (items hold the warning). */
export type HistoryResult = { status: "loaded"; items: ChatItem[] } | { status: "absent"; items: [] } | { status: "failed"; items: ChatItem[] };

async function read(deps: HistoryDeps, sessionUuid: string): Promise<HistoryResult> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return { status: "absent", items: [] };
  const path = loc.path;
  const from = Math.max(0, loc.sizeBytes - HISTORY_TAIL_BYTES);
  const readTail = deps.readTail ?? ((p: string, f: number): Promise<TailRead> => readTailFromDisk(p, f));
  let tail: TailRead;
  try {
    tail = await readWithRetry(() => readTail(path, from), ENOENT_FATAL);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { status: "absent", items: [] }; // the file is gone: nothing to show
    throw err;
  }
  return { status: "loaded", items: mapHistory(parseTail(tail.bytes, from), { olderCut: from > 0, now: deps.now() }) };
}

/** The earlier conversation of the session. Never rejects; `limitMs` bounds the whole read, the file lookup included. */
export async function loadHistory(deps: HistoryDeps, sessionUuid: string, limitMs: number = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS): Promise<HistoryResult> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), limitMs); });
  try {
    const got = await Promise.race([read(deps, sessionUuid), limit]);
    return got === "timeout" ? { status: "failed", items: warning() } : got;
  } catch {
    return { status: "failed", items: warning() };
  } finally {
    clearTimeout(timer);
  }
}
