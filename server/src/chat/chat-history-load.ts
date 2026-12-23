/*
 * chat-history-load.ts — reads the tail of a task's session JSONL for the chat's earlier conversation (FR-01.86).
 *
 * Read-only (DO-NOT #1), filename-first through the engine's `findSession` (architecture rule 3), a positional
 * tail read (chat-history-window.ts, rules 5 and 6): the first, possibly partial, line is dropped. It also says
 * where the older conversation ends, so the page can ask for it (chat-older-route.ts).
 * Never throws and never waits longer than the limit: a failure or a timeout yields one warning notice, so the
 * chat opens either way (E-11). A missing file is not a failure: it yields nothing.
 */
import { sessionMayBeLiveElsewhere, type SessionFingerprint } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import { historySection } from "./chat-history-page.js";
import { historyToken, rangeReaderOf } from "./chat-history-window.js";
import type { ChatItem } from "./chat-types.js";

/** The most recent part of the file that is read. */
export const HISTORY_TAIL_BYTES = 2 * 1024 * 1024;
export const HISTORY_TIMEOUT_MS = 3000;
export const HISTORY_FAILED_TEXT = "The earlier conversation could not be loaded.";

export type HistoryDeps = Pick<ChatDeps, "findSession" | "readTail" | "historyTimeoutMs" | "historyWindowBytes" | "now">;

/** How the session file stood when this server's own chat child of the task exited, if that was a moment ago. */
export type OwnFingerprint = () => Promise<SessionFingerprint | null>;
const noOwnExit: OwnFingerprint = async () => null;

const warning = (): ChatItem[] => [{ kind: "notice", id: "h-failed", text: HISTORY_FAILED_TEXT, level: "warn" }];

/** Where the older conversation ends and which file it is: what the page needs to ask for more. */
export interface OlderCursor { before: number; token: string }

/** loaded: the file was read (items may be none); absent: there is no session file; failed: an error or the limit (items hold the warning). */
export type HistoryResult = { status: "loaded"; items: ChatItem[]; older: OlderCursor | null; interrupted: boolean; recheck?: SessionFingerprint } | { status: "absent"; items: [] } | { status: "failed"; items: ChatItem[] };

async function read(deps: HistoryDeps, sessionUuid: string, lastOwn: OwnFingerprint): Promise<HistoryResult> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return { status: "absent", items: [] };
  const reader = rangeReaderOf(deps, loc.path);
  try {
    const section = await historySection(reader, { anchorEnd: loc.sizeBytes, end: Number.POSITIVE_INFINITY, windowBytes: deps.historyWindowBytes ?? HISTORY_TAIL_BYTES, now: deps.now() });
    const older = section.before === null ? null : { before: section.before, token: await historyToken(reader) };
    // A turn another Claude may still be writing is not called interrupted yet; `recheck` has it looked at again.
    const busy = section.interrupted && sessionMayBeLiveElsewhere(loc, deps.now(), await lastOwn());
    return { status: "loaded", items: section.items, older, interrupted: section.interrupted && !busy, ...(busy ? { recheck: { sizeBytes: loc.sizeBytes, mtimeMs: loc.mtimeMs } } : {}) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { status: "absent", items: [] }; // the file is gone: nothing to show
    throw err;
  }
}

/** The earlier conversation of the session. Never rejects; `limitMs` bounds the whole read, the file lookup included. */
export async function loadHistory(deps: HistoryDeps, sessionUuid: string, limitMs: number = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS, lastOwn: OwnFingerprint = noOwnExit): Promise<HistoryResult> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), limitMs); });
  try {
    const got = await Promise.race([read(deps, sessionUuid, lastOwn), limit]);
    return got === "timeout" ? { status: "failed", items: warning() } : got;
  } catch {
    return { status: "failed", items: warning() };
  } finally {
    clearTimeout(timer);
  }
}
