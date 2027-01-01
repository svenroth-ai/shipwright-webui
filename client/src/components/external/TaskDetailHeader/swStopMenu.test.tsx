import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HeaderMenu } from "./HeaderMenu";
import { headerMenuEntries, type HeaderMenuItemsProps } from "./headerMenuModel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = (swStop: boolean) =>
  ({ taskId: "sw:p1:a-button", projectId: "p1", title: "A button", state: "active", readOnly: true, swStop }) as never;
const entries = (swStop: boolean) => headerMenuEntries({ task: task(swStop), showDebug: false } as unknown as HeaderMenuItemsProps).map((e) => e.label);

describe("Stop run of a 2.0 change", () => {
  // @covers FR-01.01
  it("is the only entry while a run works, and there is none otherwise", () => {
    expect(entries(true)).toEqual(["Stop run after this step"]);
    expect(entries(false)).toEqual([]);
  });

  // @covers FR-01.01
  it("asks the server once and shows sw's sentence", async () => {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ message: "The stop takes effect after the current step: x" }), { status: 200 });
    }) as unknown as typeof fetch;
    const none = () => {};
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <HeaderMenu task={task(true)} showDebug={false} onOpenEditTask={none} onRename={none} onOpenProjectPicker={none} onDeleteClick={none} onDeleteAsk={none} onToggleDebug={none} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.pointerDown(screen.getByTestId("task-detail-menu-trigger"), { button: 0 });
    fireEvent.click(await screen.findByText("Stop run after this step"));
    await waitFor(() => expect(screen.getByTestId("task-detail-menu-notice").textContent).toContain("after the current step"));
    expect(calls).toEqual(["/api/external/projects/p1/sw-changes/a-button/stop"]);
  });
});
