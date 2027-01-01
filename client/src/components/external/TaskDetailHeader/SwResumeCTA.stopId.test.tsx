import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ResumeCTA } from "./ResumeCTA";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STOP = "a".repeat(32);

describe("the stop identifier of Resume on a 2.0 task page", () => {
  // @covers FR-01.04
  it.each([
    ["the one the page was drawn with", { swStopId: STOP }, JSON.stringify({ stopId: STOP })],
    ["none, and no body, without one", {}, undefined],
  ])("sends %s", async (_name, drawn, body) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const task = { taskId: "sw:p1:a-button", projectId: "p1", readOnly: true, ...drawn } as never;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ResumeCTA task={task} onError={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(body);
  });
});
