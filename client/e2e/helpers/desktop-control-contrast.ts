import { expect, type Locator } from "@playwright/test";

export async function expectControlContrast(target: Locator, kind: "segment" | "switch") {
  const contrast = await target.evaluate((el, kind) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const luminance = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      // An invalid Canvas color silently keeps the previous style. Two seeds
      // distinguish that from any valid value (including either seed itself).
      ctx.fillStyle = "#000000";
      ctx.fillStyle = color;
      const parsed = ctx.fillStyle;
      ctx.fillStyle = "#ffffff";
      ctx.fillStyle = color;
      if (ctx.fillStyle !== parsed) throw new Error(`Cannot parse contrast color: ${color}`);
      ctx.fillRect(0, 0, 1, 1);
      const rgba = ctx.getImageData(0, 0, 1, 1).data;
      if (rgba[3] !== 255) throw new Error(`Contrast requires an opaque color: ${color}`);
      const channels = Array.from(rgba.slice(0, 3)).map((c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
    };
    const css = getComputedStyle(el);
    if (kind === "switch" && (parseFloat(css.borderTopWidth) === 0 || css.borderTopStyle === "none")) return 1;
    const fg = luminance(kind === "segment" ? css.outlineColor : css.borderTopColor);
    const backgrounds = kind === "segment"
      ? [css.backgroundColor, getComputedStyle(el.closest('[role="radiogroup"]')!).backgroundColor]
      : [css.getPropertyValue("--color-surface").trim()];
    return Math.min(...backgrounds.map((color) => {
      const bg = luminance(color);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    }));
  }, kind);
  expect(contrast, `${kind} boundary contrast`).toBeGreaterThanOrEqual(3);
}
