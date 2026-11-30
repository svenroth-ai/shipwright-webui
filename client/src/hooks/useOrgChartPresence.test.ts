/*
 * useOrgChartPresence.test.ts — the 4-state contract (iterate spec Design
 * Notes, "Nav presence"): `absent` fires ONLY on a confirmed
 * `leadwright_absent` 404 (no leadwright.json, assistant-sessions WU B1),
 * never on a network error, a 403 or a 5xx — those are `broken`.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";

import { useOrgChartPresence } from "./useOrgChartPresence";

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
}

function mockFetchOnce(res: { ok: boolean; status: number; json?: () => Promise<unknown> }) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: res.ok,
      status: res.status,
      json: res.json ?? (async () => ({})),
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useOrgChartPresence", () => {
  // @covers FR-01.71
  it("starts loading, then resolves 'present' on a 200", async () => {
    mockFetchOnce({ ok: true, status: 200, json: async () => ({ version: 1, po: "you", leads: {} }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    expect(result.current).toBe("loading");
    await waitFor(() => expect(result.current).toBe("present"));
  });

  // @covers FR-01.71
  it("resolves 'absent' ONLY on a confirmed leadwright_absent 404", async () => {
    mockFetchOnce({ ok: false, status: 404, json: async () => ({ error: "leadwright_absent" }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("absent"));
  });

  // @covers FR-01.71
  it("a 404 with the pre-B1 org_chart_missing code is no longer the presence signal — it is 'broken'", async () => {
    mockFetchOnce({ ok: false, status: 404, json: async () => ({ error: "org_chart_missing" }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("broken"));
  });

  // @covers FR-01.71
  it("resolves 'broken' on a 502 leadwright_state_invalid — never 'absent'", async () => {
    mockFetchOnce({ ok: false, status: 502, json: async () => ({ error: "leadwright_state_invalid" }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("broken"));
  });

  // @covers FR-01.71
  it("resolves 'broken' on a 403 — never 'absent'", async () => {
    mockFetchOnce({ ok: false, status: 403, json: async () => ({ error: "host_not_allowed" }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("broken"));
  });

  it("resolves 'broken' on a network error — never 'absent'", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network error")));
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("broken"));
  });

  it("resolves 'broken' on a 404 with an unrelated error code — a generic failure, not the presence signal", async () => {
    // A 404 whose body ISN'T leadwright_absent is a different failure (e.g. a
    // proxy 404) — fetchOrgChart throws a plain ApiError for it, which this
    // hook classifies as 'broken' (only LeadwrightAbsentError maps to absent).
    mockFetchOnce({ ok: false, status: 404, json: async () => ({ error: "some_other_404" }) });
    const { result } = renderHook(() => useOrgChartPresence(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current).toBe("broken"));
  });
});
