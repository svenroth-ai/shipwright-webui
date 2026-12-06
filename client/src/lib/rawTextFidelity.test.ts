/*
 * rawTextFidelity.test.ts — a SKILL.md survives the plain-text surface byte for
 * byte (FR-01.81).
 */
import { describe, expect, it } from "vitest";

import { fromSurfaceText, toSurfaceText } from "./rawTextFidelity";
import { SKILL_MD_SAMPLES } from "../test/fixtures/skillMdSamples";

/** What a real textarea does to a value that is assigned to it. */
function throughTextarea(value: string): string {
  const el = document.createElement("textarea");
  el.value = value;
  return el.value;
}

describe("rawTextFidelity", () => {
  // @covers FR-01.81
  it.each(Object.entries(SKILL_MD_SAMPLES))("%s: open and save without a change is the loaded text, through a real textarea", (_name, text) => {
    const shown = throughTextarea(toSurfaceText(text));
    expect(fromSurfaceText(text, shown)).toBe(text);
  });

  // @covers FR-01.81
  it.each(Object.entries(SKILL_MD_SAMPLES))("%s: one changed line leaves every other character as it was", (_name, text) => {
    const surface = toSurfaceText(text);
    const edited = surface.replace("hard wrapped over two lines", "hard wrapped over 2 lines");
    expect(fromSurfaceText(text, throughTextarea(edited))).toBe(text.replace("hard wrapped over two lines", "hard wrapped over 2 lines"));
  });

  // @covers FR-01.81
  it("a new line in a CRLF file gets CRLF, and an edit that is reverted gives the loaded text again", () => {
    const text = SKILL_MD_SAMPLES.bomCrlf;
    const surface = toSurfaceText(text);
    expect(surface.includes("\r")).toBe(false);
    expect(surface.charCodeAt(0)).not.toBe(0xfeff);
    const added = surface.replace("end.\n", "end.\nnew line\n");
    expect(fromSurfaceText(text, added)).toBe(text.replace("end.\r\n", "end.\r\nnew line\r\n"));
    expect(fromSurfaceText(text, added.replace("end.\nnew line\n", "end.\n"))).toBe(text);
  });

  // @covers FR-01.81
  it("mixed endings: unchanged lines keep their own ending, new lines get the most common one", () => {
    const text = "a\r\nb\nc\nd\r\n";
    expect(fromSurfaceText(text, "a\nb\nc\nd\n")).toBe(text);
    expect(fromSurfaceText(text, "a\nx\nb\nc\nd\n")).toBe("a\r\nx\r\nb\nc\nd\r\n");
    expect(fromSurfaceText(text, "a\nb\nd\n")).toBe("a\r\nb\nd\r\n");
  });

  // @covers FR-01.81
  it("mixed endings: a line changed in place keeps its own ending", () => {
    expect(fromSurfaceText("a\r\nb\nc\n", "A\nb\nc\n")).toBe("A\r\nb\nc\n");
    expect(fromSurfaceText("a\r\nb\r\nc\n", "a\nb\nC\n")).toBe("a\r\nb\r\nC\n");
  });

  // @covers FR-01.81
  it("repeated lines stay stable when one of them is removed, and the trailing newline follows the text", () => {
    const text = "- x\r\n- x\r\n- x\r\n";
    expect(fromSurfaceText(text, "- x\n- x\n")).toBe("- x\r\n- x\r\n");
    expect(fromSurfaceText(text, "- x\n- x\n- x")).toBe("- x\r\n- x\r\n- x");
    expect(fromSurfaceText("one", "one\ntwo")).toBe("one\ntwo");
  });
});
