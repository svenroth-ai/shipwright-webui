/*
 * answer-audit.ts — the answer route's own audit and its two brakes
 * (assistant-sessions WU 11, brief 4a).
 *
 * `<registryDir>/assistant-answer-audit.jsonl`, append-only, one JSON object
 * per line, written by the WebUI server only:
 *   - `sent`: every answer written into a session (time, task, assistant,
 *     turnRef, kind, writtenHash, a short preview), appended BEFORE the pty
 *     write in the same synchronous block; when the append fails nothing is
 *     written into the session.
 *   - `landed`: after a menu answer, whether its `tool_result` reached the
 *     transcript in time (never retried).
 * Refusals are logged to the server log, not here: this file holds sends
 * only, so a caller that is refused over and over can never push the
 * records the brakes count out of view.
 *
 * Brakes, counted from this file and nothing else (independent of the
 * daemon's own counters in leadwright.json `runtime`, so a daemon bug cannot
 * exceed them): one answer per turnRef, ever; three answers per task's
 * session in any rolling hour. The PTY of a task lives in exactly one WebUI
 * server, so two servers can never answer the same session; within this
 * server the route's per-task lock orders the reads and appends.
 */
import { appendFileSync, closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync } from "node:fs";
import path from "node:path";

export const ANSWER_AUDIT_FILE = "assistant-answer-audit.jsonl";
export const ANSWERS_PER_SESSION_PER_HOUR = 3;
export const HOUR_MS = 60 * 60 * 1000;
/** Characters of a free-text answer kept in the audit (the Mission activity line). */
export const PREVIEW_CHARS = 200;

export interface SentRecord {
  v: 1;
  event: "sent";
  at: string;
  taskId: string;
  sessionUuid: string;
  assistant: string;
  turnRef: string;
  /** Every name of the answered turn (uuid and a pending question's tool_use id); absent on early records. */
  turnKeys?: string[];
  kind: "menu" | "text";
  option?: number;
  label?: string;
  preview?: string;
  writtenHash: string;
}

export interface LandedRecord {
  v: 1;
  event: "landed";
  at: string;
  taskId: string;
  turnRef: string;
  landed: boolean;
}

export type AnswerAuditRecord = SentRecord | LandedRecord;

export interface AnswerAudit {
  /** Every record. Throws when the file exists but cannot be read (the brakes cannot be checked). */
  read(): AnswerAuditRecord[];
  /** Throws when the line cannot be written. */
  append(record: AnswerAuditRecord): void;
}

function parseLines(raw: string): AnswerAuditRecord[] {
  const out: AnswerAuditRecord[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const v = JSON.parse(line) as AnswerAuditRecord;
      if (v && (v.event === "sent" || v.event === "landed") && typeof v.taskId === "string") out.push(v);
    } catch {
      // A torn last line (a crash mid-append) is skipped, not fatal: the route would otherwise stay shut for good.
      console.warn("[assistant-answer] skipped an unreadable audit line");
    }
  }
  return out;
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

export function fileAnswerAudit(dataDir: string): AnswerAudit {
  const file = path.join(dataDir, ANSWER_AUDIT_FILE);
  return {
    read() {
      try {
        return parseLines(readFileSync(file, "utf8"));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw err;
      }
    },
    append(record) {
      mkdirSync(dataDir, { recursive: true });
      // A torn last line (no trailing newline) would swallow this record into one unparseable
      // line and free a brake slot; start a fresh line first.
      const lead = endsMidLine(file) ? "\n" : "";
      appendFileSync(file, `${lead}${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
    },
  };
}

export type BrakeHit = "already_answered" | "session_hourly_limit";

/** Which brake the next answer would hit, or null. `keys`: every name of the turn, so an alias never answers it twice. */
export function brakeHit(records: readonly AnswerAuditRecord[], taskId: string, keys: readonly string[], now: number): BrakeHit | null {
  const sent = records.filter((r): r is SentRecord => r.event === "sent");
  if (sent.some((r) => [r.turnRef, ...(r.turnKeys ?? [])].some((k) => keys.includes(k)))) return "already_answered";
  // An unreadable time counts as recent: a damaged record never frees a slot.
  const recent = sent.filter((r) => r.taskId === taskId && !(now - Date.parse(r.at) >= HOUR_MS));
  return recent.length >= ANSWERS_PER_SESSION_PER_HOUR ? "session_hourly_limit" : null;
}

/** One Mission activity line per sent answer of the task, oldest first, with whether a menu answer landed. */
export interface AnswerLine {
  at: string;
  assistant: string;
  kind: "menu" | "text";
  option: number | null;
  label: string | null;
  preview: string | null;
  writtenHash: string;
  landed: boolean | null;
}

export function answerLinesFor(records: readonly AnswerAuditRecord[], taskId: string): AnswerLine[] {
  const landed = new Map<string, boolean>();
  for (const r of records) if (r.event === "landed" && r.taskId === taskId) landed.set(r.turnRef, r.landed);
  return records
    .filter((r): r is SentRecord => r.event === "sent" && r.taskId === taskId)
    .map((r) => ({
      at: r.at,
      assistant: r.assistant,
      kind: r.kind,
      option: r.option ?? null,
      label: r.label ?? null,
      preview: r.preview ?? null,
      writtenHash: r.writtenHash,
      landed: landed.get(r.turnRef) ?? null, // text: only a failed write records one (false)
    }));
}
