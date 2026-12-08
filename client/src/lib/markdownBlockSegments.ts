/*
 * markdownBlockSegments.ts — split markdown source into the units the save-time
 * merge works on (iterate-2026-12-07-markdown-save-fidelity): top-level blocks,
 * with each top-level list split into its items. The lines between two units
 * (blank lines, link definitions) belong to neither and are kept as gaps.
 * Block boundaries come from the editor's own markdown-it configuration.
 */
import { diffArrays } from "diff";
import MarkdownIt from "markdown-it";

import { MARKDOWN_IT_OPTIONS } from "./markdownRawHtmlBlock";

export type BlockKind = "bullet" | "ordered" | "table" | "other";

export interface Block {
  start: number; // first line index
  end: number; // one past the last non-blank line
  kind: BlockKind;
  list: number; // which top-level list an item belongs to; 0 outside lists
}

export interface Doc {
  lines: string[];
  blocks: Block[];
}

export const ORDERED = /^( {0,3})(\d{1,9})([.)])/;
export const BULLET = /^( {0,3})([-+*])(?=\s|$)/;

export const sliceOf = (d: Doc, b: Block) => d.lines.slice(b.start, b.end);
export const textOf = (d: Doc, b: Block) => sliceOf(d, b).join("\n").replace(/\r/g, "");
/** An ordered item's number follows its position, so it does not identify it. */
export const unnumbered = (kind: BlockKind, text: string) => (kind === "ordered" ? text.replace(ORDERED, "$1#$3") : text);

export interface Alignment {
  equal: boolean;
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** Runs of equal entries, and the unequal ranges between them. */
export function align(a: string[], b: string[]): Alignment[] {
  const out: Alignment[] = [];
  let i = 0;
  let j = 0;
  for (const part of diffArrays(a, b)) {
    const n = part.value.length;
    if (!part.added && !part.removed) {
      out.push({ equal: true, a0: i, a1: (i += n), b0: j, b1: (j += n) });
      continue;
    }
    let last = out[out.length - 1];
    if (!last || last.equal) out.push((last = { equal: false, a0: i, a1: i, b0: j, b1: j }));
    if (part.removed) last.a1 = i += n;
    else last.b1 = j += n;
  }
  return out;
}

const blank = (line: string) => line.trim() === "";

/** @param lines LF-split source; a trailing CR per line is tolerated. */
export function segmentBlocks(lines: string[]): Block[] {
  const tokens = new MarkdownIt(MARKDOWN_IT_OPTIONS).parse(lines.map((l) => l.replace(/\r$/, "")).join("\n"), {});
  const out: Block[] = [];
  let list: BlockKind | null = null;
  let lists = 0;
  for (const token of tokens) {
    let kind: BlockKind;
    if (token.level === 0 && /^(bullet|ordered)_list_/.test(token.type)) {
      list = token.nesting === 1 ? (token.type.startsWith("bullet") ? "bullet" : "ordered") : null;
      if (list) lists++;
      continue;
    }
    if (list && token.level === 1 && token.type === "list_item_open") kind = list;
    else if (!list && token.level === 0 && token.nesting !== -1) kind = token.type === "table_open" ? "table" : "other";
    else continue;
    if (!token.map) continue;
    const start = token.map[0];
    let end = token.map[1];
    while (end > start && blank(lines[end - 1] ?? "")) end--;
    if (end > start && start >= (out[out.length - 1]?.end ?? 0)) out.push({ start, end, kind, list: list ? lists : 0 });
  }
  return out;
}
