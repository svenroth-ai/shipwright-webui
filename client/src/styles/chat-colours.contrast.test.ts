/*
 * CONTRAST of the chat in both appearances (FR-01.86, AC 9, E-1, E-7, E-8).
 *
 * The two token blocks are parsed out of chat-tokens.css (editing a value re-drives the math), WCAG ratios are
 * computed for the pairs the acceptance criterion names: every text colour reaches 4.5:1 against the ground it
 * sits on, and the border of the message box, the pills and Deny, and the focus ring, reach 3:1. The user bubble
 * against the reading ground is deliberately weak (about 1.3) and is not tested as text.
 *
 * @covers FR-01.86
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const TOKENS = readFileSync(path.join(dir, "chat-tokens.css"), "utf8");
const CHAT = readFileSync(path.join(dir, "chat.css"), "utf8");

type RGB = [number, number, number];
type Block = Record<string, string>;

function parseBlock(appearance: "dark" | "light"): Block {
  const m = TOKENS.match(new RegExp(`\\[data-chat-appearance="${appearance}"\\]\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`token block ${appearance} not found`);
  const out: Block = {};
  for (const d of m[1].matchAll(/--chat-([a-z-]+):\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  return out;
}

/** "#rrggbb" or "rgba(r, g, b, a)" to a colour; a translucent colour is laid over `under`. */
function colour(value: string, under: RGB): RGB {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as RGB;
  const rgba = value.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (!rgba) throw new Error(`unreadable colour ${value}`);
  const a = Number(rgba[4]);
  return [1, 2, 3].map((i, k) => Math.round(Number(rgba[i]) * a + under[k] * (1 - a))) as RGB;
}
const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: RGB) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: RGB, b: RGB) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const BLACK: RGB = [0, 0, 0];
const GROUNDS = ["ground", "dock", "card"] as const;
const TEXT = ["ink", "body", "muted", "faint", "link", "err"] as const;

