/*
 * markdownSaveText.hidden.test.ts — content the editor does not show must
 * survive every edit around it (FR-01.35, iterate-2026-12-07-markdown-save-fidelity).
 */
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";

import { buildEditorExtensions, splitMarkdownEnvelope } from "./markdownTiptap";
import { CONSTRUCTS, editors, find, removeBlock, replace, save } from "./markdownSaveText.testUtils";

// @covers FR-01.35
describe("markdownSaveText: guards against silent loss", () => {
  // The same words to the editor, different bytes in the file.
  const twins = "same words\nhere\n\nbetween\n\nsame words here\n\nlast\n";

  it("does not guess which look-alike survived a deletion", () => {
    for (const nth of [0, 1]) {
      const out = save(twins, removeBlock("same words", nth));
      expect(out).toBe(
        nth === 0 ? "between\n\nsame words here\n\nlast\n" : "same words here\n\nbetween\n\nlast\n",
      );
    }
  });

  it("keeps link definitions and inline comments around deleted blocks exactly once", () => {
    const file = "a <!-- one --> a\n\nGONE\n\n[r]: https://example.com/r\n\nsee [x][r]\n\n[s]: https://example.com/s\n";
    const out = save(file, removeBlock("GONE"));
    for (const kept of ["<!-- one -->", "[r]: https://example.com/r", "[s]: https://example.com/s", "see [x][r]"]) {
      expect(out.split(kept)).toHaveLength(2);
    }
  });

  it("keeps a constant '1.' numbering style", () => {
    const file = "1. FIRST\n1. second_a\n1. third_b\n";
    expect(save(file, replace("FIRST", "CHANGED"))).toBe(file.replace("FIRST", "CHANGED"));
  });

  it("moves continuation lines when a number gains a digit", () => {
    const file = Array.from({ length: 8 }, (_, i) => `${i + 1}. item ${i + 1}`).join("\n") + "\n9. nine_a is\n   wrapped\n";
    const out = save(file, (ed) => {
      ed.chain().setTextSelection(find(ed, "item 1").to).splitListItem("listItem").insertContent("new").run();
    });
    expect(out).toContain("10. nine_a is\n    wrapped\n");
  });

  it("falls back to the editor's output for a file with lone CR line breaks", () => {
    expect(save("one\rtwo\n\nTARGET\n", replace("TARGET", "CHANGED"))).toContain("CHANGED");
  });

  it("writes an edit that matches the live document", () => {
    let live: unknown;
    const out = save(CONSTRUCTS, (ed) => {
      replace("TARGET", "CHANGED")(ed);
      live = ed.getJSON();
    });
    const again = new Editor({ extensions: buildEditorExtensions() });
    editors.push(again);
    again.commands.setContent(splitMarkdownEnvelope(out).core);
    expect(again.getJSON()).toEqual(live);
  });

  const blocks = Array.from({ length: 12 }, (_, i) =>
    i % 3 === 0 ? `para_${i} is\nwrapped [w${i}]` : i % 3 === 1 ? `~~~\ncode ${i}\n~~~` : `<!-- c${i} -->\n\nP${i} tail_x`,
  );
  const file = blocks.join("\n\n") + "\n";
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const rounds = Array.from({ length: 25 }, (_, round) => ({ round, i: random(4) * 3, edit: random(2) === 0 }));

  function checkRound({ i, edit }: (typeof rounds)[number]) {
    const out = save(file, edit ? replace(`[w${i}]`, "EDITED") : removeBlock(`[w${i}]`));
    for (const block of blocks.filter((_, k) => k !== i)) expect(out).toContain(block);
    expect(out.includes("EDITED")).toBe(edit);
    expect(out).not.toContain(`[w${i}]`);
  }

  // Keep the tracked test name for the first case; each case has its own editor and deadline.
  const [first, ...remaining] = rounds;
  it("holds for seeded random edits and deletions", () => checkRound(first!));
  it.each(remaining)("preserves untouched blocks in seeded round $round (paragraph $i, edit=$edit)", checkRound);
});

