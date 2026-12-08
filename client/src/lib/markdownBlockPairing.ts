/*
 * markdownBlockPairing.ts — which block is which, across the original file, the
 * editor's serialization after load (baseline) and its serialization now
 * (current). iterate-2026-12-07-markdown-save-fidelity.
 */
import { align, segmentBlocks, textOf, unnumbered, type Block, type Doc } from "./markdownBlockSegments";

const LINK_DEFINITION = /^ {0,3}\[[^\]^]+\]:\s*\S/;

/** Original blocks [o0,o1) correspond to baseline blocks [b0,b1). */
export interface Group {
  o0: number;
  o1: number;
  b0: number;
  b1: number;
}

export interface Pairing {
  groupOfB: Map<number, Group>;
  /** Unchanged blocks: baseline index -> current index. */
  same: Map<number, number>;
  /** Current index -> first / last baseline block it stands in for. */
  from: Map<number, number>;
  to: Map<number, number>;
}

/**
 * Original <-> baseline, by what the editor makes of each block on its own.
 * Fills `O.blocks` with the blocks the editor shows; anything else is left to
 * the gaps between them.
 */
function groupOriginal(O: Doc, B: Doc, normalize: (markdown: string) => string): Map<number, Group> {
  const definitions = O.lines.filter((l) => LINK_DEFINITION.test(l)).join("\n").replace(/\r/g, "");
  const keyOf = (d: Doc, b: Block) =>
    unnumbered(b.kind, normalize(definitions ? `${textOf(d, b)}\n\n${definitions}` : textOf(d, b)));
  const shown = segmentBlocks(O.lines)
    .map((block) => ({ block, key: keyOf(O, block) }))
    .filter((x) => x.key !== "");

  const groupOfB = new Map<number, Group>();
  const add = (g: Group) => {
    for (let b = g.b0; b < g.b1; b++) groupOfB.set(b, g);
  };
  O.blocks = [];
  for (const p of align(shown.map((x) => x.key), B.blocks.map((b) => keyOf(B, b)))) {
    // An original block with no baseline counterpart is hidden content, too.
    if (!p.equal && p.b0 === p.b1) continue;
    const o0 = O.blocks.length;
    for (let i = p.a0; i < p.a1; i++) O.blocks.push(shown[i].block);
    if (p.equal) for (let k = 0; k < p.a1 - p.a0; k++) add({ o0: o0 + k, o1: o0 + k + 1, b0: p.b0 + k, b1: p.b0 + k + 1 });
    else add({ o0, o1: O.blocks.length, b0: p.b0, b1: p.b1 });
  }
  return groupOfB;
}

export function pairBlocks(O: Doc, B: Doc, C: Doc, normalize: (markdown: string) => string): Pairing {
  const groupOfB = groupOriginal(O, B, normalize);
  const bText = B.blocks.map((b) => unnumbered(b.kind, textOf(B, b)));
  const cText = C.blocks.map((b) => unnumbered(b.kind, textOf(C, b)));
  const same = new Map<number, number>();
  const from = new Map<number, number>();
  const to = new Map<number, number>();
  const replaces = (c: number, first: number, last = first) => {
    from.set(c, first);
    to.set(c, last);
  };
  for (const p of align(bText, cText)) {
    const nb = p.a1 - p.a0;
    const nc = p.b1 - p.b0;
    if (p.equal) for (let k = 0; k < nb; k++) same.set(p.a0 + k, p.b0 + k);
    else if (nb === nc) for (let k = 0; k < nb; k++) replaces(p.b0 + k, p.a0 + k);
    else if (nc === 1 && nb) replaces(p.b0, p.a0, p.a1 - 1);
    else if (nb && nc) {
      from.set(p.b0, p.a0);
      to.set(p.b1 - 1, p.a1 - 1);
    }
  }

  // Look-alikes with different sources: after one was added or removed, which
  // survivor is which cannot be told, so none of them is restored.
  const count = (list: string[], t: string) => list.filter((x) => x === t).length;
  const sources = new Map<string, Set<string>>();
  for (const [b, g] of groupOfB) {
    if (g.o1 === g.o0) continue;
    const src = O.lines.slice(O.blocks[g.o0].start, O.blocks[g.o1 - 1].end).join("\n");
    sources.set(bText[b], (sources.get(bText[b]) ?? new Set()).add(src));
  }
  for (const [b, c] of same)
    if ((sources.get(bText[b])?.size ?? 0) > 1 && count(bText, bText[b]) !== count(cText, bText[b])) {
      same.delete(b);
      replaces(c, b);
    }
  for (const [b, c] of same) replaces(c, b);

  return { groupOfB, same, from, to };
}
