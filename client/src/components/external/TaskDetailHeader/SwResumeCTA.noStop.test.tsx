/* The header's Resume of a 2.0 change drawn without a stop says so, so the server clears none unseen. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ResumeCTA } from "./ResumeCTA";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Resume on a 2.0 task page drawn without a stop", () => {
  // @covers FR-01.04
  it("says that no stop was shown", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const task = { taskId: "sw:p1:a-button", projectId: "p1", readOnly: true, swResume: true, swNoStop: true } as never;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ResumeCTA task={task} onError={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(JSON.stringify({ noStop: true }));
  });
});
