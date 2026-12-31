/* chat-live-elsewhere.ts — whether a session file may be written by another program right now (FR-01.86, E-7). */
/** E-7: a session JSONL touched this recently by someone else may be live in the user's own terminal. */
export const SESSION_BUSY_MS = 30_000;

/** The JSONL as it stood when our own chat child exited (E-7): a later start trusts the file only while it is unchanged. */
export interface SessionFingerprint { sizeBytes: number; mtimeMs: number }

/** E-7: the file was written a moment ago, and not by this server's own stopped child (`lastOwn`): another Claude may be writing it. */
export function sessionMayBeLiveElsewhere(found: SessionFingerprint, now: number, lastOwn: SessionFingerprint | null): boolean {
  return now - found.mtimeMs < SESSION_BUSY_MS && !(lastOwn !== null && found.sizeBytes === lastOwn.sizeBytes && found.mtimeMs === lastOwn.mtimeMs);
}
