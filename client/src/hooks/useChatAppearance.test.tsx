/*
 * useChatAppearance - the chat resolves the terminal's one Appearance setting and re-resolves on the
 * same four signals (FR-01.86, E-2): Claude-theme fetch, same-tab change event, `storage`, and
 * `prefers-color-scheme`.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLAUDE_THEME_CACHE_KEY, setAppearancePref, TERMINAL_APPEARANCE_KEY } from "../lib/terminalPrefs";

const fetchClaudeTheme = vi.fn<() => Promise<{ theme: string | null }>>();
vi.mock("../lib/terminalAppearanceApi", () => ({ fetchClaudeTheme: () => fetchClaudeTheme() }));

import { useChatAppearance } from "./useChatAppearance";

interface FakeMq { matches: boolean; listeners: Array<() => void>; addEventListener: (t: string, l: () => void) => void; removeEventListener: (t: string, l: () => void) => void }
function installMatchMedia(dark: boolean): FakeMq {
  const mq: FakeMq = {
    matches: dark,
    listeners: [],
    addEventListener: (_t, l) => { mq.listeners.push(l); },
    removeEventListener: (_t, l) => { mq.listeners = mq.listeners.filter((x) => x !== l); },
  };
  vi.stubGlobal("matchMedia", () => mq);
  window.matchMedia = (() => mq) as unknown as typeof window.matchMedia;
  return mq;
}

beforeEach(() => {
  localStorage.clear();
  fetchClaudeTheme.mockReset();
  fetchClaudeTheme.mockResolvedValue({ theme: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
  // @ts-expect-error the stand-in is removed again
  delete window.matchMedia;
});

describe("useChatAppearance", () => {
  // @covers FR-01.86
  it("resolves like the terminal: the default (auto, no Claude theme) is dark", () => {
    const { result } = renderHook(() => useChatAppearance());
    expect(result.current).toBe("dark");
  });

  // @covers FR-01.86
  it("a stored light preference resolves to light, and it works without matchMedia", () => {
    localStorage.setItem(TERMINAL_APPEARANCE_KEY, "light");
    expect(window.matchMedia).toBeUndefined();
    const { result } = renderHook(() => useChatAppearance());
    expect(result.current).toBe("light");
  });

  // @covers FR-01.86
  it("signal 2: the same-tab change event from the Settings toggle", () => {
    const { result } = renderHook(() => useChatAppearance());
    act(() => setAppearancePref("light"));
    expect(result.current).toBe("light");
    act(() => setAppearancePref("dark"));
    expect(result.current).toBe("dark");
  });

  // @covers FR-01.86
  it("signal 3: a storage event from another tab", () => {
    const { result } = renderHook(() => useChatAppearance());
    act(() => {
      localStorage.setItem(TERMINAL_APPEARANCE_KEY, "light");
      window.dispatchEvent(new StorageEvent("storage", { key: TERMINAL_APPEARANCE_KEY }));
    });
    expect(result.current).toBe("light");
  });

  // @covers FR-01.86
  it("signal 4: the OS light/dark change while the setting follows the system", () => {
    localStorage.setItem(TERMINAL_APPEARANCE_KEY, "system");
    const mq = installMatchMedia(true);
    const { result } = renderHook(() => useChatAppearance());
    expect(result.current).toBe("dark");
    act(() => { mq.matches = false; mq.listeners.forEach((l) => l()); });
    expect(result.current).toBe("light");
  });

  // @covers FR-01.86
  it("signal 1: the Claude theme fetched on mount drives auto, and is cached", async () => {
    fetchClaudeTheme.mockResolvedValue({ theme: "light-daltonized" });
    const { result } = renderHook(() => useChatAppearance());
    expect(result.current).toBe("dark");
    await waitFor(() => expect(result.current).toBe("light"));
    expect(localStorage.getItem(CLAUDE_THEME_CACHE_KEY)).toBe("light-daltonized");
  });

  // @covers FR-01.86
  it("a disabled hook listens to nothing", () => {
    const { result } = renderHook(() => useChatAppearance(false));
    act(() => setAppearancePref("light"));
    expect(result.current).toBe("dark");
    expect(fetchClaudeTheme).not.toHaveBeenCalled();
  });
});
