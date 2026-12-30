import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ResumeCTA } from "./ResumeCTA";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = { taskId: "sw:p1:a-button", projectId: "p1", readOnly: true } as never;

function mount(response: Response) {
  const calls: string[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return response;
  }) as unknown as typeof fetch;
  const onError = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ResumeCTA task={task} onError={onError} />
    </QueryClientProvider>,
  );
  return { calls, onError };
}

describe("Resume on a 2.0 task page", () => {
  // @covers FR-01.01
  it("asks the server to continue the change and launches no session", async () => {
    const { calls, onError } = mount(new Response("{}", { status: 200 }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(calls).toEqual(["/api/external/projects/p1/sw-changes/a-button/continue"]));
    expect(onError).toHaveBeenCalledWith(null);
  });

  // @covers FR-01.01
  it("shows the sentence of a refusal and does not retry", async () => {
    const { calls, onError } = mount(new Response(JSON.stringify({ error: "Commit pending changes" }), { status: 409 }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Commit pending changes"));
    expect(calls).toHaveLength(1);
  });
});
