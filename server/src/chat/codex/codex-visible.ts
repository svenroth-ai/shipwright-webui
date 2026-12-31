/*
 * codex-visible.ts — what Codex names on a card is written so that nothing in it is invisible or reorders the line
 * (FR-01.86): control, zero-width and bidirectional characters appear as their code point.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
const code = (c: string): string => `\\u{${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}}`;

/** One line: a path, a folder, a reason. */
export const visible = (s: string): string => s.replace(HIDDEN, code);

/** A command: its own line breaks and tabs stay. */
export const visibleCommand = (s: string): string => s.replace(HIDDEN, (c) => (c === "\n" || c === "\t" ? c : code(c)));
