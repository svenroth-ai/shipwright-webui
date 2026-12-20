/*
 * useAppearanceSignals - the shared wiring of the four appearance signals (FR-01.44, FR-01.86, E-2):
 * a tab that becomes visible asks Claude's theme again and a hidden one does not; after unmount no event
 * and no late answer calls back; `enabled` turning true re-resolves at once; one provider = one fetch.
 */
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setAppearancePref } from "./terminalPrefs";

const fetchClaudeTheme = vi.fn<() => Promise<{ theme: string | null }>>();
vi.mock("./terminalAppearanceApi", () => ({ fetchClaudeTheme: () => fetchClaudeTheme() }));

import { ChatAppearanceProvider, useSharedChatAppearance } from "../hooks/useChatAppearance";
import { useAppearanceSignals } from "./useAppearanceSignals";

const visibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  localStorage.clear();
  fetchClaudeTheme.mockReset();
  fetchClaudeTheme.mockResolvedValue({ theme: null });
});
afterEach(() => {
  // @ts-expect-error the own property goes, the prototype's getter is back
  delete document.visibilityState;
});

describe("useAppearanceSignals", () => {
  // @covers FR-01.86
  it("a visibilitychange to visible fetches Claude's theme again, a hidden one does not", async () => {
    renderHook(() => useAppearanceSignals(() => undefined));
    expect(fetchClaudeTheme).toHaveBeenCalledTimes(1); // on mount
    await act(async () => visibility("hidden"));
    expect(fetchClaudeTheme).toHaveBeenCalledTimes(1);
    await act(async () => visibility("visible"));
    expect(fetchClaudeTheme).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.86
  it("after unmount no event calls back, and a late answer of the fetch does not either", async () => {
    let answer: (v: { theme: string | null }) => void = () => undefined;
    fetchClaudeTheme.mockReturnValue(new Promise((res) => { answer = res; }));
    const cb = vi.fn();
    const { unmount } = renderHook(() => useAppearanceSignals(cb));
    cb.mockClear(); // the synchronous resolution at the start of the effect
    unmount();
    act(() => setAppearancePref("light"));
    window.dispatchEvent(new StorageEvent("storage", { key: "shipwright.terminal.appearance" }));
    visibility("visible");
    await act(async () => { answer({ theme: "light" }); });
    expect(cb).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("when `enabled` turns true it re-resolves at once, and not before", () => {
    const cb = vi.fn();
    const { rerender } = renderHook(({ on }) => useAppearanceSignals(cb, on), { initialProps: { on: false } });
    expect(cb).not.toHaveBeenCalled();
    expect(fetchClaudeTheme).not.toHaveBeenCalled();
    rerender({ on: true });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("one resolution per page", () => {
  function Reader({ id }: { id: string }) {
    return <span data-testid={id}>{useSharedChatAppearance()}</span>;
  }

  // @covers FR-01.86
  it("two readers under one provider share one fetch and always agree", async () => {
    const { getByTestId } = render(<ChatAppearanceProvider enabled><Reader id="home" /><Reader id="mission" /></ChatAppearanceProvider>);
    expect(fetchClaudeTheme).toHaveBeenCalledTimes(1);
    expect(getByTestId("home").textContent).toBe("dark");
    await act(async () => setAppearancePref("light"));
    expect(getByTestId("home").textContent).toBe("light");
    expect(getByTestId("mission").textContent).toBe("light");
    expect(fetchClaudeTheme).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a reader without a provider resolves for itself", async () => {
    const { getByTestId } = render(<Reader id="lone" />);
    await act(async () => setAppearancePref("light"));
    expect(getByTestId("lone").textContent).toBe("light");
  });
});
