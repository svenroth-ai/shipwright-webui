/*
 * markdownBlockPieces.ts — what each part of the saved body is made of: the
 * original source for an unchanged block, otherwise the editor's text, fitted to
 * the original's list marker or table layout.
 * iterate-2026-12-07-markdown-save-fidelity.
 */
import type { Group, Pairing } from "./markdownBlockPairing";
import { align, BULLET, ORDERED, sliceOf, type Doc } from "./markdownBlockSegments";
import { isPadded, padTable } from "./markdownTablePreserve";

/** One stretch of output; oStart/oEnd say which original positions it occupies. */
export interface Piece {
  lines: string[];
  c0: number; // first and last+1 current block it stands for
  c1: number;
  oStart?: number;
  oEnd?: number;
  /** Original line range copied by this piece. */
  source?: [number, number];
}

const noCR = (line: string) => line.replace(/\r$/, "");

/** A renumbered ordered item keeps its source; only the number follows. */
function renumber(source: string[], was: RegExpExecArray | null, now: RegExpExecArray | null): string[] {
  const src = ORDERED.exec(source[0]);
  if (!was || !now || !src || was[2] === now[2] || src[2] !== was[2]) return source;
  // 9 -> 10 moves the content column; lines indented to it move along, lazy ones do not.
  const column = " ".repeat(src[0].length + 1);
  const shift = now[2].length - was[2].length;
  return source.map((line, i) => {
    if (i === 0) return line.replace(ORDERED, `$1${now[2]}$3`);
    if (shift === 0 || !line.startsWith(column)) return line;
    return shift > 0 ? " ".repeat(shift) + line : line.slice(-shift);
  });
}

/** An exactly aligned table is re-aligned as a whole; any other keeps its unchanged rows. */
function fitTable(raw: string[], was: string[], now: string[], cr: string): string[] {
  const src = raw.map(noCR);
  const padded = isPadded(src);
  const out = (padded ? padTable(now) : now).map((l) => l + cr);
  if (src.length !== was.length || (padded && src.every((l) => l.length === src[0].length))) return out;
  for (const p of align(was, now)) {
    if (p.equal) for (let k = 0; k < p.a1 - p.a0; k++) out[p.b0 + k] = raw[p.a0 + k];
  }
  return out;
}

export function buildPieces(O: Doc, B: Doc, C: Doc, pairing: Pairing, cr: string): Piece[] {
  const { groupOfB, same, from, to } = pairing;
  const unchanged = (g: Group): boolean => {
    const first = same.get(g.b0);
    if (g.o1 === g.o0 || first === undefined) return false;
    for (let b = g.b0 + 1; b < g.b1; b++) if (same.get(b) !== first + b - g.b0) return false;
    return true;
  };

  /** The original marker of this item, else of its nearest neighbour in the same list. */
  const markerNear = (c: number, paired: number | undefined): string | undefined => {
    const candidates = paired === undefined ? [] : [paired];
    for (const step of [-1, 1])
      for (let k = c + step; C.blocks[k]?.kind === "bullet" && C.blocks[k].list === C.blocks[c].list; k += step) {
        const b = from.get(k);
        const o = b === undefined ? undefined : groupOfB.get(b)?.o0;
        if (o !== undefined) candidates.push(o);
      }
    for (const o of candidates) {
      const m = O.blocks[o]?.kind === "bullet" ? BULLET.exec(O.lines[O.blocks[o].start]) : null;
      if (m) return m[2];
    }
    return undefined;
  };

  const pieces: Piece[] = [];
  for (let c = 0; c < C.blocks.length; ) {
    const bFirst = from.get(c);
    const bLast = to.get(c);
    const first = bFirst === undefined ? undefined : groupOfB.get(bFirst);
    const startGroup = first && bFirst === first.b0 ? first : undefined;

    if (startGroup && same.get(startGroup.b0) === c && unchanged(startGroup)) {
      const source: [number, number] = [O.blocks[startGroup.o0].start, O.blocks[startGroup.o1 - 1].end];
      const lines = renumber(
        O.lines.slice(...source),
        ORDERED.exec(B.lines[B.blocks[startGroup.b0].start]),
        ORDERED.exec(C.lines[C.blocks[c].start]),
      );
      const size = startGroup.b1 - startGroup.b0;
      pieces.push({ lines, source, c0: c, c1: c + size, oStart: startGroup.o0, oEnd: startGroup.o1 });
      c += size;
      continue;
    }

    const last = bLast === undefined ? undefined : groupOfB.get(bLast);
    const endGroup = last && bLast === last.b1 - 1 ? last : undefined;
    const paired = startGroup?.o0;
    const now = sliceOf(C, C.blocks[c]);
    let lines = now.map((l) => l + cr);
    if (C.blocks[c].kind === "table" && paired !== undefined && O.blocks[paired]?.kind === "table") {
      lines = fitTable(sliceOf(O, O.blocks[paired]), sliceOf(B, B.blocks[bFirst!]), now, cr);
    } else if (C.blocks[c].kind === "bullet") {
      const marker = markerNear(c, paired);
      if (marker) lines[0] = lines[0].replace(BULLET, `$1${marker}`);
    }
    pieces.push({ lines, c0: c, c1: c + 1, oStart: startGroup?.o0, oEnd: endGroup?.o1 });
    c++;
  }
  return pieces;
}
