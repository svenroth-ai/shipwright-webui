/*
 * splitLinks - cuts the user's own plain text into text and web-address pieces (FR-01.86, E-5, R-11). Pure string
 * work: no HTML parsing, nothing is ever injected as markup. Only http:// and https:// addresses are links.
 * Trailing punctuation and an unbalanced closing bracket are not part of the address.
 */
export type TextPiece = { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

const SCHEME = /https?:\/\//gi;
const TRAILING = ".,;:!?'\"*";
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
const STOP = /[\s<>"`]/;

const count = (s: string, ch: string): number => s.split(ch).length - 1;

/** The end of the address that starts at `start`: to the next blank, then back over trailing punctuation and stray brackets. */
function addressEnd(text: string, start: number): number {
  let end = start;
  while (end < text.length && !STOP.test(text[end]!)) end += 1;
  for (;;) {
    const last = text[end - 1];
    if (last === undefined || end <= start) return end;
    const open = PAIRS[last];
    if (TRAILING.includes(last)) end -= 1;
    else if (open !== undefined && count(text.slice(start, end), open) < count(text.slice(start, end), last)) end -= 1;
    else return end;
  }
}

export function splitLinks(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let cursor = 0;
  SCHEME.lastIndex = 0;
  for (let m = SCHEME.exec(text); m !== null; m = SCHEME.exec(text)) {
    const start = m.index;
    if (start < cursor || (start > 0 && /[A-Za-z0-9]/.test(text[start - 1]!))) continue;
    const end = addressEnd(text, start);
    const address = text.slice(start, end);
    if (!/^https?:\/\/[A-Za-z0-9[]/i.test(address)) continue;
    if (start > cursor) pieces.push({ kind: "text", text: text.slice(cursor, start) });
    pieces.push({ kind: "link", text: address, href: address });
    cursor = end;
    SCHEME.lastIndex = end;
  }
  if (cursor < text.length) pieces.push({ kind: "text", text: text.slice(cursor) });
  return pieces;
}
