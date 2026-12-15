/** @covers FR-01.38 */
import { describe, expect, it } from "vitest";
import { MENU_LAYER_ID, menuIsOpen, menuLayer } from "./menuLayer";

describe("menuLayer", () => {
  // @covers FR-01.38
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

  // @covers FR-01.38
  it("reports an open menu only while a menu sits in the layer", () => {
    const layer = menuLayer()!;
    expect(menuIsOpen()).toBe(false);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    layer.appendChild(menu);
    expect(menuIsOpen()).toBe(true);
    menu.remove();
    expect(menuIsOpen()).toBe(false);
  });
});
