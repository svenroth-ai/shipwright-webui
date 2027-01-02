import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../../lib/externalApi";
import { MissionTopRow } from "./MissionTopRow";

vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => "running" }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = (swStop: boolean): ExternalTask =>
  ({
    taskId: "sw:p1:a-button",
    projectId: "p1",
    title: "A button",
    sessionUuid: "",
    cwd: "/p",
    pluginDirs: [],
    createdAt: "",
    state: swStop ? "active" : "idle",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    readOnly: true,
    swStop,
  }) as ExternalTask;

describe("a refused Stop run", () => {
  // @covers FR-01.01
  it("stays in the header's alert, also once no run can be stopped", async () => {
    const refusal = "Commit pending changes before stopping.";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/stop")
        ? new Response(JSON.stringify({ error: refusal }), { status: 409 })
        : new Response(JSON.stringify({ data: [] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const row = (swStop: boolean) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <MissionTopRow task={task(swStop)} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const { rerender } = render(row(true));
    fireEvent.pointerDown(screen.getByTestId("task-detail-menu-trigger"), { button: 0 });
    fireEvent.click(await screen.findByText("Stop run after this step"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(refusal));
    rerender(row(false));
    expect(screen.queryByTestId("task-detail-menu-trigger")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(refusal);
  });
});
