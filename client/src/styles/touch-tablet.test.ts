/*
 * The one place for the tablet rule (FR-01.38): paint at the mouse size, 44px invisible touch area.
 * The painted sizes and areas are measured in a browser (e2e/flows/tablet-density.spec.ts); this guards
 * the stylesheet text.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { TABLET_SCOPE } from "../lib/tabletScope";

const css = readFileSync(path.join(__dirname, "touch-tablet.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const switchCss = readFileSync(path.join(__dirname, "switch.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const index = readFileSync(path.join(__dirname, "..", "index.css"), "utf8");
const rule = (selector: string) => css.split("}").find((r) => r.includes(selector)) ?? "";

describe("tablet density stylesheet", () => {
  // @covers FR-01.38
  it("is imported after the global touch rules, so it wins at equal specificity", () => {
    expect(index.indexOf("touch-tablet.css")).toBeGreaterThan(index.indexOf("touch.css"));
  });

  // @covers FR-01.38
  it("keys every rule on touch and not the phone, so phone and mouse keep what they have", () => {
    const rules = css.replace(/@[^{]*\{/g, "").match(/[^{}]+(?=\{)/g) ?? [];
    expect(rules.length).toBeGreaterThan(20);
    for (const selector of rules) expect(selector.trim()).toContain(TABLET_SCOPE);
  });

  // @covers FR-01.38
  it("keeps two rows of wrapped pills far enough apart that their areas do not overlap", () => {
    expect(rule(".toggle-pills")).toMatch(/row-gap: 12px/);
  });

  // @covers FR-01.86
  it("keeps the chat message field at the touch-safe font size", () => {
    expect(rule(".chat-input")).toMatch(/font-size: 16px !important/);
  });

  // @covers FR-01.86
  it("sets the Remote Control connect line at the card's small text size", () => {
    expect(rule("env-rc-note")).toMatch(/font-size: 12px/);
  });

  // @covers FR-01.38
  it("keeps the show-more button under the output rows at 44px, so its halo stays out of the last row", () => {
    expect(rule(".env-more")).toMatch(/min-height: 44px/);
  });

  // @covers FR-01.38
  it("keeps the unchecked knob of a switch on its track", () => {
    // The base rule of switch.css does it for every switch; a role="switch" input also gets touch.css's halo ::before.
    const base = switchCss.split("}").find((r) => r.trim().startsWith("input.sw-switch[type=\"checkbox\"]::before")) ?? "";
    expect(base).toMatch(/transform: none/);
  });

  // @covers FR-01.38
  it("gives stacked rows no area beyond themselves", () => {
    for (const row of [".ft-node", ".ft-more", ".env-output"]) expect(rule(`${row}::before`)).toMatch(/content: none/);
    expect(css).not.toMatch(/\.sw-switch-row/);
    // artifact rows keep touch.css's 44px minimum and their ::before (the selected row's accent bar)
    expect(css).not.toMatch(/\.rec-node/);
  });
});
