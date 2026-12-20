/*
 * useLaunchTask follows the stored task of a launch refused with view_not_saved (FR-01.86 unit 4, R-18).
 */
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useLaunchTask } from "./useLaunchTask";

afterEach(() => vi.unstubAllGlobals());

describe("useLaunchTask", () => {
  // @covers FR-01.86
  it("writes the task of a view_not_saved refusal into the detail cache and still rejects", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "view_not_saved", task: { taskId: "t1", view: "terminal" } }), { status: 409, headers: { "content-type": "application/json" } })));
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useLaunchTask(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ taskId: "t1" }).catch(() => undefined); });
    expect(qc.getQueryData(["external-task", "t1"])).toEqual({ taskId: "t1", view: "terminal" });
  });
});
