import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { useTriageTaskLinks } from "./useTriageTaskLinks";

afterEach(() => vi.restoreAllMocks());

describe("a finding taken up by a 2.0 change", () => {
  // @covers FR-01.01
  it("is linked to the change's board card", async () => {
    const card = { taskId: "sw:p1:fix-it", projectId: "p1", title: "Fix it", state: "active", createdAt: "", readOnly: true, fixNowForTriageId: "F-1" };
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes("changes=linked")
        ? { tasks: [card] }
        : url.endsWith("/projects")
          ? { data: [{ id: "p1", name: "two", path: "/two", settings: { shipwrightVersion: "2.0" } }] }
          : { tasks: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useTriageTaskLinks(true), { wrapper });
    await waitFor(() => expect(result.current.get("p1:F-1")?.taskId).toBe("sw:p1:fix-it"));
  });
});
