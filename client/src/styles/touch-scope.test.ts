/*
 * The phone/tablet stylesheets must not reach a mouse desktop (FR-01.38):
 * every rule keys on the touch or phone attribute of <html>. Exceptions are
 * listed here on purpose. (A narrow mouse window counts as the phone layout.)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Hidden by default, shown only by the touch rail. */
const UNSCOPED = new Set([".sw-rail-label"]);
const SCOPE = /^html\[data-(input="touch"|width="compact")\]/;

/** Selectors of a stylesheet, split at top-level commas. */
function selectors(css: string): string[] {
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@media[^{]*\{/g, "")
    .match(/[^{}]+(?=\{)/g) ?? [];
  return rules.flatMap((rule) => {
    const out: string[] = [];
    let depth = 0;
    let current = "";
    for (const ch of rule) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        out.push(current);
        current = "";
      } else current += ch;
    }
    return [...out, current].map((s) => s.trim()).filter(Boolean);
  });
}

describe("phone and tablet stylesheets", () => {
  // @covers FR-01.38
  it.each(["touch-elements.css", "touch-chrome.css"])("%s keys every rule on touch or phone", (file) => {
    const all = selectors(readFileSync(path.join(__dirname, file), "utf8"));
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter((s) => !SCOPE.test(s) && !UNSCOPED.has(s))).toEqual([]);
  });
});
