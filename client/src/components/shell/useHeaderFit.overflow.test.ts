import { describe, expect, it } from "vitest";

import { rowOverflows } from "./useHeaderFit";

// A 400px row with 20px right padding: its content box ends at 380.
function row(endRight: number, marginRight = 0): HTMLElement {
  const inner = document.createElement("div");
  inner.style.paddingRight = "20px";
  inner.getBoundingClientRect = () => ({ right: 400 }) as DOMRect;
  const end = document.createElement("div");
  end.style.marginRight = `${marginRight}px`;
  end.getBoundingClientRect = () => ({ right: endRight }) as DOMRect;
  inner.appendChild(end);
  document.body.appendChild(inner);
  return inner;
}

// @covers FR-01.38
describe("header row overflow", () => {
  it("fits when the end cluster stops at the padding", () => {
    expect(rowOverflows(row(380))).toBe(false);
  });

  it("overflows when the end cluster slides into the padding", () => {
    expect(rowOverflows(row(392))).toBe(true);
  });

  it("allows a deliberate negative margin", () => {
    expect(rowOverflows(row(384, -4))).toBe(false);
  });
});
