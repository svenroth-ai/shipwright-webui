/*
 * chat-live-record.ts — the durable record of the chats that have a running Claude process (FR-01.86,
 * iterate-2026-12-22-chat-stays-reachable, R-1). It is written on state changes, never at shutdown, so a killed
 * server leaves the truth behind: what is left at start is what ran when the server went away.
 *
 * It lives in the Command Center's own data folder, one file per server port (two servers on one data folder
 * must not start each other's chats). Writes are a locked read-modify-write with temp file and rename
 * (DO-NOT #6), queued in order; a failed one is logged and never blocks a chat. A missing, unreadable or
 * foreign-shaped file reads as empty. It holds task ids and two flags, nothing else.
 */
import path from "node:path";

import { readJson, updateJson } from "../core/reminder-mail/json-store.js";

export interface LiveWish {
  /** Remote Control is wanted: the chat's own choice if it made one, else the setting. */
  wish: boolean;
  /** The chat's own choice, or null when it follows the setting. */
  own: boolean | null;
}

interface LiveFile { schemaVersion: 1; chats: Record<string, LiveWish> }

export const liveRecordFile = (registryDir: string, port: number): string => path.join(registryDir, `chat-live-${port}.json`);

function normalize(raw: unknown): LiveFile {
  const out: LiveFile = { schemaVersion: 1, chats: {} };
  const file = raw as Partial<LiveFile> | null | undefined;
  if (!file || file.schemaVersion !== 1 || typeof file.chats !== "object" || file.chats === null || Array.isArray(file.chats)) return out;
  for (const [taskId, v] of Object.entries(file.chats)) {
    const w = v as Partial<LiveWish> | null;
    if (w && typeof w.wish === "boolean" && (w.own === null || typeof w.own === "boolean")) out.chats[taskId] = { wish: w.wish, own: w.own };
  }
  return out;
}

export class ChatLiveRecord {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  readAll(): Map<string, LiveWish> {
    return new Map(Object.entries(readJson(this.file, normalize).chats));
  }

  add(taskId: string, w: LiveWish): void {
    this.change((chats) => { chats[taskId] = { wish: w.wish, own: w.own }; });
  }

  /** Only for a recorded chat. */
  setWish(taskId: string, w: LiveWish): void {
    this.change((chats) => { if (taskId in chats) chats[taskId] = { wish: w.wish, own: w.own }; }, taskId);
  }

  remove(taskId: string): void {
    this.change((chats) => { delete chats[taskId]; }, taskId);
  }

  /** Settles when every change queued so far is on disk (or has failed). */
  flush(): Promise<void> {
    return this.tail;
  }

  /** `onlyIfRecorded`: no lock and no write for a task the file does not hold. */
  private change(fn: (chats: Record<string, LiveWish>) => void, onlyIfRecorded?: string): void {
    this.tail = this.tail.then(async () => {
      if (onlyIfRecorded !== undefined && !this.readAll().has(onlyIfRecorded)) return;
      await updateJson(this.file, normalize, (cur) => { fn(cur.chats); });
    }).catch((err: unknown) => {
      console.warn(`[chat] the record of running chats could not be written: ${String((err as Error).message ?? err).slice(0, 200)}`);
    });
  }
}
