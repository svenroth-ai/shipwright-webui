/*
 * chat-live-record.ts — what a restart must know about the chats (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-1): the
 * chats with a running Claude process, and those whose process ended by itself while Remote Control was wanted (wish, permission mode, model, pid and start time of the child), every chat's own Remote
 * Control choice, whether a turn was running (and when it was continued without the user), when the server was last known alive, and the times of the last reconnect rounds. Task ids and these values
 * only. Written on state changes, never at shutdown, so a killed server leaves the truth behind.
 *
 * The wanted state is held in memory and written WHOLE each time (locked, temp file and rename, DO-NOT #6), so a later write
 * repairs a failed one. It lives in the Command Center's own data folder, one file per server port. A failed write is logged
 * and never blocks a chat: it stays marked and is tried again with a growing delay, and once more by `flush`. While held (before the server
 * listens) nothing is written. A missing file reads as empty; one that is foreign-shaped or stays locked reads as empty too
 * and is moved aside (`.unreadable`, one copy) before the first write.
 */
import { readFileSync, renameSync } from "node:fs";
import path from "node:path";

import { updateJson, type Lock } from "../core/reminder-mail/json-store.js";
import { continueTimes } from "./chat-continue-limit.js";

export interface LiveChat {
  /** Remote Control is wanted: the chat's own choice if it made one, else the setting. */
  wish: boolean;
  /** As recorded; validated where it is used. */
  mode: string | null;
  model: string | null;
  pid: number | null;
  /** The child's process start time (core/process-start-time.ts). */
  procStart: string | null;
  /** When this chat was last known to have a process: each entry ages on its own (R-2a). */
  aliveAt: number;
  /** How often in a row its process ended by itself with no message of the user in between; 0 when a file holds none. */
  exits: number;
  /** A turn was running (set at the CLI's start line); absent: none. */
  turn?: boolean;
  /** The times of the automatic continues since the last real message of the user (chat-continue-limit.ts); absent: none. */
  continuedAt?: number[];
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
const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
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
    const aliveAt = typeof v.aliveAt === "number" ? v.aliveAt : out.aliveAt;
    const times = continueTimes(v.continuedAt, v.continued, aliveAt);
    out.chats[id] = { wish: v.wish, mode: text(v.mode), model: text(v.model), pid: typeof v.pid === "number" ? v.pid : null, procStart: text(v.procStart), aliveAt, exits: count(v.exits), ...(v.turn === true ? { turn: true } : {}), ...(times.length > 0 ? { continuedAt: times } : {}) };
  }
  return out;
}

/** A scanner or an indexer holds the file for a moment. */
const LOCKED = new Set(["EBUSY", "EPERM", "EACCES"]);
const READ_TRIES = 5;
const RETRY_CAP_MS = 5 * 60_000;

export interface RecordOptions {
  now?: () => number;
  lock?: Lock;
  read?: (file: string) => string;
  readRetryMs?: number;
  /** How long after the first failed write it is tried again; doubled after each further one. */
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
  readonly now: () => number;
  /** A file is there and is not a record: it was read as empty. */
  readonly unreadable: boolean;
  private aside: boolean;
  private held = false;
  /** The file is behind the state: a write failed, or was held back. */
  private dirty = false;
  private stopped = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private failedAs: string | null = null;
  /** The chats that have a process now; their entries are stamped by every write. */
  private running: () => Iterable<string> = () => [];

  constructor(private readonly file: string, private readonly opts: RecordOptions = {}) {
    this.now = opts.now ?? Date.now;
    const boot = load(file, opts.read ?? ((f) => readFileSync(f, "utf-8")), opts.readRetryMs ?? 50);
    this.unreadable = boot.unreadable;
    this.aside = boot.foreign;
    this.state = normalize(boot.raw);
  }

  trackRunning(running: () => Iterable<string>): void {
    this.running = running;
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

  /** A chat that got a process. */
  put(taskId: string, chat: Omit<LiveChat, "aliveAt">): void {
    this.change((s) => { s.chats[taskId] = { ...chat, aliveAt: this.now() }; });
  }

  /** Only for a recorded chat. */
  patch(taskId: string, part: Partial<LiveChat>): void {
    this.change((s) => { if (s.chats[taskId]) Object.assign(s.chats[taskId], part); });
  }

  /** True when there was an entry to remove. */
  remove(taskId: string): boolean {
    const had = this.state.chats[taskId] !== undefined;
    this.change((s) => { delete s.chats[taskId]; });
    return had;
  }

  /** The process ended by itself and the chat keeps its place: no pid, one end more, known alive until now. */
  rest(taskId: string): void {
    this.change((s) => {
      const chat = s.chats[taskId];
      if (chat) Object.assign(chat, { pid: null, procStart: null, turn: undefined, exits: chat.exits + 1, aliveAt: this.now() });
    });
  }

  exitsOf(taskId: string): number {
    return this.state.chats[taskId]?.exits ?? 0;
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

  /** Settles when every write queued so far is done (or has failed); one that failed is tried once more. True: on disk. */
  async flush(): Promise<boolean> {
    await this.tail;
    if (this.dirty && !this.held) {
      this.write();
      await this.tail;
    }
    return !this.dirty;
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
      await updateJson(this.file, normalize, () => this.stamped(), this.opts.lock);
      this.wrote();
    }).catch((err: unknown) => this.failed((err as NodeJS.ErrnoException).code ?? "error"));
  }

  private stamped(): LiveState {
    const now = this.now();
    for (const id of this.running()) { const chat = this.state.chats[id]; if (chat) chat.aliveAt = now; }
    return { ...this.snapshot(), aliveAt: now };
  }

  private wrote(): void {
    this.dirty = false;
    if (this.failures > 0) console.log("[chat] the record of running chats is being written again");
    this.failures = 0;
    this.failedAs = null;
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  /** One line for the first failure and one for each new code; the code only, a message can hold a path. */
  private failed(code: string): void {
    this.dirty = true;
    this.failures++;
    if (code !== this.failedAs) console.warn(`[chat] the record of running chats could not be written (${code})`);
    this.failedAs = code;
    this.retryLater();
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
    }, Math.min((this.opts.retryMs ?? 5_000) * 2 ** (this.failures - 1), RETRY_CAP_MS));
    this.retry.unref?.();
  }
}
