import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PageHead } from "../common/PageHead";
import { SEARCH_DEBOUNCE_MS } from "./HeaderSearch";
import { pickFitLevel, TWO_ROW_LEVEL } from "./useHeaderFit";

afterEach(() => vi.useRealTimers());

function Screen({ onChange }: { onChange: (v: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <PageHead
      title="Board"
      testId="head"
      actions={<button type="button">New</button>}
      search={{
        value,
        onChange: (v) => {
          setValue(v);
          onChange(v);
        },
        label: "Search tasks",
        testId: "q",
      }}
    />
  );
}

const toggle = () => screen.getByTestId("q-toggle");

// @covers FR-01.38
describe("header search", () => {
  it("is the right-most control and opens a focused field", () => {
    render(<Screen onChange={() => {}} />);
    const end = toggle().parentElement!;
    expect(end.lastElementChild).toBe(toggle());
    expect(screen.queryByTestId("q")).toBeNull();
    fireEvent.click(toggle());
    expect(screen.getByTestId("q")).toHaveFocus();
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("head").dataset.search).toBe("open");
  });

  it("debounces typing", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<Screen onChange={onChange} />);
    fireEvent.click(toggle());
    fireEvent.change(screen.getByTestId("q"), { target: { value: "bill" } });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
    expect(onChange).toHaveBeenLastCalledWith("bill");
  });

  it("Escape right after typing clears, closes, returns focus and never re-applies the keystroke", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<Screen onChange={onChange} />);
    fireEvent.click(toggle());
    fireEvent.change(screen.getByTestId("q"), { target: { value: "bill" } });
    fireEvent.keyDown(screen.getByTestId("q"), { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 3);
    });
    expect(onChange.mock.calls).toEqual([[""]]);
    expect(screen.queryByTestId("q")).toBeNull();
    expect(toggle()).toHaveFocus();
  });

  it("the close button and the magnifier close it too", () => {
    render(<Screen onChange={() => {}} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(screen.queryByTestId("q")).toBeNull();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(screen.queryByTestId("q")).toBeNull();
  });
});

// @covers FR-01.38
describe("header fit levels", () => {
  it("stops at the first level that fits and never goes past the two-row layout", () => {
    expect(pickFitLevel(() => false)).toBe(0);
    expect(pickFitLevel((level) => level < 2)).toBe(2);
    expect(pickFitLevel(() => true)).toBe(TWO_ROW_LEVEL);
  });
});
