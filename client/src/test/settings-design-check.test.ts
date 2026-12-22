/*
 * Design check, package B (FR-01.38): Settings like the prototype. Source-level guards for the parts a jsdom
 * render cannot see (the cascade is proven in a real browser by e2e/flows/design-check-settings.spec.ts).
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "..");
const read = (p: string) => readFileSync(path.join(src, p), "utf8");

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("B3 field borders", () => {
  // @covers FR-01.38
  it("the field frame token clears 3:1 against the white field fill", () => {
    const token = /--field-line:\s*(#[0-9A-Fa-f]{6})/.exec(read("styles/weather-deck.css"))?.[1];
    expect(token?.toLowerCase()).toBe("#8e847e");
    expect(contrast(token!, "#FFFFFF")).toBeGreaterThanOrEqual(3);
  });

  // @covers FR-01.38
  it("Settings fields and the Project settings input take that frame for a mouse and for touch", () => {
    const css = read("styles/settings-cards.css");
    expect(css).toMatch(/\.settings-card :is\(input[^{]*\{[^}]*border-color: var\(--field-line\) !important/);
    expect(css).toMatch(/html\[data-input="touch"\] :is\(\.settings-card[^{]*\{[^}]*border-color: var\(--field-line\) !important/);
    expect(read("styles/project-dialogs.css")).toMatch(/\.ps-input \{[^}]*border: 1px solid var\(--field-line\)/);
    expect(css).toMatch(/\.ps-input[^{]*\{[^}]*border-color: var\(--field-line\) !important/);
  });
});

describe("B4 phone fields are white", () => {
  // @covers FR-01.38
  it("no Settings component paints a field with the page ground", () => {
    const dir = path.join(src, "components/settings");
    const offenders = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
      .filter((f) => readFileSync(path.join(dir, f), "utf8").includes("var(--color-bg)"));
    expect(offenders).toEqual([]);
  });
});

describe("B1 side navigation", () => {
  const css = read("styles/shell.css");
  const active = /\.settings-side-row\[aria-current="page"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  // @covers FR-01.38
  it("the active row is a dark fill with white text and no teal edge", () => {
    expect(active).toContain("background: var(--g900)");
    expect(active).toMatch(/color: #fff/);
    expect(active).toMatch(/font-weight: 600/);
    expect(active).not.toContain("inset 3px");
    expect(css).toMatch(/\.settings-side-row\[aria-current="page"\] svg/);
  });
  // @covers FR-01.38
  it("the dark row keeps a visible focus ring", () => {
    expect(css).toMatch(/\.settings-side-row:focus-visible\s*\{[^}]*outline: 2px solid var\(--color-primary\)[^}]*outline-offset: 2px/);
  });
});

describe("B2 setting cards", () => {
  const css = read("styles/settings-cards.css");
  // @covers FR-01.38
  it("the card is at most 720px and centred with the navigation", () => {
    expect(css).toMatch(/\.settings-card-area\s*\{[^}]*720px/);
    expect(css).toMatch(/\.settings-cards\s*\{[^}]*justify-content: center/);
  });
  // @covers FR-01.38
  it("the title has its own header row with a hairline", () => {
    expect(css).toMatch(/\.settings-card > h2\s*\{[^}]*border-bottom: 1px solid var\(--color-border\)/);
  });
  // @covers FR-01.38
  it("inline rows stack only below 380px, so the reserved scrollbar gutter (10-17px of a 404px card) does not flip them", () => {
    expect(css).toMatch(/@container settings-card \(max-width: 380px\)\s*\{[^}]*\.settings-row--inline \{ display: flex/);
  });
});

describe("the settings body keeps its width when a section is tall enough to scroll", () => {
  // @covers FR-01.38
  it("the body reserves the scrollbar gutter (proven in a real browser by settings-no-layout-jump.spec.ts)", () => {
    expect(read("styles/settings-cards.css")).toMatch(/\.settings-scroll-body\s*\{[^}]*scrollbar-gutter: stable/);
    expect(read("pages/SettingsPage.tsx")).toMatch(/className="[^"]*\boverflow-y-auto settings-scroll-body\b[^"]*" data-testid="settings-scroll-body"/);
  });
});
