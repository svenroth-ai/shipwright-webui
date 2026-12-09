/**
 * Class fence for the Triage row layout (iterate-2026-11-13-triage-rows-round3;
 * the shared row since FR-01.38). jsdom has no layout engine, so the
 * real-browser proof lives in e2e/flows/triage-lanes-rows.spec.ts; this pins the
 * rules that make the title stand still when the hover buttons appear.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), name), "utf8");
const css = read("triage-rows.css");
const shared = read("row-card.css");

// @covers FR-01.30
describe("triage-rows.css — a fixed action zone, the title never reflows", () => {
  it("reserves an empty action zone between title and meta in wide rows", () => {
    expect(css).toMatch(/@container rowc \(min-width: 68rem\)/);
    expect(css).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) 29rem 16\.5rem/);
    expect(css).toMatch(/grid-template-areas:\s*"main zone meta"/);
  });

  it("falls back to the three dots below 68rem", () => {
    expect(css).toMatch(/@container rowc \(min-width: 48rem\) and \(max-width: 67\.99rem\)/);
  });

  it("hides the buttons with visibility (the zone stays) and shows them on hover, focus or an open popover", () => {
    expect(shared).toMatch(/\.rowc\[data-zone\] \.rowc-zone \{ display: flex; visibility: hidden; \}/);
    expect(shared).toContain('.rowc[data-zone]:is(:hover, :focus-within, :has([aria-expanded="true"])) .rowc-zone { visibility: visible; }');
  });

  it("does not pad or re-wrap the title on hover", () => {
    expect(css).not.toMatch(/\.triage-row:hover \.triage-row-title/);
  });
});
