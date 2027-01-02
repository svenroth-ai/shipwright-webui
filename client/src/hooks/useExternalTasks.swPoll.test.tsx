/* How often the task page of a 2.0 change asks: as often as its chat while a run works on it. */
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useExternalTask } from "./useExternalTasks";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function asksIn(state: string, ms: number): Promise<number> {
  vi.useFakeTimers();
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ task: { taskId: "sw:p:one", state, readOnly: true } })));
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const view = renderHook(() => useExternalTask("sw:p:one"), { wrapper });
  await act(() => vi.advanceTimersByTimeAsync(ms));
  view.unmount();
  client.clear();
  return fetchMock.mock.calls.length;
}

describe("the task of a 2.0 change", () => {
  // @covers FR-01.01
  it("is asked for every three seconds while a run works on it, every ten seconds otherwise", async () => {
    expect([await asksIn("active", 3_500), await asksIn("idle", 9_500)]).toEqual([2, 1]);
  });
});
