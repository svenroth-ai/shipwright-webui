import { expect, type Locator } from "@playwright/test";

export async function expectControlContrast(target: Locator, kind: "segment" | "switch") {
  const contrast = await target.evaluate((el, kind) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const rgbaOf = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    // A translucent background (the dark board toggle track) is laid over the opaque colours behind it. Where the page behind is a photo,
    // no single colour exists, so the track is judged over both black and white and the weaker result counts.
    const lumOf = (rgb: number[]) => {
      const ch = rgb.slice(0, 3).map((c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return ch[0]! * 0.2126 + ch[1]! * 0.7152 + ch[2]! * 0.0722;
    };
    const luminances = (color: string, owner: Element): number[] => {
      const layers = [rgbaOf(color)];
      for (let n: Element | null = owner.parentElement; n && layers[layers.length - 1]![3] !== 255; n = n.parentElement) layers.push(rgbaOf(getComputedStyle(n).backgroundColor));
      const bases = layers[layers.length - 1]![3] === 255 ? [[0, 0, 0, 255]] : [[0, 0, 0, 255], [255, 255, 255, 255]];
      return bases.map((base) => lumOf(layers.slice().reverse().reduce((under, over) => {
        const a = over[3]! / 255;
        return [0, 1, 2].map((i) => Math.round(over[i]! * a + under[i]! * (1 - a))).concat(255);
      }, base)));
    };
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
    // each colour is laid over what is behind ITS OWN element, so one translucent layer counts exactly once
    const group = el.closest('[role="radiogroup"]');
    const backgrounds: Array<[string, Element]> = kind === "segment"
      ? [[css.backgroundColor, el], [getComputedStyle(group!).backgroundColor, group!]]
      : [[css.getPropertyValue("--color-surface").trim(), el]];
    return Math.min(...backgrounds.flatMap(([color, owner]) => luminances(color, owner).map((bg) => (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05))));
  }, kind);
  expect(contrast, `${kind} boundary contrast`).toBeGreaterThanOrEqual(3);
}
