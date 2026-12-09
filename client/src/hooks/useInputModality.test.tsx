import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useInputModality } from "./useInputModality";

function Probe() {
  useInputModality();
  return null;
}

describe("useInputModality", () => {
  // @covers FR-01.38
  it("starts as pointer, turns keyboard on Tab and back on a touch", () => {
    render(<Probe />);
    expect(document.documentElement.dataset.modality).toBe("pointer");
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.documentElement.dataset.modality).toBe("keyboard");
    fireEvent.pointerDown(window);
    expect(document.documentElement.dataset.modality).toBe("pointer");
  });

  // @covers FR-01.38
  it("ignores keys that do not move the focus", () => {
    render(<Probe />);
    fireEvent.keyDown(window, { key: "a" });
    expect(document.documentElement.dataset.modality).toBe("pointer");
  });
});
