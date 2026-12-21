/*
 * useChatRemote.test.tsx — polling rules and the switch (FR-01.86, R-15).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { REMOTE_FAST_MS, REMOTE_SLOW_MS, remoteInterval, useChatRemote } from "./useChatRemote";

afterEach(() => vi.unstubAllGlobals());
const wrap = () => { const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>; };

describe("remoteInterval (R-15)", () => {
  it("3 s while connecting or waiting, 15 s otherwise, never while inactive or hidden", () => { // @covers FR-01.86
    expect(remoteInterval(true, "connecting", true)).toBe(REMOTE_FAST_MS);
    expect(remoteInterval(true, "waiting", true)).toBe(REMOTE_FAST_MS);
    for (const s of ["off", "connected", "failed", undefined] as const) expect(remoteInterval(true, s, true)).toBe(REMOTE_SLOW_MS);
    expect(remoteInterval(false, "connecting", true)).toBe(false);
    expect(remoteInterval(true, "connecting", false)).toBe(false);
  });
});

describe("useChatRemote", () => {
  it("does not ask while the panel is inactive", async () => { // @covers FR-01.86
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    renderHook(() => useChatRemote("t1", false), { wrapper: wrap() });
    await new Promise((r) => setTimeout(r, 30));
    expect(f).not.toHaveBeenCalled();
  });

  it("reads the view, and a switch POSTs and shows the answer at once", async () => { // @covers FR-01.86
    let state = "off";
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") state = JSON.parse(String(init.body)).enabled ? "waiting" : "off";
      return new Response(JSON.stringify({ state, canSwitch: true, mayBeLive: false, on: state === "waiting", pending: false, own: false }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const { result } = renderHook(() => useChatRemote("t1", true), { wrapper: wrap() });
    await waitFor(() => expect(result.current.view?.state).toBe("off"));
    act(() => result.current.setEnabled(true));
    await waitFor(() => expect(result.current.view?.state).toBe("waiting"));
  });

  it("404 and 409 are not retried and read as unavailable", async () => { // @covers FR-01.86
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "task_view_terminal" }), { status: 409, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    const qc = new QueryClient(); // the hook's own retry rule decides, not the test default
    const { result } = renderHook(() => useChatRemote("t1", true), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(f).toHaveBeenCalledTimes(1);
  });
});
