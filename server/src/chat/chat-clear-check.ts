/*
 * chat-clear-check.ts — the one command a chat refuses (FR-01.86, unit 3b, E-8).
 *
 * `/clear` (and its aliases) makes the CLI start a NEW session id, which would cut the task off
 * from its history (architecture rule 2). The check is purely static, on the text: the first token,
 * after leading white space, compared case-insensitively. It runs before any process is ensured.
 */
import { CLEAR_NAMES } from "./chat-commands.js";
import { ChatRefusal } from "./chat-types.js";

export const CLEAR_REFUSAL_TEXT = "Clearing the conversation would detach this task from its history, so the chat does not send it. Start a new task to begin again.";

export function isClearCommand(text: string, names: readonly string[] = CLEAR_NAMES): boolean {
  const first = text.trimStart().split(/\s/, 1)[0] ?? "";
  if (!first.startsWith("/")) return false;
  const name = first.slice(1).toLowerCase();
  return names.includes(name) || CLEAR_NAMES.includes(name);
}

/** Throws `session_clear_refused` for a message that clears the conversation. */
export function assertNotClear(text: string, names?: readonly string[]): void {
  if (isClearCommand(text, names)) throw new ChatRefusal("session_clear_refused", CLEAR_REFUSAL_TEXT);
}
