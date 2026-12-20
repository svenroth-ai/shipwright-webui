/*
 * CONTRAST of the chat card in the Mission middle column (FR-01.86, unit 3c, R-8).
 *
 * The card is `.ft-card.ft-term.mc-chat-place`: the reading surface (beige) with the DARK token set of the
 * `.ft-card` reset. It must never carry `.mc-op`, whose dark card flips the text tokens to light ones - light
 * text on the chat's light dock. Tokens are parsed from the stylesheets (editing a token re-drives the math),
 * method as in mission-a11y.contrast.test.ts. Text needs 4.5:1.
 *
 * @covers FR-01.86
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f: string) => readFileSync(path.join(dir, f), "utf8");
const WD = read("weather-deck.css");
const ON_PHOTO = read("on-photo.css");
const CHAT = read("chat.css");
const SLOT = readFileSync(path.join(dir, "..", "components", "external", "mission", "MissionChatMiddle.tsx"), "utf8");

type RGB = [number, number, number];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hex = (v: string): RGB => [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
const tok = (css: string, name: string): RGB => {
  const m = css.match(new RegExp(`--${esc(name)}\\s*:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token --${name} not found`);
  return hex(m[1]);
};
const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: RGB) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: RGB, b: RGB) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
function block(css: string, selectorStart: string): string {
  const m = css.match(new RegExp(`(?:^|\\n)${esc(selectorStart)}[^{]*\\{([^}]*)\\}`));
  if (!m) throw new Error(`CSS block "${selectorStart}" not found`);
  return m[1];
}

const SURFACE = tok(WD, "beige"); // .on-photo .ft-term { background: var(--surface-reading) } and --surface-reading: var(--beige)
const RESET = block(ON_PHOTO, ".on-photo :is(.card, .tcard"); // dark ink, line tokens
const DARKEN = block(ON_PHOTO, ".on-photo :is(.record, .artifact, .mc-op, .flightplan, .glass-card, .ft-card, .mc-side)"); // rule 3: body, muted, faint

describe("chat card in the Mission middle", () => {
  // @covers FR-01.86
  it("is the reading surface of the ft-card family and never .mc-op", () => {
    expect(SLOT).toMatch(/className="ft-card ft-term mc-chat-place"/);
    expect(SLOT).not.toMatch(/className="[^"]*\bmc-op\b/);
    expect(read("files-terminal.css")).toMatch(/\.on-photo \.ft-term \{\s*background: var\(--surface-reading\)/);
    expect(WD).toMatch(/--surface-reading:\s*var\(--beige\)/);
  });

  // @covers FR-01.86
  it.each([
    ["ink", RESET, "ink"],
    ["body", DARKEN, "body"],
    ["muted", DARKEN, "muted"],
  ])("%s text on the reading surface reaches 4.5:1", (_n, body, name) => {
    expect(contrast(tok(body, name), SURFACE)).toBeGreaterThanOrEqual(4.5);
  });

  // @covers FR-01.86
  it("the user bubble (white on the primary teal) and the error text on the surface reach 4.5:1", () => {
    const WHITE: RGB = tok(WD, "card");
    expect(contrast(WHITE, tok(WD, "btn-primary-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok(WD, "err"), SURFACE)).toBeGreaterThanOrEqual(4.5);
  });

  // @covers FR-01.86
  it("the new rules touch only .mc-chat-place and mirror the middle column's width rules", () => {
    const part = CHAT.slice(CHAT.indexOf("the chat in the Mission tab's middle column"));
    const selectors = [...part.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith("@media") && !s.startsWith("/*") && !s.includes("*/"));
    expect(selectors.length).toBeGreaterThan(0);
    for (const s of selectors) expect(s).toContain(".mc-chat-place");
    expect(part).toMatch(/min-width: 1200px[\s\S]*min-width: 360px/);
    expect(part).toMatch(/max-width: 1023px[\s\S]*width: 100%[\s\S]*min-width: 0/);
  });
});