describe.each(["dark", "light"] as const)("chat colours, %s", (appearance) => {
  const t = parseBlock(appearance);
  const c = (name: string, under: RGB = BLACK) => colour(t[name], under);
  const ground = (g: string) => c(g);

  // @covers FR-01.86
  it.each(GROUNDS.flatMap((g) => TEXT.map((n) => [n, g] as const)))("text %s on the %s reaches 4.5:1", (name, g) => {
    expect(ratio(c(name), ground(g))).toBeGreaterThanOrEqual(4.5);
  });

  // @covers FR-01.86
  it("the user's text on the bubble, the button text on the button, the code on the code block reach 4.5:1", () => {
    expect(ratio(c("ink"), c("bubble"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("btn-ink"), c("btn"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("code-ink"), c("code"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("code-muted"), c("code"))).toBeGreaterThanOrEqual(4.5);
  });

  // @covers FR-01.86
  it("a link in the user's own bubble reaches 4.5:1 against the bubble", () => {
    expect(ratio(c("link"), c("bubble"))).toBeGreaterThanOrEqual(4.5);
  });

  // @covers FR-01.86
  it("inline code, the permission preview and the error tint keep their text readable", () => {
    for (const g of GROUNDS) {
      const inline = c("inline", ground(g));
      expect(ratio(c("ink"), inline)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c("body"), inline)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c("err"), c("err-tint", ground(g)))).toBeGreaterThanOrEqual(4.5);
    }
  });

  // @covers FR-01.86
  it("every pair the stylesheet really draws reaches 4.5:1: the queued note on the bubble, ink on the warn tint, text on the highlighted menu item, the glyphs on the error, ink and the stop grounds", () => {
    expect(ratio(c("muted"), c("bubble"))).toBeGreaterThanOrEqual(4.5); // .chat-queued inside the bubble
    for (const g of GROUNDS) expect(ratio(c("ink"), c("warn-tint", ground(g)))).toBeGreaterThanOrEqual(4.5); // .chat-notice[data-level="warn"]
    const highlighted = c("line", c("card")); // [data-highlighted] and .chat-cmd[data-active] sit on the card
    for (const text of ["ink", "muted", "body"]) expect(ratio(c(text), highlighted)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("ground"), c("ink"))).toBeGreaterThanOrEqual(4.5); // the Stop button and the thumbnail-remove glyph
  });

  // @covers FR-01.86
  it("the keyboard cue of a highlighted menu item or command (a ring in the focus token) reaches 3:1 on the item and on the card", () => {
    expect(ratio(c("focus"), c("line", c("card")))).toBeGreaterThanOrEqual(3);
    expect(ratio(c("focus"), c("card"))).toBeGreaterThanOrEqual(3);
  });

  // @covers FR-01.86
  it("the accent, used as the check in a menu and the mark of a chosen option (on the card or its tint), reaches 4.5:1, and as the border of a card 3:1 on every ground", () => {
    expect(ratio(c("accent"), c("card"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c("accent"), c("accent-tint", c("card")))).toBeGreaterThanOrEqual(4.5);
    for (const g of GROUNDS) expect(ratio(c("accent"), ground(g))).toBeGreaterThanOrEqual(3);
  });

  // @covers FR-01.86
  it("the border of the message box, the pills and Deny reaches 3:1 on every ground it sits on", () => {
    for (const g of GROUNDS) expect(ratio(c("ctl"), ground(g))).toBeGreaterThanOrEqual(3);
  });

  // @covers FR-01.86
  it("the focus ring reaches 3:1 on every ground (E-8)", () => {
    for (const g of GROUNDS) expect(ratio(c("focus"), ground(g))).toBeGreaterThanOrEqual(3);
    expect(ratio(c("focus"), c("bubble"))).toBeGreaterThanOrEqual(3);
  });

  // @covers FR-01.86
  it("the code block is dark in both variants and the bubble is deliberately weak against the ground", () => {
    expect(lum(c("code"))).toBeLessThan(0.05);
    expect(ratio(c("bubble"), c("ground"))).toBeLessThan(1.6);
  });
});

describe("chat.css: what the contrast test relies on is in the stylesheet", () => {
  const css = CHAT.replace(/\/\*[\s\S]*?\*\//g, "");

  // @covers FR-01.86
  it("the Markdown overrides cover replies AND plans, including tables, headings and the small headings", () => {
    for (const part of ["a", ":not(pre) > code", "table th", ":is(h1, h2)", ":is(h5, h6)", "blockquote", "hr"]) {
      expect(css, part).toContain(`:is(.chat-text, .chat-plan-body) .markdown-body ${part}`);
    }
    expect(css).toMatch(/table th \{ background-color: var\(--chat-inline\); color: var\(--chat-ink\); \}/);
    expect(css).toMatch(/:is\(h1, h2\) \{ border-bottom-color: var\(--chat-line-strong\); \}/);
    expect(css).not.toMatch(/(?<!, \.chat-plan-body\) )\.chat-text \.markdown-body/);
  });

  // @covers FR-01.86
  it("the header band re-points the focus, the tablet ground and the hover ground of its buttons", () => {
    const band = css.match(/\.ft-term\[data-chat-appearance\] \.ft-head, [^{]*\{([^}]*)\}/)![1];
    expect(band).toContain("--focus: 0 0 0 2px var(--chat-focus)");
    expect(band).toContain("--g100: var(--chat-card)");
    expect(css).toMatch(/\.ft-maximize:hover \{ background: var\(--chat-line\); \}/);
  });

  // @covers FR-01.86
  it("a queued bubble keeps its text contrast (no opacity), a highlighted item carries a ring, the running group pulses the chevron and never the text", () => {
    expect(css.match(/\.chat-bubble\[data-queued\] \{([^}]*)\}/)![1]).not.toMatch(/opacity/);
    expect(css).toMatch(/\.chat-menu-item\[data-highlighted\] \{[^}]*box-shadow: inset 0 0 0 2px var\(--chat-focus\)/);
    expect(css).toMatch(/\.chat-cmd\[data-active\] \{[^}]*box-shadow: inset 0 0 0 2px var\(--chat-focus\)/);
    expect(css).toMatch(/\.chat-group\[data-live\] \.chat-chev \{ animation: motion-pulse/);
    expect(css).not.toMatch(/\.chat-act-text \{[^}]*animation/);
    expect(css).not.toMatch(/\.chat-group\[data-live\] \.chat-act-text \{[^}]*animation/);
  });

  // @covers FR-01.86
  it("the page-level notice and the loading line inside the card read chat tokens", () => {
    expect(css).toMatch(/\.ft-term\[data-chat-appearance\] \.chat-view-notice \{[^}]*var\(--chat-ink\)/);
    expect(css).toMatch(/\.ft-term\[data-chat-appearance\] \.chat-loading \{ color: var\(--chat-muted\); \}/);
  });
});

describe("chat.css reads the tokens and writes no colour of its own (E-1)", () => {
  // @covers FR-01.86
  it("every colour property of chat.css uses a --chat-* custom property", () => {
    const css = CHAT.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/);
    expect(css).not.toMatch(/(?<![-\w])(?:white|black)(?![-\w])/);
    const used = new Set([...css.matchAll(/var\(--chat-([a-z-]+)\)/g)].map((m) => m[1]));
    const dark = parseBlock("dark");
    const light = parseBlock("light");
    for (const name of used) {
      expect(dark, `--chat-${name} in dark`).toHaveProperty(name);
      expect(light, `--chat-${name} in light`).toHaveProperty(name);
    }
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });
});
