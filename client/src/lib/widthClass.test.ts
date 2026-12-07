import { afterEach, describe, expect, it } from "vitest";

import { readInputMode, readWidthClass } from "./widthClass";
import { installViewport } from "../test/viewport";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

// @covers FR-01.38
describe("width classes", () => {
  it.each([
    [390, "compact"],
    [599, "compact"],
    [600, "medium"],
    [1199, "medium"],
    [1200, "expanded"],
    [1440, "expanded"],
  ])("%ipx is %s", (width, expected) => {
    restore = installViewport({ width });
    expect(readWidthClass()).toBe(expected);
  });

  it("follows the primary pointer for the input mode", () => {
    restore = installViewport({ width: 1440, touch: true });
    expect(readInputMode()).toBe("touch");
    restore();
    restore = installViewport({ width: 390, touch: false });
    expect(readInputMode()).toBe("mouse");
  });
});
