/*
 * answer-item-check.ts — does an `itemId` of the answer request name an answer the OPERATOR approved for exactly this
 * task, turn and text? (wake-session WU 5, FR-01.79; brief 6.) Pure: it reads one item of leadwright.json, nothing else.
 *
 * Contract consumed: Leadwright origin/main 4e1c4b3 (wake-session 5; first taken at e5ea56f, 3B; vendored in server/src/vendor/leadwright/):
 *   - a `watcher_answer` item `{ assistant, ref: <turnRef>, sessionTaskId: <watched task>, state, decidedBy,
 *     answerLength, answerSha256, notice }`; `answerSha256` is the sha256 (hex) of the UTF-8 bytes of the full answer,
 *     `notice: true` marks an item that only tells the operator something;
 *   - `decidedBy` is `you` for the operator's Approve in the Inbox and `operator-turn:<turn>` for the operator's Go in
 *     the session; any other value is an assistant id: an assistant's own approval never sends an answer;
 *   - Leadwright 5 marks an approved item `executing` before it posts, so both `approved` and `executing` pass; an item
 *     it has finished (`done`, `failed`) is refused.
 * Every check below fails closed: a missing field is a refusal.
 */
import { createHash } from "node:crypto";

import type { LeadwrightItem } from "../../core/leadwright-state-items.js";
import type { AnswerRefusal } from "./answer-reasons.js";

/** `you` is Leadwright's operator (`OPERATOR_APPROVER`). */
const OPERATOR_DECIDER = "you";
const OPERATOR_TURN_PREFIX = "operator-turn:";

export const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

export interface ItemTarget {
  assistant: string;
  taskId: string;
  turnRef: string;
  answer: string;
}

/** The refusal for this item and request, or null when the operator approved exactly this answer. */
export function itemRefusal(item: LeadwrightItem | undefined, target: ItemTarget): AnswerRefusal | null {
  if (item === undefined || item.kind !== "watcher_answer" || item.assistant !== target.assistant || item.notice === true) return "item_not_approved";
  if (item.state !== "approved" && item.state !== "executing") return "item_not_approved";
  const by = item.decidedBy;
  if (by !== OPERATOR_DECIDER && !(typeof by === "string" && by.startsWith(OPERATOR_TURN_PREFIX))) return "item_not_approved";
  if (item.sessionTaskId !== target.taskId || item.ref !== target.turnRef) return "item_mismatch";
  if (item.answerSha256 === undefined || item.answerSha256 !== sha256Hex(target.answer)) return "item_text_mismatch";
  if (item.answerLength !== undefined && item.answerLength !== target.answer.length) return "item_text_mismatch";
  return null;
}
