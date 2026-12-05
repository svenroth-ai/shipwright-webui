/*
 * answer-items.ts — the durable record of which approved Leadwright items the answer route has used
 * (wake-session WU 5, FR-01.79; brief 6 "Executing state and receipt").
 *
 * `<dataDir>/assistant-answer-items.jsonl`, append-only, one JSON object per line, written by the WebUI server only.
 * An approved `watcher_answer` item may be sent once. The route writes `writing` BEFORE it writes into the terminal and
 * `written` after, so an answer is written at most once, also across a WebUI restart:
 *   - `written`: the answer went into the terminal; a replay answers `already_sent` with the stored original result;
 *   - `writing` and no `written` (the server died between the two, or the write failed): a replay answers
 *     `send_indeterminate` and writes nothing, because nobody can tell whether the text reached the terminal;
 *   - `released`: the route stored `writing` and then found it could not write after all (the audit line failed), so
 *     the item is unused again.
 * The state of an item is its LAST line. A line that cannot be parsed is skipped (a torn last line must not shut the
 * route for good); the next append starts a fresh line.
 *
 * Pruning: once Leadwright has marked an item done the id is no longer asked for. `prune` drops the lines of ids the
 * caller no longer needs; nothing calls it automatically yet (the file grows by two short lines per approved answer,
 * and at most three answers per session per hour pass the route's brakes).
 */
import { closeSync, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";

export const ANSWER_ITEMS_FILE = "assistant-answer-items.jsonl";

/** What a repeated post of a written item answers: the original success body, less the `result` word. */
export interface StoredResult {
  taskId: string;
  assistant: string;
  turnRef: string;
  kind: "menu" | "text";
  option: number | null;
  writtenHash: string;
  landed: boolean | null;
  at: string;
}

/** `answerSha256` is the sha256 of the answer text the claim was made for: a replay with another text is not the same send. */
export type ItemUse =
  | { state: "writing"; taskId: string; assistant: string; turnRef: string; at: string; answerSha256?: string }
  | { state: "written"; taskId: string; assistant: string; turnRef: string; at: string; result: StoredResult; answerSha256?: string };

interface Line {
  v: 1;
  event: "writing" | "written" | "released";
  itemId: string;
  at: string;
  taskId?: string;
  assistant?: string;
  turnRef?: string;
  answerSha256?: string;
  result?: StoredResult;
}

export interface AnswerItemStore {
  /** The use of an item id: null when never used (or released). Throws when the file exists but cannot be read. */
  get(itemId: string): ItemUse | null;
  /** Stores `writing`. Throws when the line cannot be written: the caller then writes nothing. */
  markWriting(itemId: string, target: { taskId: string; assistant: string; turnRef: string; answerSha256?: string }, at: string): void;
  /** Stores `written` with the original result (a second line for a menu answer updates `landed`). */
  markWritten(itemId: string, result: StoredResult): void;
  /** Gives a `writing` mark back (nothing was written). */
  release(itemId: string, at: string): void;
  /** Drops every line of an item id for which `keep` is false. */
  prune(keep: (itemId: string) => boolean): void;
}

function parseLines(raw: string): Line[] {
  const out: Line[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const v = JSON.parse(line) as Line;
      if (v && typeof v.itemId === "string" && (v.event === "writing" || v.event === "written" || v.event === "released")) out.push(v);
    } catch {
      console.warn("[assistant-answer] skipped an unreadable item line");
    }
  }
  return out;
}

function useOf(lines: readonly Line[], itemId: string): ItemUse | null {
  let use: ItemUse | null = null;
  let sha: string | undefined;
  for (const l of lines) {
    if (l.itemId !== itemId) continue;
    if (l.event === "released") use = null;
    else if (l.event === "writing" && l.taskId !== undefined && l.assistant !== undefined && l.turnRef !== undefined) {
      sha = l.answerSha256;
      use = { state: "writing", taskId: l.taskId, assistant: l.assistant, turnRef: l.turnRef, at: l.at, answerSha256: sha };
    } else if (l.event === "written" && l.result !== undefined) use = { state: "written", taskId: l.result.taskId, assistant: l.result.assistant, turnRef: l.result.turnRef, at: l.at, result: l.result, answerSha256: l.answerSha256 ?? sha };
  }
  return use;
}

/** True when the file exists, is non-empty and its last byte is not a newline. Throws on any error but ENOENT. */
function endsMidLine(file: string): boolean {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
  try {
    const size = fstatSync(fd).size;
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally {
    closeSync(fd);
  }
}

export function fileAnswerItems(dataDir: string): AnswerItemStore {
  const file = path.join(dataDir, ANSWER_ITEMS_FILE);
  const read = (): Line[] => {
    try {
      return parseLines(readFileSync(file, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  };
  const append = (line: Line): void => {
    mkdirSync(dataDir, { recursive: true });
    const lead = endsMidLine(file) ? "\n" : "";
    // fsync: a `writing` line lost to an OS crash would free an item whose text may already be typed.
    const fd = openSync(file, "a", 0o600);
    try {
      const data = Buffer.from(`${lead}${JSON.stringify(line)}\n`, "utf8");
      if (writeSync(fd, data) !== data.length) throw new Error("short write");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  return {
    get: (itemId) => useOf(read(), itemId),
    markWriting: (itemId, target, at) => append({ v: 1, event: "writing", itemId, at, ...target }),
    markWritten: (itemId, result) => append({ v: 1, event: "written", itemId, at: result.at, result, answerSha256: useOf(read(), itemId)?.answerSha256 }),
    release: (itemId, at) => append({ v: 1, event: "released", itemId, at }),
    prune(keep) {
      const kept = read().filter((l) => keep(l.itemId));
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, kept.map((l) => `${JSON.stringify(l)}\n`).join(""), { encoding: "utf8", mode: 0o600 });
      renameSync(tmp, file);
    },
  };
}
