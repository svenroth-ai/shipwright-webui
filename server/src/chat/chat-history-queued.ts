/*
 * chat-history-queued.ts — a message Claude picked up in the MIDDLE of a turn (FR-01.86, T-16). Claude Code writes it
 * as an `attachment` of type `queued_command`, not as a `user` line. Hand-backs of agents and task notifications use
 * the same type, so the entry is shown only when it positively reads as typed by the user; otherwise it is left out.
 * An explicit human origin is authoritative; the leading texts below decide only when there is no origin.
 */
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** Leading texts of what other sessions, agents and background tasks deliver (client/src/external/parsers/handback.ts). */
const NOT_TYPED = ["<agent-message", "<cross-session-message", "<task-notification>", "Another Claude session sent a message", "[Subagent hand-back]", "The coordinator sent a message"];

/** True when the text opens like something no user typed: what another session, an agent or a background task delivers. */
export const opensAsDelivery = (text: string): boolean => NOT_TYPED.some((start) => text.trimStart().startsWith(start));

/** True when the attachment itself names a human as its origin. */
export const saysHuman = (attachment: unknown): boolean => isRec(attachment) && isRec(attachment.origin) && attachment.origin.kind === "human";

/** The prompt as the content of a user line (a string, or text and image blocks), or null when it is not the user's own message. */
export function queuedUserContent(attachment: unknown): string | unknown[] | null {
  if (!isRec(attachment) || attachment.type !== "queued_command" || attachment.commandMode !== "prompt" || attachment.isMeta === true) return null;
  const origin = isRec(attachment.origin) ? attachment.origin.kind : undefined;
  if (origin !== undefined && origin !== "human") return null;
  if (origin !== "human" && attachment.rowSource !== "local") return null; // cannot be told: not shown
  const prompt = attachment.prompt;
  if (typeof prompt !== "string" && !Array.isArray(prompt)) return null;
  const lead = typeof prompt === "string" ? prompt : prompt.map((b) => (isRec(b) && typeof b.text === "string" ? b.text : "")).join("\n");
  if (saysHuman(attachment)) return prompt;
  return opensAsDelivery(lead) ? null : prompt;
}
