/*
 * chat-live-record.ts — what a restart must know about the chats (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-1): the
 * chats with a running Claude process (wish, permission mode, model, pid and start time of the child), every chat's own Remote
 * Control choice, when the server was last known alive, and the times of the last reconnect rounds. Task ids and these values
 * only. Written on state changes, never at shutdown, so a killed server leaves the truth behind.
 *
 * The wanted state is held in memory and written WHOLE each time (locked, temp file and rename, DO-NOT #6), so a later write
 * repairs a failed one. It lives in the Command Center's own data folder, one file per server port. A failed write is logged
 * and never blocks a chat: it stays marked and is tried again, and once more by `flush`. While held (before the server
 * listens) nothing is written. A missing file reads as empty; one that is foreign-shaped or stays locked reads as empty too
 * and is moved aside (`.unreadable`, one copy) before the first write.
 */
import { readFileSync, renameSync } from "node:fs";
import path from "node:path";

import { updateJson, type Lock } from "../core/reminder-mail/json-store.js";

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

/** A scanner or an indexer holds the file for a moment. */
const LOCKED = new Set(["EBUSY", "EPERM", "EACCES"]);
const READ_TRIES = 5;

export interface RecordOptions {
  now?: () => number;
  lock?: Lock;
  read?: (file: string) => string;
  readRetryMs?: number;
  /** How long after a failed write it is tried again. */
  retryMs?: number;
}

/** The boot read. `foreign`: there is content this server cannot use, which it must not overwrite. */
function load(file: string, read: (file: string) => string, waitMs: number): { raw: unknown; unreadable: boolean; foreign: boolean } {
  for (let i = 1; ; i++) {
    let text: string;
    try {
      text = read(file);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (code === "ENOENT") return { raw: undefined, unreadable: false, foreign: false };
      if (LOCKED.has(code) && i < READ_TRIES) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs * i); continue; }
      return { raw: undefined, unreadable: true, foreign: true };
    }
    try {
      const raw: unknown = JSON.parse(text);
      if (isLiveFile(raw)) return { raw, unreadable: false, foreign: false };
    } catch { /* not JSON */ }
    return { raw: undefined, unreadable: true, foreign: text.trim() !== "" };
  }
}

export class ChatLiveRecord {
  private tail: Promise<void> = Promise.resolve();
  private readonly state: LiveState;
  private readonly now: () => number;
  /** A file is there and is not a record: it was read as empty. */
  readonly unreadable: boolean;
  private aside: boolean;
  private held = false;
  /** The file is behind the state: a write failed, or was held back. */
  private dirty = false;
  private stopped = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly file: string, private readonly opts: RecordOptions = {}) {
    this.now = opts.now ?? Date.now;
    const boot = load(file, opts.read ?? ((f) => readFileSync(f, "utf-8")), opts.readRetryMs ?? 50);
    this.unreadable = boot.unreadable;
    this.aside = boot.foreign;
    this.state = normalize(boot.raw);
  }

  /** Until `release`, changes stay in memory: a server that does not get its port writes nothing. */
  hold(): void {
    this.held = true;
  }

  release(): void {
    this.held = false;
    if (this.dirty) this.write();
  }

  /** The server is going away: no more tries of its own (`flush` still makes one). */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    this.retry = undefined;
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

  /** Settles when every write queued so far is done (or has failed); one that failed is tried once more. */
  async flush(): Promise<void> {
    await this.tail;
    if (!this.dirty || this.held) return;
    this.write();
    await this.tail;
  }

  private change(fn: (s: LiveState) => void): void {
    const was = JSON.stringify(this.state);
    fn(this.state);
    if (JSON.stringify(this.state) !== was) this.write();
  }

  private write(): void {
    if (this.held) { this.dirty = true; return; }
    this.tail = this.tail.then(async () => {
      if (this.aside) this.moveAside();
      await updateJson(this.file, normalize, () => ({ ...this.snapshot(), aliveAt: this.now() }), this.opts.lock);
      this.dirty = false;
    }).catch((err: unknown) => {
      this.dirty = true;
      console.warn(`[chat] the record of running chats could not be written (${(err as NodeJS.ErrnoException).code ?? "error"})`); // no message: it can hold a path
      this.retryLater();
    });
  }

  private moveAside(): void {
    try {
      renameSync(this.file, `${this.file}.unreadable`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    this.aside = false;
  }

  private retryLater(): void {
    if (this.stopped || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (this.dirty) this.write();
    }, this.opts.retryMs ?? 5_000);
    this.retry.unref?.();
  }
}
