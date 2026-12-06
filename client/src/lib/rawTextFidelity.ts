/*
 * rawTextFidelity.ts — what a plain <textarea> shows for a file, and the exact
 * text to write back (FR-01.81).
 *
 * A textarea's value always uses `\n`: a CRLF file would come back with every
 * line ending rewritten, and a byte order mark would sit invisibly in front of
 * the first line. So the surface gets the text without BOM and with `\n`, and
 * the way back is deterministic:
 *   - nothing changed: the loaded text, character for character;
 *   - a line the operator did not change keeps its own ending;
 *   - a line changed in place keeps the ending of the line it replaces;
 *   - an added line gets the file's most common ending;
 *   - the byte order mark stays as it was.
 */
import { diffArrays } from "diff";

const BOM = "﻿";
const EOL = /\r\n|\r|\n/g;

/** The text as the textarea holds it: no byte order mark, `\n` only. */
export function toSurfaceText(original: string): string {
  const body = original.startsWith(BOM) ? original.slice(1) : original;
  return body.replace(EOL, "\n");
}

function mostCommon(eols: string[]): string {
  const counts = new Map<string, number>();
  for (const eol of eols) counts.set(eol, (counts.get(eol) ?? 0) + 1);
  let best = "\n";
  let max = 0;
  // Map keeps first-seen order, so a tie goes to the ending that appears first.
  for (const [eol, n] of counts) {
    if (n > max) {
      best = eol;
      max = n;
    }
  }
  return best;
}

/** The text to save for what the textarea now holds, in the loaded file's own style. */
export function fromSurfaceText(original: string, surface: string): string {
  if (surface === toSurfaceText(original)) return original;
  const bom = original.startsWith(BOM) ? BOM : "";
  const body = bom ? original.slice(1) : original;
  const eols: string[] = body.match(EOL) ?? [];
  const before = body.split(EOL);
  const after = surface.split("\n");
  const common = mostCommon(eols);

  // Which line of the loaded file each line of the new text stands for (unchanged, or replaced in place).
  const source: Array<number | undefined> = Array.from({ length: after.length });
  let i = 0;
  let j = 0;
  let replaced: number[] = [];
  for (const part of diffArrays(before, after)) {
    const n = part.value.length;
    if (part.removed) {
      replaced = Array.from({ length: n }, (_, k) => i + k);
      i += n;
    } else if (part.added) {
      for (let k = 0; k < n; k++) source[j + k] = replaced[k];
      replaced = [];
      j += n;
    } else {
      for (let k = 0; k < n; k++) source[j + k] = i + k;
      replaced = [];
      i += n;
      j += n;
    }
  }

  let out = bom;
  for (let line = 0; line < after.length; line++) {
    out += after[line];
    // The last element carries no ending: a trailing newline is an empty last element.
    if (line === after.length - 1) break;
    const from = source[line];
    out += (from === undefined ? undefined : eols[from]) ?? common;
  }
  return out;
}
