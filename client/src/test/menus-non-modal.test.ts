/**
 * Every Radix dropdown menu is non-modal and portalled into the menu landmark (FR-01.38): a modal menu hides the
 * page with aria-hidden while its controls stay in the tab order (axe aria-hidden-focus, serious), and a menu
 * portalled to the end of <body> sits outside every landmark (axe region). The arrow keys behind a non-modal menu
 * are fenced by isTypingContext (hooks/useKeyboardMap.ts).
 * @covers FR-01.38
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n) ? [p] : [];
  });
}
const FILES = sources(path.resolve(__dirname, "../components"));

describe("dropdown menus", () => {
  // @covers FR-01.38
  it("no DropdownMenu.Root is modal", () => {
    const bad = FILES.filter((f) => {
      const s = readFileSync(f, "utf8");
      return [...s.matchAll(/<DropdownMenu\.Root\b[^>]*>/g)].some((m) => !m[0].includes("modal={false}"));
    });
    expect(bad.map((f) => path.basename(f))).toEqual([]);
  });

  // @covers FR-01.38
  it("every DropdownMenu.Portal goes into the menu layer", () => {
    const bad = FILES.filter((f) => /<DropdownMenu\.Portal>/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => path.basename(f))).toEqual([]);
  });
});
