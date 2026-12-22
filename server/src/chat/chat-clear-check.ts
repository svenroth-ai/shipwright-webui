/*
 * chat-clear-check.ts — the commands a chat refuses (FR-01.86, unit 3b E-8; unit 3a E-6, R-12).
 *
 * `/clear` (and its aliases) makes the CLI start a NEW session id, which would cut the task off
 * from its history (architecture rule 2). `/usage-credits` opens a browser window on the computer that
 * runs the CLI. Both checks are purely static, on the text: the first token, after leading white space,
 * compared case-insensitively. They run before any process is ensured, behind the one function the
 * three call sites already use.
 */
import { CLEAR_NAMES, CREDITS_ALIAS_PREFIX, CREDITS_NAME } from "./chat-commands.js";
import { ChatRefusal } from "./chat-types.js";

export const CLEAR_REFUSAL_TEXT = "Clearing the conversation would detach this task from its history, so the chat does not send it. Start a new task to begin again.";
export const CREDITS_REFUSAL_TEXT = "That command opens a browser window on the computer that runs the Command Center, so the chat does not send it. Open the usage page yourself.";

const commandName = (text: string): string | null => {
  const first = text.trimStart().split(/\s/, 1)[0] ?? "";
  return first.startsWith("/") ? first.slice(1).toLowerCase() : null;
};

export function isClearCommand(text: string, names: readonly string[] = CLEAR_NAMES): boolean {
  const name = commandName(text);
  return name !== null && (names.includes(name) || CLEAR_NAMES.includes(name));
}

/** `/usage-credits` or an alias Claude reported for it (carried in `names` behind CREDITS_ALIAS_PREFIX). */
export function isCreditsCommand(text: string, names: readonly string[] = []): boolean {
  const name = commandName(text);
  return name !== null && (name === CREDITS_NAME || names.includes(CREDITS_ALIAS_PREFIX + name));
}

/** Throws `session_clear_refused` for a message that clears the conversation, `usage_credits_refused` for the credits page. */
export function assertNotClear(text: string, names?: readonly string[]): void {
  if (isClearCommand(text, names)) throw new ChatRefusal("session_clear_refused", CLEAR_REFUSAL_TEXT);
  if (isCreditsCommand(text, names)) throw new ChatRefusal("usage_credits_refused", CREDITS_REFUSAL_TEXT);
}
