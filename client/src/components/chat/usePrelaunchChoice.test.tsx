/* usePrelaunchChoice — a "Default" chosen before the start is confirmed by the model the process runs it as (FR-01.86). */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { usePrelaunchChoice } from "./usePrelaunchChoice";

const meta = (over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
afterEach(() => sessionStorage.clear());

describe("a prelaunch choice of Default", () => {
  // @covers FR-01.86
  it("asks for nothing once the started process names the default model's id", () => {
    const { result, rerender } = renderHook(({ m }) => usePrelaunchChoice("t", true, m, vi.fn()), { initialProps: { m: meta() } });
    act(() => result.current.choose({ type: "set_model", model: null }));
    rerender({ m: meta({ model: "claude-sonnet-5-5", sessionId: "s", startedOnDefault: true }) });
    expect(result.current.notConfirmed).toBe(false);
  });

  // @covers FR-01.86
  it("asks again where another tab chose a model and started the chat", () => {
    const { result, rerender } = renderHook(({ m }) => usePrelaunchChoice("t", true, m, vi.fn()), { initialProps: { m: meta() } });
    act(() => result.current.choose({ type: "set_model", model: null }));
    rerender({ m: meta({ model: "claude-opus-5-5", sessionId: "s", startedOnDefault: false }) });
    expect(result.current.notConfirmed).toBe(true);
    expect(sessionStorage.getItem("chat:prelaunch:t")).toContain("model");
  });

  // @covers FR-01.86
  it("still asks before a start where another model is stored", () => {
    const { result, rerender } = renderHook(({ m }) => usePrelaunchChoice("t", true, m, vi.fn()), { initialProps: { m: meta() } });
    act(() => result.current.choose({ type: "set_model", model: null }));
    rerender({ m: meta({ model: "opus" }) });
    expect(result.current.notConfirmed).toBe(true);
  });
});
