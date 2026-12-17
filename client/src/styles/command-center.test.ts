/*
 * command-center.css — AC2 (the palette is GLASS) + AC5 (density is
 * token-driven, no magic numbers) asserted at the stylesheet level. jsdom does
 * not apply CSS, so this reads the source and proves the recipe is present; the
 * pixels are pinned by the visual baseline (client/e2e/visual).
 */
import { describe, it, expect, beforeAll } from "vitest";

let css = "";

beforeAll(async () => {
  const fs = await import("node:fs" as string);
  const path = await import("node:path" as string);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const url = (await import("node:url" as string)) as any;
  const here = path.dirname(url.fileURLToPath((import.meta as any).url));
  css = fs.readFileSync(path.join(here, "command-center.css"), "utf8");
});

describe("command-center.css — the palette is GLASS (AC2)", () => {
  it(".cmd-palette references all four A03 glass tokens", () => {
    const palette = css.slice(css.indexOf(".cmd-palette {"));
    expect(palette).toContain("var(--glass-light)");
    expect(palette).toContain("var(--glass-filter)");
    expect(palette).toContain("var(--glass-light-line)");
    expect(palette).toContain("var(--sh-photo)");
  });

  // @covers FR-01.38
  it(".cmd-palette lays an opaque-enough white wash over the glass, so a black ground does not show through", () => {
    // --glass-light dips to .6 alpha mid-gradient; on a black scene that read as translucent gray with dark ink.
    const palette = css.slice(css.indexOf(".cmd-palette {"), css.indexOf("@supports"));
    const wash = palette.match(/background:\s*linear-gradient\(rgba\(255,\s*255,\s*255,\s*([\d.]+)\),\s*rgba\(255,\s*255,\s*255,\s*\1\)\),\s*var\(--glass-light\)/);
    expect(wash, "the palette background must stack a flat white wash above var(--glass-light)").not.toBeNull();
    const alpha = Number(wash![1]);
    // the wash over the gradient's lowest stop (.6): 1 - (1 - a) * (1 - .6) must reach 0.8
    expect(1 - (1 - alpha) * (1 - 0.6)).toBeGreaterThanOrEqual(0.8);
  });

  it("uses backdrop-filter (the frosted glass, not a flat tint)", () => {
    expect(css).toContain("backdrop-filter: var(--glass-filter)");
  });
});

describe("command-center.css — density is token-driven (AC5)", () => {
  it("defines density spacing tokens off data-density, not inline magic numbers", () => {
    expect(css).toContain('[data-density="compact"]');
    expect(css).toContain("--density-row-py");
    expect(css).toContain("--density-font");
  });
});

describe("command-center.css — a visible selection ring (AC4/AC7)", () => {
  it("renders an outline on the keyboard-selected item", () => {
    expect(css).toContain('[data-nav-selected="true"]');
    expect(css).toMatch(/outline:\s*2px solid/);
  });
});

describe("command-center.css — compact density pads the ROW, not its stretched title link (FR-01.38)", () => {
  // @covers FR-01.38
  it("keys the row padding on the container hook and keeps the title links out of the nav-item rule", () => {
    expect(css).toContain("[data-density-row]");
    expect(css).toContain("tr[data-density-row] > td");
    // the old selector reached the title link once data-nav-item moved onto it
    expect(css).not.toMatch(/\.density-surface\s+\[data-nav-item\]\s*\{/);
    expect(css).not.toContain("tr[data-nav-item]");
    for (const link of [".task-card-link", ".task-list-link", ".lc-name-link"]) {
      expect(css).toContain(link);
    }
  });
});
