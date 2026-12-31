/*
 * external/inbox/_prime.ts — the start-up read of the board's and inbox's slow
 * parts (session locations of every task, transcripts of the open ones), so the
 * first page open does not pay for them. Never rejects: a failed prime only
 * means the first request does the work itself.
 */

import type { SessionWatcher } from "../../core/session-watcher.js";
import type { SdkSessionsStore } from "../../core/sdk-sessions-store.js";

import { locationIndexFor } from "../tasks/_location-index.js";
import { deriveInboxFromJsonl } from "./_derive.js";

export async function primeSlowReads(args: { store: SdkSessionsStore; watcher: SessionWatcher; locationsFile?: string }): Promise<void> {
  // Before the first wait, so no request can ask ahead of it.
  if (args.locationsFile) locationIndexFor(args.watcher).keepIn(args.locationsFile, () => args.store.list().map((t) => t.sessionUuid));
  try {
    await new Promise((resolve) => setImmediate(resolve)); // let the server finish mounting first
    await locationIndexFor(args.watcher).locate(args.store.list().map((t) => t.sessionUuid));
    const { storeDirty } = await deriveInboxFromJsonl(args);
    if (storeDirty) await args.store.persist();
  } catch (err) {
    console.warn(JSON.stringify({ level: "warn", message: "inbox prime failed", error: String(err).slice(0, 200) }));
  }
}
