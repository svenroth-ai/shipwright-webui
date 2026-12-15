/** @covers FR-01.38 */
import { describe, expect, it } from "vitest";
import { MENU_LAYER_ID, menuLayer } from "./menuLayer";

describe("menuLayer", () => {
  it("is one labelled region, created once, kept out of aria-hidden by a live-region mark", () => {
    const a = menuLayer()!;
    const b = menuLayer()!;
    expect(a).toBe(b);
    expect(a.id).toBe(MENU_LAYER_ID);
    expect(a.getAttribute("role")).toBe("region");
    expect(a.getAttribute("aria-label")).toBe("Open menu");
    expect(a.getAttribute("aria-live")).toBe("off");
    expect(a.parentElement).toBe(document.body);
    expect(document.querySelectorAll(`#${MENU_LAYER_ID}`)).toHaveLength(1);
  });
});
