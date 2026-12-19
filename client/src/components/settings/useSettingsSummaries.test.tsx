import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSettingsSummaries } from "./useSettingsSummaries";

let settings: Record<string, unknown>;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify({ data: String(url).endsWith("/settings") ? settings : [] }), { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => vi.unstubAllGlobals());

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe("the terminal summary of the phone Settings list (E-17)", () => {
  // @covers FR-01.86
  it("names the view in both directions: Terminal when nothing is stored, Chat when chosen", async () => {
    settings = {};
    const a = renderHook(() => useSettingsSummaries([], false), { wrapper });
    await waitFor(() => expect(a.result.current.terminal).toContain("Opens as Terminal"));
    settings = { taskView: "chat" };
    const b = renderHook(() => useSettingsSummaries([], false), { wrapper });
    await waitFor(() => expect(b.result.current.terminal).toContain("Opens as Chat"));
  });
});
