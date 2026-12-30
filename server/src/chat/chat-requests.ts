/*
 * chat-requests.ts — answering the CLI's requests (FR-01.86, AC-4, AC-5, E-10).
 *
 * A request (permission, question, plan) becomes an item whose id is the CLI's
 * request id behind a prefix, so it can never collide with a tool_use id or a
 * message id and be swallowed as a duplicate. The client answers with the item
 * id it was given; the stdin line carries the CLI's own request id.
 */
import { CHAT_LIMITS, clip } from "./chat-limits.js";
import { encodeAllow, encodeDeny } from "./chat-protocol.js";
import type { ChatSession } from "./chat-session.js";
import { ChatRefusal, type ChatItem } from "./chat-types.js";

export const REQ_PREFIX = "req:";
const KEEP_PLANNING = "The user wants to keep planning. Do not start implementing yet.";
const DENIED = "The user denied this tool call.";

type Kind<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;
const rawId = (id: string): string => (id.startsWith(REQ_PREFIX) ? id.slice(REQ_PREFIX.length) : id);

/** An item of the matching kind that is still pending; first answer wins (E-10). */
function pendingOf<K extends "permission" | "question" | "plan">(s: ChatSession, id: string, kind: K): Kind<K> {
  if (s.isEnded) throw new ChatRefusal("session_ended");
  const item = s.getItem(id);
  if (!item || item.kind !== kind) throw new ChatRefusal("unknown_item");
  if ((item as { state: string }).state !== "pending") throw new ChatRefusal("already_decided");
  return item as Kind<K>;
}

export function decidePermission(s: ChatSession, id: string, decision: "allow" | "deny", message?: string, remember = false): string {
  const item = pendingOf(s, id, "permission");
  const { input, suggestions } = item; // copies first: the patch below can trigger the eviction pass that stubs this very item
  if (decision === "deny") {
    const msg = message?.trim() || DENIED;
    s.tools.denied(id, item.toolName);
    s.patch(id, { state: "denied", message: msg });
    return encodeDeny(rawId(id), msg);
  }
  s.patch(id, { state: "allowed" });
  return encodeAllow(rawId(id), input, remember ? suggestions : undefined);
}

export function answerQuestion(s: ChatSession, id: string, answers: Record<string, string>): string {
  const item = pendingOf(s, id, "question");
  const questions = item.questions;
  const known = new Set(questions.map((q) => q.question));
  const clean: Record<string, string> = {};
  for (const [q, a] of Object.entries(answers)) if (known.has(q) && typeof a === "string") clean[q] = clip(a, CHAT_LIMITS.textChars);
  if (Object.keys(clean).length === 0) throw new ChatRefusal("invalid_frame", "the answer names none of the questions");
  s.patch(id, { state: "answered", answers: clean });
  return encodeAllow(rawId(id), { questions, answers: clean });
}

export function decidePlan(s: ChatSession, id: string, approve: boolean): string {
  const item = pendingOf(s, id, "plan");
  const { input } = item;
  s.patch(id, { state: approve ? "approved" : "rejected" });
  return approve ? encodeAllow(rawId(id), input) : encodeDeny(rawId(id), KEEP_PLANNING);
}
