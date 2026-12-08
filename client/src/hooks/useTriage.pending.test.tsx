/** A triage write stays pending until the reloaded list shows it (FR-01.38). */
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { useTriageWritePending } from "./useSnoozePending";
import { useDismissTriageItem } from "./useTriage";

const list = vi.hoisted(() => ({ release: null as null | (() => void), calls: 0 }));
vi.mock("../lib/triageApi", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  dismissTriageItem: vi.fn(async () => ({ ok: true })),
}));

// @covers FR-01.38
describe("pending triage write", () => {
  it("is still pending after the answer while the list reloads", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        useQuery({
          queryKey: ["triage", "items", "p1"],
          queryFn: () =>
            ++list.calls === 1 ? Promise.resolve(1) : new Promise<number>((done) => (list.release = () => done(2))),
        });
        return { dismiss: useDismissTriageItem("p1"), pending: useTriageWritePending("p1", "trg-1") };
      },
      { wrapper },
    );
    await waitFor(() => expect(list.calls).toBe(1));
    act(() => void result.current.dismiss.mutate({ triageId: "trg-1", reason: null }));
    await waitFor(() => expect(list.release).not.toBeNull());
    expect(result.current.pending).toBe(true);
    await act(async () => list.release!());
    await waitFor(() => expect(result.current.pending).toBe(false));
  });
});
