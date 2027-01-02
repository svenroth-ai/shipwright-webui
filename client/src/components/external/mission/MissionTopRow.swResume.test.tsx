/* A refused Resume of a 2.0 change stays said through the state changes its own request causes. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../../lib/externalApi";
import { MissionTopRow } from "./MissionTopRow";

vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => "running" }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = (active: boolean): ExternalTask =>
  ({
    taskId: "sw:p1:a-button", projectId: "p1", title: "A button", sessionUuid: "", cwd: "/p", pluginDirs: [], createdAt: "",
    state: active ? "active" : "idle", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    readOnly: true, swResume: !active,
  }) as ExternalTask;

describe("a refused Resume of a 2.0 change", () => {
  // @covers FR-01.04
  it("is still said after idle, active, the refusal and idle again, below the header", async () => {
    const refusal = "This question is no longer the open one. The page now shows the current state.";
    let answer: (response: Response) => void = () => {};
    globalThis.fetch = vi.fn((input: RequestInfo | URL) =>
      String(input).endsWith("/continue")
        ? new Promise<Response>((resolve) => (answer = resolve))
        : Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 })),
    ) as unknown as typeof fetch;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const row = (active: boolean) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <MissionTopRow task={task(active)} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const { rerender } = render(row(false));
    fireEvent.click(screen.getByTestId("cta-sw-resume"));
    rerender(row(true));
    await act(async () => answer(new Response(JSON.stringify({ error: refusal, stale: true }), { status: 409 })));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(refusal));
    rerender(row(false));
    expect(screen.getByRole("alert").textContent).toBe(refusal);
    expect(screen.getByTestId("task-detail-header").contains(screen.getByRole("alert"))).toBe(false);
  });
});
