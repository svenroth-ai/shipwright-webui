/*
 * BoardSearchInput — debounced filter box. iterate-2026-12-02-board-task-state-
 * search-triage-perf.
 */
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BoardSearchInput, SEARCH_DEBOUNCE_MS } from "./BoardSearchInput";

function Harness({ onCommit }: { onCommit: (v: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <>
      <BoardSearchInput
        value={value}
        onChange={(v) => {
          onCommit(v);
          setValue(v);
        }}
      />
      <button type="button" onClick={() => setValue("")} data-testid="external-reset">
        reset
      </button>
    </>
  );
}

describe("BoardSearchInput", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // @covers FR-01.01
  it("debounces: only the settled value is pushed, not every keystroke", () => {
    const commit = vi.fn();
    render(<Harness onCommit={commit} />);
    const input = screen.getByTestId("board-search-input");
    fireEvent.change(input, { target: { value: "l" } });
    fireEvent.change(input, { target: { value: "lo" } });
    fireEvent.change(input, { target: { value: "login" } });
    expect(commit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith("login");
  });

  // @covers FR-01.01
  it("Escape and the × button clear immediately", () => {
    const commit = vi.fn();
    render(<Harness onCommit={commit} />);
    const input = screen.getByTestId("board-search-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "abc" } });
    act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1));
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(commit).toHaveBeenLastCalledWith("");
    fireEvent.change(input, { target: { value: "zzz" } });
    fireEvent.click(screen.getByTestId("board-search-clear"));
    expect(input.value).toBe("");
    act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1));
    expect(commit).toHaveBeenLastCalledWith("");
  });

  // @covers FR-01.01
  it("mirrors an external reset (e.g. 'clear all filters') back into the box", () => {
    render(<Harness onCommit={vi.fn()} />);
    const input = screen.getByTestId("board-search-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "abc" } });
    act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1));
    fireEvent.click(screen.getByTestId("external-reset"));
    expect(input.value).toBe("");
  });
});
