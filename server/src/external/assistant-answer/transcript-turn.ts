/*
 * transcript-turn.ts — where a watched session's conversation stands, read
 * from its Claude Code transcript (`~/.claude/projects/<cwd>/<uuid>.jsonl`)
 * for the answer route (assistant-sessions WU 11, brief 4a).
 *
 * Synchronous on purpose: the route's last check of the turn runs in the
 * same synchronous block as the pty write, so nothing can land between the
 * check and the write. Only the tail of the file is read (64 KiB, doubling
 * up to 8 MiB until one whole conversation entry is in it).
 *
 * The turn reference (the contract's `turnRef`, published in
 * contracts/answer.contract.json): the `uuid` of the LAST entry of type
 * `user` or `assistant` (not a sidechain entry). Other lines (system notes,
 * snapshots, summaries, hook progress) never move the turn. When that entry
 * is an assistant message holding an AskUserQuestion `tool_use`, the
 * question is pending and its `tool_use` id is also accepted as the turn
 * reference.
 *
 * A last line without its line end is a write in progress: reported as
 * `partial_line`, and the route refuses (the turn is moving).
 *
 * `toolPending`: the last turn entry is an assistant message calling a tool
 * other than AskUserQuestion. Its result would be a later user entry, so the
 * tool still runs or waits for the operator's permission: a transcript-side
 * guard that does not depend on how fresh the screen mirror is. `lastType`
 * "user" (a tool_result or a just-sent prompt) means the model is still
 * working: free text waits for its reply (not_waiting).
 */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";

export interface QuestionSpec {
  /** The question text, as the picker shows it. */
  question: string;
  multiSelect: boolean;
  /** Option labels, in menu order (option n = index n-1). */
  options: string[];
}

export interface PendingQuestion {
  toolUseId: string;
  questions: QuestionSpec[];
}

export type TurnRead =
  | { ok: true; lastRef: string; lastType: "user" | "assistant"; pending: PendingQuestion | null; toolPending: boolean }
  | { ok: false; reason: "unreadable" | "empty" | "partial_line" | "no_turn" | "too_large" };

export interface TranscriptFs {
  openSync: (p: string, flags: string) => number;
  fstatSync: (fd: number) => { size: number };
  readSync: (fd: number, buf: Buffer, offset: number, length: number, position: number) => number;
  closeSync: (fd: number) => void;
}

const REAL_FS: TranscriptFs = { openSync, fstatSync, readSync, closeSync };
const TAIL_START = 64 * 1024;
export const TAIL_MAX = 8 * 1024 * 1024;
const ANSWER_SCAN_BYTES = 1024 * 1024;

interface Tail {
  text: string;
  fromStart: boolean;
  size: number;
}

function readTail(file: string, bytes: number, fs: TranscriptFs): Tail | null {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, bytes);
    const buf = Buffer.alloc(n);
    let got = 0;
    while (got < n) {
      const r = fs.readSync(fd, buf, got, n - got, size - n + got);
      if (r <= 0) break;
      got += r;
    }
    return { text: buf.subarray(0, got).toString("utf8"), fromStart: n === size, size };
  } catch {
    return null;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* a failed close never changes the answer */
    }
  }
}

function parse(line: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(line) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isTurnEntry = (e: Record<string, unknown>): boolean =>
  (e.type === "user" || e.type === "assistant") && typeof e.uuid === "string" && e.isSidechain !== true;

function contentOf(e: Record<string, unknown>): unknown[] {
  const msg = e.message as { content?: unknown } | undefined;
  return Array.isArray(msg?.content) ? msg.content : [];
}

function pendingQuestionOf(e: Record<string, unknown>): PendingQuestion | null {
  if (e.type !== "assistant") return null;
  for (const block of contentOf(e)) {
    const b = block as { type?: unknown; name?: unknown; id?: unknown; input?: { questions?: unknown } };
    if (b?.type !== "tool_use" || b.name !== "AskUserQuestion" || typeof b.id !== "string") continue;
    const raw = Array.isArray(b.input?.questions) ? b.input.questions : [];
    const questions: QuestionSpec[] = raw.map((q: unknown) => {
      const qq = q as { question?: unknown; multiSelect?: unknown; options?: unknown };
      const options = Array.isArray(qq?.options) ? qq.options.map((o: unknown) => String((o as { label?: unknown })?.label ?? "")) : [];
      return { question: typeof qq?.question === "string" ? qq.question : "", multiSelect: qq?.multiSelect === true, options };
    });
    return { toolUseId: b.id, questions };
  }
  return null;
}

function toolPendingOf(e: Record<string, unknown>): boolean {
  if (e.type !== "assistant") return false;
  return contentOf(e).some((b) => (b as { type?: unknown })?.type === "tool_use" && (b as { name?: unknown }).name !== "AskUserQuestion");
}

/** Lines of the tail that are whole (the first is dropped when the tail starts mid-file). */
function wholeLines(tail: Tail): string[] {
  const lines = tail.text.split("\n");
  lines.pop(); // the empty rest after the final line end (the caller checked it ends with one)
  if (!tail.fromStart) lines.shift();
  return lines;
}

/** Where the conversation stands now. Never throws. */
export function readTurn(file: string, fs: TranscriptFs = REAL_FS): TurnRead {
  for (let bytes = TAIL_START; ; bytes *= 2) {
    const tail = readTail(file, bytes, fs);
    if (tail === null) return { ok: false, reason: "unreadable" };
    if (tail.size === 0) return { ok: false, reason: "empty" };
    if (!tail.text.endsWith("\n")) return { ok: false, reason: "partial_line" };
    const lines = wholeLines(tail);
    for (let i = lines.length - 1; i >= 0; i--) {
      const e = parse(lines[i]);
      if (e === null || !isTurnEntry(e)) continue;
      return { ok: true, lastRef: e.uuid as string, lastType: e.type as "user" | "assistant", pending: pendingQuestionOf(e), toolPending: toolPendingOf(e) };
    }
    if (tail.fromStart) return { ok: false, reason: "no_turn" };
    if (bytes >= TAIL_MAX) return { ok: false, reason: "too_large" };
  }
}

/** The daemon's turn reference still names where the conversation stands. */
export function turnMatches(turn: Extract<TurnRead, { ok: true }>, turnRef: string): boolean {
  return turn.lastRef === turnRef || (turn.pending !== null && turn.pending.toolUseId === turnRef);
}

/** Every name of this turn (its uuid, and a pending question's tool_use id): the per-turn brake keys on all of them. */
export function turnKeys(turn: Extract<TurnRead, { ok: true }>): string[] {
  return turn.pending === null ? [turn.lastRef] : [turn.lastRef, turn.pending.toolUseId];
}

/** The question's answer is in the transcript: a `tool_result` for its `tool_use` id. Never throws. */
export function questionAnswered(file: string, toolUseId: string, fs: TranscriptFs = REAL_FS): boolean {
  const tail = readTail(file, ANSWER_SCAN_BYTES, fs); // the answer lands right after the question: the newest MiB is enough
  if (tail === null) return false;
  const lines = tail.text.split("\n");
  if (!tail.fromStart) lines.shift();
  for (const line of lines) {
    if (!line.includes(toolUseId)) continue;
    const e = parse(line);
    if (e === null || e.type !== "user") continue;
    if (contentOf(e).some((b) => (b as { type?: unknown; tool_use_id?: unknown })?.type === "tool_result" && (b as { tool_use_id?: unknown }).tool_use_id === toolUseId)) return true;
  }
  return false;
}
