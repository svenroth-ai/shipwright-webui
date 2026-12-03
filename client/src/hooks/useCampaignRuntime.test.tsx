import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useCampaignRuntime } from "./useCampaignRuntime";

const settings = vi.hoisted(() => ({ data: undefined as Record<string, unknown> | undefined }));
vi.mock("./useSettings", () => ({ useSettings: () => ({ data: settings.data }) }));

describe("useCampaignRuntime", () => {
  beforeEach(() => {
    settings.data = undefined;
  });

  // @covers FR-01.33
  it("offers no choice and sends nothing in light (pure Codex) mode", () => {
    settings.data = { codexIntegrationMode: "light", codexAvailability: "both" };
    const { result } = renderHook(() => useCampaignRuntime());
    expect(result.current.selectable).toBe(false);
    expect(result.current.effective).toBeUndefined();
  });

  // @covers FR-01.33
  it("offers the choice in codextender mode with both runtimes", () => {
    settings.data = { codexIntegrationMode: "codextender", codexAvailability: "both" };
    const { result } = renderHook(() => useCampaignRuntime());
    expect(result.current.selectable).toBe(true);
    expect(result.current.effective).toBe("claude");
    act(() => result.current.setRuntime("codex"));
    expect(result.current.effective).toBe("codex");
  });

  // @covers FR-01.33
  it("seeds from runtimeDefault", () => {
    settings.data = { codexIntegrationMode: "codextender", codexAvailability: "both", runtimeDefault: "codex" };
    const { result } = renderHook(() => useCampaignRuntime());
    expect(result.current.effective).toBe("codex");
  });

  // @covers FR-01.33
  it("forces codex when codextender is the only runtime", () => {
    settings.data = { codexIntegrationMode: "codextender", codexAvailability: "codex_only" };
    const { result } = renderHook(() => useCampaignRuntime());
    expect(result.current.selectable).toBe(false);
    expect(result.current.effective).toBe("codex");
  });
});
