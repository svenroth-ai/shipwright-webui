/*
 * chat-history-load.ts — reads the tail of a task's session JSONL for the chat's earlier conversation (FR-01.86).
 *
 * Read-only (DO-NOT #1), filename-first through the engine's `findSession` (architecture rule 3), a positional
 * tail read (chat-history-window.ts, rules 5 and 6): the first, possibly partial, line is dropped. It also says
 * where the older conversation ends, so the page can ask for it (chat-older-route.ts).
 * Never throws and never waits longer than the limit: a failure or a timeout yields one warning notice, so the
 * chat opens either way (E-11). A missing file is not a failure: it yields nothing.
 */
import { sessionMayBeLiveElsewhere, type SessionFingerprint } from "./chat-live-elsewhere.js";
import type { ChatDeps } from "./chat-deps.js";
import { historySection } from "./chat-history-page.js";
import { historyToken, rangeReaderOf } from "./chat-history-window.js";
import type { PictureJob } from "./chat-picture-calls.js";
import type { ChatItem } from "./chat-types.js";

/** The most recent part of the file that is read. */
export const HISTORY_TAIL_BYTES = 2 * 1024 * 1024;
export const HISTORY_TIMEOUT_MS = 3000;
export const HISTORY_FAILED_TEXT = "The earlier conversation could not be loaded.";

export type HistoryDeps = Pick<ChatDeps, "findSession" | "readTail" | "historyTimeoutMs" | "historyWindowBytes" | "now"> & Partial<Pick<ChatDeps, "sessionHeld" | "getTask" | "picturesDir">>;

/** How the session file stood when this server's own chat child of the task exited, if that was a moment ago. */
export type OwnFingerprint = () => Promise<SessionFingerprint | null>;
const noOwnExit: OwnFingerprint = async () => null;
/** Whether a live process holds the session this read is of. */
export type Held = () => Promise<boolean>;
const notHeld: Held = async () => false;

const warning = (): ChatItem[] => [{ kind: "notice", id: "h-failed", text: HISTORY_FAILED_TEXT, level: "warn" }];

/** Where the older conversation ends and which file it is: what the page needs to ask for more. */
export interface OlderCursor { before: number; token: string }

/** A cut off turn that is not said yet: when the file was last written, and the conversation as this read showed it. */
export interface Recheck { mtimeMs: number; last: string }

type Location = { sizeBytes: number; path: string };
const sectionOf = (deps: HistoryDeps, loc: Location, reader = rangeReaderOf(deps, loc.path)) =>
  historySection(reader, { anchorEnd: loc.sizeBytes, end: Number.POSITIVE_INFINITY, windowBytes: deps.historyWindowBytes ?? HISTORY_TAIL_BYTES, now: deps.now() });

/** The last item of the conversation as text: a line added to the file moves it only when it says something. */
const lastOf = (items: ChatItem[]): string => JSON.stringify(items.at(-1) ?? null, (key, value: unknown) => (key === "ts" ? undefined : value));

/** Read the file again: is its last turn cut off now, and where does the conversation end? Null without a file. */
export async function cutNow(deps: HistoryDeps, sessionUuid: string): Promise<{ cut: boolean; last: string } | null> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return null;
  const section = await sectionOf(deps, { sizeBytes: loc.sizeBytes, path: loc.path });
  return { cut: section.interrupted, last: lastOf(section.items) };
}

/** loaded: the file was read (items may be none); absent: there is no session file; failed: an error or the limit (items hold the warning). */
export type HistoryResult = { status: "loaded"; items: ChatItem[]; older: OlderCursor | null; interrupted: boolean; recheck?: Recheck; pictures: PictureJob[] } | { status: "absent"; items: [] } | { status: "failed"; items: ChatItem[] };

/** How long the question who holds the session may take: on Windows it can start PowerShell. No answer counts as held. */
export const HOLDER_LIMIT_MS = 1_000;

type Loaded = Extract<HistoryResult, { status: "loaded" }>;
/** What the read found; `cutFile`: the file's time and size when its last turn is cut off, which is still to be judged. */
type Read = Exclude<HistoryResult, Loaded> | (Loaded & { cutFile: { mtimeMs: number; sizeBytes: number } | null });

async function read(deps: HistoryDeps, sessionUuid: string): Promise<Read> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return { status: "absent", items: [] };
  const reader = rangeReaderOf(deps, loc.path);
  try {
    const section = await sectionOf(deps, { sizeBytes: loc.sizeBytes, path: loc.path }, reader);
    const older = section.before === null ? null : { before: section.before, token: await historyToken(reader) };
    return { status: "loaded", items: section.items, pictures: section.pictures, older, interrupted: false, cutFile: section.interrupted ? { mtimeMs: loc.mtimeMs, sizeBytes: loc.sizeBytes } : null };
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { status: "absent", items: [] }; // the file is gone: nothing to show
    throw err;
  }
}

/**
 * Cut off is not interrupted while a live process holds the session, or while the file was written a moment ago by
 * someone else than this server's own stopped child, or when the file changed since it was read (a Claude that wrote
 * its reply and exited before the holder was asked). Then it is not said yet; `recheck` has it looked at again.
 */
async function judged(deps: HistoryDeps, sessionUuid: string, file: { mtimeMs: number; sizeBytes: number }, lastOwn: OwnFingerprint, held: Held): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), HOLDER_LIMIT_MS); });
  const ask = async () => {
    if ((await held()) || sessionMayBeLiveElsewhere(file, deps.now(), await lastOwn())) return false;
    const now = await deps.findSession(sessionUuid);
    return now !== null && now.mtimeMs === file.mtimeMs && now.sizeBytes === file.sizeBytes;
  };
  try {
    return await Promise.race([ask(), limit]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** The earlier conversation of the session. Never rejects; `limitMs` bounds the read, the file lookup included. */
export async function loadHistory(deps: HistoryDeps, sessionUuid: string, limitMs: number = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS, lastOwn: OwnFingerprint = noOwnExit, held: Held = notHeld): Promise<HistoryResult> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), limitMs); });
  try {
    const got = await Promise.race([read(deps, sessionUuid), limit]);
    if (got === "timeout") return { status: "failed", items: warning() };
    if (got.status !== "loaded") return got;
    const { cutFile, ...loaded } = got;
    if (cutFile === null) return loaded;
    const interrupted = await judged(deps, sessionUuid, cutFile, lastOwn, held);
    return { ...loaded, interrupted, ...(interrupted ? {} : { recheck: { mtimeMs: cutFile.mtimeMs, last: lastOf(loaded.items) } }) };
  } catch {
    return { status: "failed", items: warning() };
  } finally {
    clearTimeout(timer);
  }
}
