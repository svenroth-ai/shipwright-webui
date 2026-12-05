/*
 * answer-types.ts - the request shape and parser of POST /api/external/tasks/:id/answer, and the route's internal
 * decision types (split out of answer-route.ts, which stays under the size limit).
 */
import { ASSISTANT_ID_RE } from "../assistant-start/launch-spec-check.js";
import type { AnswerRefusal } from "./answer-reasons.js";
import type { AnswerBytes } from "./answer-text.js";
import type { SentRecord } from "./answer-audit.js";

export const MAX_BODY_CHARS = 64 * 1024;
const TURN_REF_RE = /^[A-Za-z0-9_-]{1,128}$/;
/** Leadwright's record key pattern (an item id). */
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const INDETERMINATE_MESSAGE = "an earlier send of this item was started and never finished; it may or may not have reached the terminal, and nothing is written again";

export interface AnswerRequest {
  assistant: string;
  turnRef: string;
  answer: string;
  /** The approved `watcher_answer` item this answer is for; required for a watcher in stage proposes. */
  itemId?: string;
}

export function parseRequest(raw: string): AnswerRequest | string {
  if (raw.length > MAX_BODY_CHARS) return "body too large";
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "body is not JSON";
  }
  const b = v as Partial<Record<keyof AnswerRequest, unknown>> | null;
  if (typeof b !== "object" || b === null || Array.isArray(b)) return "body is not an object";
  if (typeof b.assistant !== "string" || !ASSISTANT_ID_RE.test(b.assistant)) return "assistant";
  if (typeof b.turnRef !== "string" || !TURN_REF_RE.test(b.turnRef)) return "turnRef";
  if (typeof b.answer !== "string") return "answer";
  if (b.itemId !== undefined && (typeof b.itemId !== "string" || !ITEM_ID_RE.test(b.itemId))) return "itemId";
  return { assistant: b.assistant, turnRef: b.turnRef, answer: b.answer, ...(b.itemId === undefined ? {} : { itemId: b.itemId }) };
}

export type Decision = { ok: true; bytes: AnswerBytes; record: SentRecord; menuToolUseId: string | null; written: Promise<Error | undefined>; abort: { on: boolean } } | { ok: false; reason: AnswerRefusal } | { ok: false; audit: true } | { ok: false; writeFailed: true } | { ok: false; gateFail: { body: Record<string, string>; status: 404 | 503 } };
export type Gate = { ok: false; status: 404 | 503; body: Record<string, string> } | { ok: false; reason: AnswerRefusal } | { ok: true; name: string };
