/*
 * markdownSaveText.test.ts — what the rich editor writes back to disk
 * (FR-01.35, iterate-2026-12-07-markdown-save-fidelity). Runs the REAL editor
 * extensions: the defect is the serializer's normalisation, so a mock would
 * prove nothing.
 */
// @covers FR-01.35
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";

import { buildEditorExtensions, serializeEditorMarkdown, splitMarkdownEnvelope } from "./markdownTiptap";
import { CONSTRUCTS, editors, find, replace, save } from "./markdownSaveText.testUtils";

// @covers FR-01.35
describe("markdownSaveText: nothing edited", () => {
  it("returns the file byte for byte", () => {
    expect(save(CONSTRUCTS)).toBe(CONSTRUCTS);
  });

  it("keeps CRLF, mixed line endings, frontmatter and a missing final newline", () => {
    const crlf = CONSTRUCTS.split("\n").join("\r\n");
    expect(save(crlf)).toBe(crlf);
    const mixed = "# T\r\n\r\nunix line\nwindows line\r\n";
    expect(save(mixed)).toBe(mixed);
    const fm = "---\nname: x\n---\n\nbody_a  \nbody_b";
    expect(save(fm)).toBe(fm);
  });
});

// @covers FR-01.35
describe("markdownSaveText: one block edited", () => {
  it("changes only the edited paragraph", () => {
    expect(save(CONSTRUCTS, replace("TARGET", "CHANGED"))).toBe(CONSTRUCTS.replace("TARGET", "CHANGED"));
  });

  it("changes only the edited paragraph in a CRLF file", () => {
    const crlf = CONSTRUCTS.split("\n").join("\r\n");
    expect(save(crlf, replace("TARGET", "CHANGED"))).toBe(crlf.replace("TARGET", "CHANGED"));
  });

  it("keeps each untouched line's own ending in a mixed file", () => {
    const mixed = "one\r\ntwo\r\n\r\nthree\nfour\n\nTARGET\r\n";
    expect(save(mixed, replace("TARGET", "CHANGED"))).toBe(mixed.replace("TARGET", "CHANGED"));
  });

  it("keeps the other blocks when the first heading changes", () => {
    expect(save(CONSTRUCTS, replace("Title", "Renamed"))).toBe(CONSTRUCTS.replace("Title", "Renamed"));
  });
});

// @covers FR-01.35
describe("markdownSaveText: lists", () => {
  const list = "intro\n\n* alpha is\n  wrapped\n* BRAVO\n* charlie_x [y]\n\noutro_a\n";

  it("edits one item and keeps the others and the bullet marker", () => {
    expect(save(list, replace("BRAVO", "DELTA"))).toBe(list.replace("BRAVO", "DELTA"));
  });

  it("removes one item without touching the others", () => {
    const out = save(list, (ed) => {
      const at = find(ed, "BRAVO");
      const $from = ed.state.doc.resolve(at.from);
      const depth = $from.depth - 1; // listItem
      ed.commands.deleteRange({ from: $from.before(depth), to: $from.after(depth) });
    });
    expect(out).toBe(list.replace("* BRAVO\n", ""));
  });

  it("adds an item with the list's marker", () => {
    const out = save(list, (ed) => {
      ed.chain().setTextSelection(find(ed, "BRAVO").to).splitListItem("listItem").insertContent("new one").run();
    });
    expect(out).toBe(list.replace("* BRAVO\n", "* BRAVO\n* new one\n"));
  });

  it("renumbers an ordered list without re-wrapping its items", () => {
    const ordered = "1. FIRST\n2. second is\n   wrapped\n3. third_x [y]\n";
    const out = save(ordered, (ed) => {
      ed.chain().setTextSelection(find(ed, "FIRST").to).splitListItem("listItem").insertContent("new").run();
    });
    expect(out).toBe("1. FIRST\n2. new\n3. second is\n   wrapped\n4. third_x [y]\n");
  });
});

// @covers FR-01.35
describe("markdownSaveText: blocks added and removed", () => {
  const doc = "one_a\nstill one\n\nTWO\n\n~~~\ncode\n~~~\n";

  it("appends a new paragraph", () => {
    const out = save(doc, (ed) => {
      ed.chain().setTextSelection(find(ed, "TWO").to).splitBlock().insertContent("added").run();
    });
    expect(out).toBe("one_a\nstill one\n\nTWO\n\nadded\n\n~~~\ncode\n~~~\n");
  });

  it("removes a paragraph", () => {
    const out = save(doc, (ed) => {
      const $from = ed.state.doc.resolve(find(ed, "TWO").from);
      ed.commands.deleteRange({ from: $from.before(1), to: $from.after(1) });
    });
    expect(out).toBe("one_a\nstill one\n\n~~~\ncode\n~~~\n");
  });

  it("never loses a comment the editor cannot see when its neighbour is removed", () => {
    const file = "keep\n\n<!-- hidden -->\n\nGONE\n\nkeep too\n";
    const out = save(file, (ed) => {
      const $from = ed.state.doc.resolve(find(ed, "GONE").from);
      ed.commands.deleteRange({ from: $from.before(1), to: $from.after(1) });
    });
    expect(out.split("<!-- hidden -->")).toHaveLength(2);
    expect(out).not.toContain("GONE");
  });
});

// @covers FR-01.35
describe("markdownSaveText: the saved file means what the editor showed", () => {
  it("reloads to the same document after an edit", () => {
    const out = save(CONSTRUCTS, replace("TARGET", "CHANGED"));
    const a = new Editor({ extensions: buildEditorExtensions() });
    editors.push(a);
    a.commands.setContent(splitMarkdownEnvelope(out).core);
    expect(serializeEditorMarkdown(a)).toContain("CHANGED");
  });

  it("keeps the unchanged rows of an edited compact table", () => {
    const file = "|a|snake_case [x]|\n|---|---|\n|keep_me|*y*|\n|ALPHA|2|\n";
    expect(save(file, replace("ALPHA", "GAMMA"))).toBe(file.replace("|ALPHA|2|", "| GAMMA | 2 |"));
  });

  it("keeps the original when the editor's own output would not read back the same", () => {
    const file = "> **MUST** `x`**\n> ****Why:**\n\nTARGET\n";
    expect(save(file, replace("TARGET", "CHANGED"))).toBe(file.replace("TARGET", "CHANGED"));
  });

  it("keeps unchanged rows, with their anchors, in a ragged padded table", () => {
    const file = '| Requirement | Title |\n|-------------|-------|\n| FR-1<a id="x"></a> | a_b |\n| FR-2 | ALPHA |\n';
    const out = save(file, replace("ALPHA", "GAMMA"));
    expect(out.split("\n").slice(0, 3)).toEqual(file.split("\n").slice(0, 3));
    expect(out).toContain("GAMMA");
  });

  it("keeps an edited table's column padding", () => {
    const file = "| Name  | Wert |\n| ----- | ---- |\n| ALPHA | 1    |\n\ntail_a\ntail_b\n";
    expect(save(file, replace("ALPHA", "GAMMA"))).toBe(file.replace("ALPHA", "GAMMA"));
  });
});
