/*
 * chat-own-exit.ts — which session writes are ours (FR-01.86, E-7).
 *
 * When our own chat child exits, the session JSONL's size and mtime are recorded.
 * A later start trusts the file only while it is exactly that; anything else recent
 * may come from the user's own terminal. Records older than the busy window are
 * dropped (nothing is "recent" any more), so the map cannot grow.
 */
import type { ChatDeps } from "./chat-deps.js";
import { SESSION_BUSY_MS, type SessionFingerprint } from "./chat-live-elsewhere.js";

interface OwnExit { at: number; fingerprint: Promise<SessionFingerprint | null> }

export class OwnExitLedger {
  private readonly records = new Map<string, OwnExit>();

  constructor(private readonly deps: Pick<ChatDeps, "now" | "getTask" | "findSession">) {}

  record(taskId: string): void {
    const now = this.deps.now();
    for (const [id, own] of this.records) if (now - own.at > SESSION_BUSY_MS) this.records.delete(id);
    const uuid = this.deps.getTask(taskId)?.sessionUuid;
    const fingerprint = uuid === undefined
      ? Promise.resolve(null)
      : this.deps.findSession(uuid).then((f) => (f ? { sizeBytes: f.sizeBytes, mtimeMs: f.mtimeMs } : null), () => null);
    this.records.set(taskId, { at: now, fingerprint });
  }

  async fingerprint(taskId: string): Promise<SessionFingerprint | null> {
    const own = this.records.get(taskId);
    if (!own) return null;
    if (this.deps.now() - own.at > SESSION_BUSY_MS) {
      this.records.delete(taskId);
      return null;
    }
    return own.fingerprint;
  }
}