// @covers FR-01.35
describe("markdownSaveText: review regressions", () => {
  it("keeps every hidden line when several are rescued to one place", () => {
    const file = "A\n\n[//]: # (note one)\n\nB\n\n[//]: # (note two)\n\nC\n";
    expect(save(file, removeBlock("B"))).toBe("A\n\n[//]: # (note one)\n\n[//]: # (note two)\n\nC\n");
  });

  it("keeps link definitions when nothing else in the file is shown", () => {
    const out = save("[a]: https://example.com/a\n", (ed) => {
      ed.commands.insertContent("typed");
    });
    expect(out).toContain("[a]: https://example.com/a");
    expect(out).toContain("typed");
  });

  it("takes a new item's marker from its own list", () => {
    const file = "* a_x\n\n- bee_y\n";
    const out = save(file, (ed) => {
      ed.chain().setTextSelection(find(ed, "bee_y").to).splitListItem("listItem").insertContent("new").run();
    });
    expect(out).toContain("* a_x");
    expect(out).toContain("- bee_y\n- new");
  });

  it("keeps the other rows of a compact table when a row is added", () => {
    const file = "|a_x|b|\n|---|---|\n|keep_me|*y*|\n|LAST|2|\n";
    const out = save(file, (ed) => {
      ed.chain().setTextSelection(find(ed, "LAST").to).addRowAfter().run();
    });
    expect(out.startsWith(file.trimEnd())).toBe(true);
    expect(out.trimEnd().split("\n")).toHaveLength(5);
  });

  it("leaves a lazy continuation line alone when its number gains a digit", () => {
    const file = Array.from({ length: 8 }, (_, i) => `${i + 1}. item ${i + 1}`).join("\n") + "\n9. nine_a is\nwrapped\n";
    const out = save(file, (ed) => {
      ed.chain().setTextSelection(find(ed, "item 1").to).splitListItem("listItem").insertContent("new").run();
    });
    expect(out).toContain("10. nine_a is\nwrapped\n");
  });
});

// @covers FR-01.35
describe("markdownSaveText: merged blocks", () => {
  const joinAB = (ed: Editor) => {
    ed.chain().setTextSelection(find(ed, "BEE").from).joinBackward().run();
  };

  it("keeps hidden lines inside and after the merged span", () => {
    const file = "AY\n\n[//]: # (one)\n\nBEE\n\n[//]: # (two)\n\nC\n";
    expect(save(file, joinAB)).toBe("AYBEE\n\n[//]: # (one)\n\n[//]: # (two)\n\nC\n");
  });

  it("keeps hidden lines at the end of the file in order", () => {
    const file = "AY\n\n[//]: # (one)\n\nBEE\n\n[//]: # (two)\n";
    expect(save(file, joinAB)).toBe("AYBEE\n\n[//]: # (one)\n\n[//]: # (two)\n");
  });
});

// @covers FR-01.35
describe("markdownSaveText: hidden lines survive any delete or join", () => {
  const words = ["w0", "w1", "w2", "w3"];
  const notes = ["[//]: # (n0)", "[//]: # (n1)", "[//]: # (n2)", "[//]: # (n3)", "[//]: # (n4)"];
  const file = `${words.map((w, i) => `${notes[i]}\n\n${w} text\n\n`).join("")}${notes[4]}\n`;
  const subsets = Array.from({ length: 15 }, (_, i) => i + 1); // every non-empty choice of w0..w3
  const chosen = (mask: number) => words.filter((_, i) => mask & (1 << i));
  const check = (out: string) =>
    expect(out.split("\n").filter((l) => l.startsWith("[//]"))).toEqual(notes);

  it.each(subsets)("deleting block set %i", (mask) => {
    check(save(file, (ed) => chosen(mask).forEach((w) => removeBlock(`${w} text`)(ed))));
  });

  it.each(subsets.filter((m) => m % 2 === 0))("joining block set %i to its predecessor", (mask) => {
    check(
      save(file, (ed) =>
        chosen(mask).forEach((w) => ed.chain().setTextSelection(find(ed, `${w} text`).from).joinBackward().run()),
      ),
    );
  });
});
