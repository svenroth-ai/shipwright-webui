import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BLOCKED_CLEAR_MS, SPEECH_NOTE_KEY, useChatSpeech, type RecognitionCtor } from "./useChatSpeech";

class FakeRec {
  static last: FakeRec;
  lang = ""; continuous = false; interimResults = false;
  onresult: ((e: never) => void) | null = null; onerror: ((e: { error?: string }) => void) | null = null; onend: (() => void) | null = null;
  started = false;
  constructor() { FakeRec.last = this; }
  start() { this.started = true; }
  stop() { this.started = false; this.onend?.(); }
}
const env = { ctor: FakeRec as unknown as RecognitionCtor, secure: true };

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("useChatSpeech", () => {
  // @covers FR-01.86
  it("is unsupported without the browser API or outside a secure context (no button is rendered)", () => {
    expect(renderHook(() => useChatSpeech(() => undefined, { ctor: undefined, secure: true })).result.current.supported).toBe(false);
    expect(renderHook(() => useChatSpeech(() => undefined, { ctor: env.ctor, secure: false })).result.current.supported).toBe(false);
    expect(renderHook(() => useChatSpeech(() => undefined, env)).result.current.supported).toBe(true);
  });

  // @covers FR-01.86
  it("the first use shows the privacy note, confirming it starts and remembers; the second use starts at once", () => {
    const onText = vi.fn();
    const { result } = renderHook(() => useChatSpeech(onText, env));
    act(() => result.current.toggle());
    expect(result.current.noteOpen).toBe(true);
    expect(result.current.listening).toBe(false);
    act(() => result.current.confirmNote());
    expect(result.current.listening).toBe(true);
    expect(localStorage.getItem(SPEECH_NOTE_KEY)).toBe("seen");
    act(() => FakeRec.last.onresult?.({ results: [[{ transcript: "hello there" }]] } as never));
    expect(onText).toHaveBeenCalledWith("hello there");
    act(() => result.current.toggle()); // stop
    expect(result.current.listening).toBe(false);
    act(() => result.current.toggle());
    expect(result.current.noteOpen).toBe(false);
    expect(result.current.listening).toBe(true);
  });

  // @covers FR-01.86
  it("a blocked microphone sets the notice; it can be dismissed and clears itself", () => {
    localStorage.setItem(SPEECH_NOTE_KEY, "seen");
    const { result } = renderHook(() => useChatSpeech(() => undefined, env));
    act(() => result.current.toggle());
    act(() => FakeRec.last.onerror?.({ error: "not-allowed" }));
    expect(result.current.blocked).toBe(true);
    expect(result.current.listening).toBe(false);
    act(() => result.current.dismissBlocked());
    expect(result.current.blocked).toBe(false);
    act(() => result.current.toggle());
    act(() => FakeRec.last.onerror?.({ error: "not-allowed" }));
    expect(result.current.blocked).toBe(true);
    act(() => { vi.advanceTimersByTime(BLOCKED_CLEAR_MS + 10); });
    expect(result.current.blocked).toBe(false);
  });
});
