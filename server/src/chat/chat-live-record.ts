/*
 * chat-live-record.ts — what a restart must know about the chats (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-1): the
 * chats with a running Claude process (wish, permission mode, model, pid and start time of the child), every chat's own Remote
 * Control choice, when the server was last known alive, and the times of the last reconnect rounds. Task ids and these values
 * only. Written on state changes, never at shutdown, so a killed server leaves the truth behind.
 *
 * The wanted state is held in memory and written WHOLE each time (locked, temp file and rename, DO-NOT #6), so a later write
 * repairs a failed one. It lives in the Command Center's own data folder, one file per server port. A failed write is logged
 * and never blocks a chat. A missing, unreadable or foreign-shaped file reads as empty.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { readJson, updateJson, type Lock } from "../core/reminder-mail/json-store.js";

export interface LiveChat {
  /** Remote Control is wanted: the chat's own choice if it made one, else the setting. */
  wish: boolean;
  /** As recorded; validated where it is used. */
  mode: string | null;
  model: string | null;
  pid: number | null;
  /** The child's process start time (core/process-start-time.ts). */
  procStart: string | null;
}

export interface LiveState {
  schemaVersion: 1;
  aliveAt: number;
  /** When the automatic reconnect ran. */
  rounds: number[];
  /** Only chats that made a choice of their own. */
  choices: Record<string, boolean>;
  chats: Record<string, LiveChat>;
}

export const liveRecordFile = (registryDir: string, port: number): string => path.join(registryDir, `chat-live-${port}.json`);

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const empty = (): LiveState => ({ schemaVersion: 1, aliveAt: 0, rounds: [], choices: {}, chats: {} });
const isLiveFile = (raw: unknown): raw is Record<string, unknown> => isMap(raw) && raw.schemaVersion === 1 && isMap(raw.chats);

function normalize(raw: unknown): LiveState {
  const out = empty();
  if (!isLiveFile(raw)) return out;
  if (typeof raw.aliveAt === "number") out.aliveAt = raw.aliveAt;
  if (Array.isArray(raw.rounds)) out.rounds = raw.rounds.filter((t): t is number => typeof t === "number");
  if (isMap(raw.choices)) for (const [id, v] of Object.entries(raw.choices)) if (typeof v === "boolean") out.choices[id] = v;
  for (const [id, v] of Object.entries(raw.chats as Record<string, unknown>)) {
    if (!isMap(v) || typeof v.wish !== "boolean") continue;
    out.chats[id] = { wish: v.wish, mode: text(v.mode), model: text(v.model), pid: typeof v.pid === "number" ? v.pid : null, procStart: text(v.procStart) };
  }
  return out;
}

export class ChatLiveRecord {
  private tail: Promise<void> = Promise.resolve();
  private readonly state: LiveState;
  private readonly now: () => number;
  /** A file is there and is not a record: it was read as empty. */
  readonly unreadable: boolean;

  constructor(private readonly file: string, private readonly opts: { now?: () => number; lock?: Lock } = {}) {
    this.now = opts.now ?? Date.now;
    this.unreadable = existsSync(file) && !readJson(file, isLiveFile);
    this.state = readJson(file, normalize);
  }

  snapshot(): LiveState {
    return structuredClone(this.state);
  }

  put(taskId: string, chat: LiveChat): void {
    this.change((s) => { s.chats[taskId] = { ...chat }; });
  }

  /** Only for a recorded chat. */
  patch(taskId: string, part: Partial<LiveChat>): void {
    this.change((s) => { if (s.chats[taskId]) Object.assign(s.chats[taskId], part); });
  }

  remove(taskId: string): void {
    this.change((s) => { delete s.chats[taskId]; });
  }

  setChoices(choices: Record<string, boolean>): void {
    this.change((s) => { s.choices = { ...choices }; });
  }

  setRounds(rounds: number[]): void {
    this.change((s) => { s.rounds = [...rounds]; });
  }

  /** The server is alive: written even when nothing else changed. */
  touch(): void {
    this.write();
  }

  /** Settles when every write queued so far is done (or has failed). */
  flush(): Promise<void> {
    return this.tail;
  }

  private change(fn: (s: LiveState) => void): void {
    const was = JSON.stringify(this.state);
    fn(this.state);
    if (JSON.stringify(this.state) !== was) this.write();
  }

  private write(): void {
    this.tail = this.tail.then(async () => {
      await updateJson(this.file, normalize, () => ({ ...this.snapshot(), aliveAt: this.now() }), this.opts.lock);
    }).catch((err: unknown) => {
      console.warn(`[chat] the record of running chats could not be written (${(err as NodeJS.ErrnoException).code ?? "error"})`); // no message: it can hold a path
    });
  }
}
