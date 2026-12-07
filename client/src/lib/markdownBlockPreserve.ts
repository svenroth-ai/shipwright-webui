/*
 * markdownBlockPreserve.ts — write back every block the user did not change as
 * its ORIGINAL source (FR-01.35, iterate-2026-12-07-markdown-save-fidelity).
 *
 * Three texts: the file body (original), the editor's serialization right after
 * loading it (baseline) and now (current). A block is unchanged when baseline and
 * current agree on it; its bytes then come from the original. Rules that keep
 * this from losing anything:
 *   - original lines the editor does not represent are never dropped;
 *   - blocks that look identical to the editor but differ in the file are not
 *     guessed at when one of them was added or removed;
 *   - the caller re-parses the result and discards it unless it reads back as
 *     the edited document (markdownSaveText.ts).
 */
import { pairBlocks } from "./markdownBlockPairing";
import { buildPieces, type Piece } from "./markdownBlockPieces";
import { segmentBlocks, type Doc } from "./markdownBlockSegments";

/**
 * Join the pieces with the original text between them. Returns null when an
 * original line would appear twice or a line the editor does not show is lost.
 */
function joinWithGaps(O: Doc, C: Doc, pieces: Piece[], cr: string): string[] | null {
  /** Lines to write; `at` is their first original line, if they come from the file. */
  type Run = { lines: string[]; at?: number };
  const original = (a: number, b: number): Run => ({ lines: O.lines.slice(a, b), at: a });

  // gap(i): original lines before shown block i (i = count: after the last one).
  const gapRange = (i: number): [number, number] => [i === 0 ? 0 : O.blocks[i - 1].end, O.blocks[i]?.start ?? O.lines.length];
  const used = new Set<number>();
  const useGap = (i: number) => {
    used.add(i);
    return original(...gapRange(i));
  };
  // Gaps inside a copied source range travel with it.
  for (const p of pieces) if (p.source) for (let i = p.oStart! + 1; i < p.oEnd!; i++) used.add(i);
  const separators = pieces.map((piece, k): Run => {
    const prev = pieces[k - 1];
    if (!prev) return piece.oStart === 0 ? useGap(0) : { lines: [] };
    if (prev.oEnd !== undefined && prev.oEnd === piece.oStart && !used.has(prev.oEnd)) return useGap(prev.oEnd);
    return { lines: C.lines.slice(C.blocks[prev.c1 - 1].end, C.blocks[piece.c0].start).map((l) => l + cr) };
  });
  const tail = pieces[pieces.length - 1]?.oEnd === O.blocks.length ? useGap(O.blocks.length) : { lines: [] };

  // Hidden content whose neighbours changed goes before the first piece that
  // follows it in the original; several may share one place.
  const rescued = new Map<number, Run[]>(); // piece index (pieces.length = end) -> bodies
  for (let i = 0; i <= O.blocks.length; i++) {
    if (used.has(i)) continue;
    let [a, b] = gapRange(i);
    while (a < b && !O.lines[a].trim()) a++;
    while (b > a && !O.lines[b - 1].trim()) b--;
    if (a === b) continue;
    const next = pieces.findIndex((p) => (p.oStart !== undefined ? p.oStart >= i : (p.oEnd ?? -1) > i));
    const at = next === -1 ? pieces.length : next;
    rescued.set(at, [...(rescued.get(at) ?? []), original(a, b)]);
  }

  const out: string[] = [];
  // Counted as lines are written, so a dropped one cannot pass as kept.
  const emitted = Array.from({ length: O.lines.length }, () => 0);
  const write = ({ lines, at }: Run) => {
    out.push(...lines);
    if (at !== undefined) for (let i = 0; i < lines.length; i++) emitted[at + i]++;
  };
  const shows = (run: Run) => run.lines.some((l) => l.trim() !== "");
  // Rescued bodies stand between blank lines; what follows them keeps its own text.
  const writeAfterRescued = (k: number, next: Run) => {
    const bodies = rescued.get(k) ?? [];
    for (const body of bodies) {
      if (out.length && out[out.length - 1].trim()) out.push(cr);
      write(body);
    }
    if (!bodies.length || shows(next)) write(next);
    else if (k < pieces.length) out.push(cr);
    else write(next);
  };
  pieces.forEach((piece, k) => {
    writeAfterRescued(k, separators[k]);
    write({ lines: piece.lines, at: piece.source?.[0] });
  });
  writeAfterRescued(pieces.length, tail);

  const inBlock = new Set(O.blocks.flatMap((b) => Array.from({ length: b.end - b.start }, (_, i) => b.start + i)));
  const broken = O.lines.some((l, i) => emitted[i] > 1 || (emitted[i] === 0 && !inBlock.has(i) && l.trim() !== ""));
  return broken ? null : out;
}

/**
 * Merge. `original` keeps its CRs; `eol` is what new lines get. Returns the new
 * body, or null when it cannot be done safely.
 */
export function mergeUntouchedBlocks(
  original: string,
  baseline: string,
  current: string,
  normalize: (markdown: string) => string,
  eol: string,
): string | null {
  // A lone CR is a line break for the parser but not for the line slicing.
  if (/\r(?!\n)/.test(original)) return null;
  const cr = eol.startsWith("\r") ? "\r" : "";
  const O: Doc = { lines: original.split("\n"), blocks: [] };
  O.lines[O.lines.length - 1] += cr; // every line now carries its own ending
  const B: Doc = { lines: baseline.split("\n"), blocks: [] };
  const C: Doc = { lines: current.split("\n"), blocks: [] };
  B.blocks = segmentBlocks(B.lines);
  C.blocks = segmentBlocks(C.lines);

  const pieces = buildPieces(O, B, C, pairBlocks(O, B, C, normalize), cr);
  const out = joinWithGaps(O, C, pieces, cr);
  return out && out.join("\n").replace(/\r$/, "");
}
