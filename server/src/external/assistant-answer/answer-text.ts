/*
 * answer-text.ts — the bytes the answer route writes into a watched session
 * (assistant-sessions WU 11, brief 4a; spike WU S section 2a, binding).
 *
 * Two shapes, never mixed:
 *   - Free text (the session sits at its prompt, no menu open): the origin
 *     prefix "(from <assistant>) " plus the sanitised text, inside bracketed
 *     paste (ESC[200~ … ESC[201~), then exactly one carriage return. The spike
 *     confirmed this submits as a normal prompt.
 *   - A menu answer (a single-question, single-select AskUserQuestion menu is
 *     open): exactly one raw digit. No bracketed paste (a pasted "2" fills
 *     "Type something" instead of choosing) and no carriage return ("2\r"
 *     also answers a second question with its highlighted option).
 *
 * `writtenHash` = sha256 (hex) over the bytes that carry the answer: the
 * prefix and sanitised text (UTF-8), or the one digit; never the paste
 * markers or the carriage return. Leadwright (LW 12) stores it so LW 5 can
 * refuse an injected turn as evidence.
 */
import { createHash } from "node:crypto";

/** Longest free-text answer, in characters after sanitising (prefix not counted). Longer is refused, never cut. */
export const MAX_ANSWER_CHARS = 4_000;

const PASTE_START = "\x1b[200~";
export const PASTE_END = "\x1b[201~";

/**
 * Removes every control character a terminal acts on: ESC (so no paste end
 * marker or escape sequence survives), Ctrl-C and the other C0 controls,
 * DEL and the C1 range (0x9B is a one-byte CSI); `\r` and `\r\n` become `\n`
 * (an interior carriage return would submit early). Keeps `\n` and `\t`.
 */
export function sanitiseAnswer(text: string): string {
  let out = text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "")
    .trim();
  // Claude Code's input box continues the line on backslash + Enter instead of submitting, so an answer ending in a
  // backslash would sit as an unsent draft while the route reports `sent` and spends the brakes (WU 11 carry-over,
  // fixed in WU 12). The trailing backslashes are dropped, so the hash still covers exactly what is written.
  while (out.endsWith("\\")) out = out.slice(0, -1).trimEnd();
  return out;
}

/** The origin prefix: the assistant's name, sanitised and on one line. */
/** Only the first line carries origin: a later line starting "(from " is quoted ("> "), so no answer forges a second origin. */
export function quoteOriginLines(text: string): string {
  return text.split("\n").map((line, i) => (i > 0 && /^\s*\(from\b/i.test(line) ? `> ${line}` : line)).join("\n");
}

export function originPrefix(assistantName: string): string {
  const name = sanitiseAnswer(assistantName).replace(/\s+/g, " ").slice(0, 80);
  return `(from ${name}) `;
}

export const hashOf = (payload: string): string => createHash("sha256").update(payload, "utf8").digest("hex");

export interface AnswerBytes {
  /** What goes to the pty, exactly. */
  bytes: string;
  /** The answer-carrying part the hash covers. */
  payload: string;
  writtenHash: string;
}

/** Free text: prefix + sanitised text in bracketed paste, one trailing `\r`. The caller has checked the length. */
export function textAnswerBytes(assistantName: string, sanitised: string): AnswerBytes {
  const payload = originPrefix(assistantName) + sanitised;
  return { bytes: `${PASTE_START}${payload}${PASTE_END}\r`, payload, writtenHash: hashOf(payload) };
}

/** A menu answer: the one raw digit of option `n` (1-9). */
export function menuAnswerBytes(option: number): AnswerBytes {
  if (!Number.isInteger(option) || option < 1 || option > 9) throw new Error(`menu option ${option} is not one digit`);
  const payload = String(option);
  return { bytes: payload, payload, writtenHash: hashOf(payload) };
}
