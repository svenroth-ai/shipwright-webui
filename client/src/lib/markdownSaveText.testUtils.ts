/*
 * Shared helpers for the markdownSaveText tests: load a file into the REAL
 * editor extensions, edit it, and return what Save would write.
 */
import { afterEach } from "vitest";
import { Editor } from "@tiptap/core";

import { buildEditorExtensions, serializeEditorMarkdown, splitMarkdownEnvelope } from "./markdownTiptap";
import { markdownSaveText } from "./markdownSaveText";

export const editors: Editor[] = [];
afterEach(() => {
  while (editors.length) editors.pop()?.destroy();
});

/** Load `file` like the dialog does, apply `edit`, return what Save would write. */
export function save(file: string, edit: (ed: Editor) => void = () => {}): string {
  const env = splitMarkdownEnvelope(file);
  const ed = new Editor({ extensions: buildEditorExtensions() });
  editors.push(ed);
  ed.commands.setContent(env.core);
  const baseline = serializeEditorMarkdown(ed);
  edit(ed);
  return markdownSaveText(file, env, baseline, serializeEditorMarkdown(ed));
}

/** Document range of the text node containing `needle`. */
export function find(ed: Editor, needle: string): { from: number; to: number } {
  let hit: { from: number; to: number } | null = null;
  ed.state.doc.descendants((node, pos) => {
    if (!hit && node.isText && node.text!.includes(needle)) {
      const from = pos + node.text!.indexOf(needle);
      hit = { from, to: from + needle.length };
    }
  });
  if (!hit) throw new Error(`not in document: ${needle}`);
  return hit;
}

export const replace = (needle: string, text: string) => (ed: Editor) => {
  ed.commands.insertContentAt(find(ed, needle), text);
};

export const removeBlock = (needle: string, nth = 0) => (ed: Editor) => {
  const hits: number[] = [];
  ed.state.doc.forEach((node, pos) => {
    if (node.textContent.includes(needle)) hits.push(pos);
  });
  const from = hits[nth];
  ed.commands.deleteRange({ from, to: from + ed.state.doc.nodeAt(from)!.nodeSize });
};

export const CONSTRUCTS = [
  "# Title",
  "",
  "A paragraph that was hard",
  "wrapped by its author over",
  "three lines.",
  "",
  "Use [brackets] and snake_case_names and a_b here.",
  "",
  "~~~bash",
  "echo hi",
  "~~~",
  "",
  "* star item",
  "  * nested star",
  "* second item that is",
  "  wrapped",
  "",
  "<!-- keep me -->",
  "",
  "Inline <!-- note --> comment and <example>tag</example> text.",
  "",
  "<instructions>",
  "Do the thing.",
  "</instructions>",
  "",
  "See [the docs][d].",
  "",
  "[d]: https://example.com/docs",
  "",
  "Last paragraph TARGET here.",
  "",
].join("\n");
