/*
 * sw-waiting.ts — `waiting_messages` of a change's status: the operator's messages no author turn has taken yet.
 * The core's list, by identifier; a message is waiting exactly while its identifier is in it.
 */
import { SW_MESSAGE_KEY } from "./sw-turns.js";

export interface SwWaitingMessage {
  messageId: string;
  /** When `sw` was given it, ms; absent where the record does not say. */
  time?: number;
  /** Absent where this machine has no text. */
  text?: string;
}

/** Undefined: the status says nothing about waiting messages (an older `sw`, or it could not read them). */
export function swWaitingMessages(raw: unknown): SwWaitingMessage[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  return raw.flatMap((value) => {
    const m = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
    const messageId = m.message_id;
    if (typeof messageId !== "string" || !SW_MESSAGE_KEY.test(messageId) || seen.has(messageId)) return [];
    seen.add(messageId);
    const time = typeof m.time === "string" ? Date.parse(m.time) : Number.NaN;
    return [{
      messageId,
      ...(Number.isFinite(time) ? { time } : {}),
      ...(m.available === true && typeof m.text === "string" ? { text: m.text } : {}),
    }];
  });
}
