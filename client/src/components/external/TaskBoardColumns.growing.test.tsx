/* The Done column mounts its cards in steps; the others and the count stay whole. */
import { act } from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { TaskBoardColumns } from "./TaskBoardColumns";

vi.mock("./TaskCard", () => ({ TaskCard: ({ task }: { task: ExternalTask }) => <div data-testid="card">{task.taskId}</div> }));
afterEach(() => vi.unstubAllGlobals());

const task = (n: number, boardColumn: string) =>
  ({ taskId: `${boardColumn}-${n}`, title: "t", state: "done", boardColumn, createdAt: "2026-12-01T00:00:00Z" }) as unknown as ExternalTask;

// @covers FR-01.01
describe("Done column with many cards", () => {
  it("mounts a first step, then more as its end comes into view", () => {
    let seen: IntersectionObserverCallback = () => {};
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) { seen = callback; }
      observe() {}
      disconnect() {}
    });
    const tasks = [...Array.from({ length: 75 }, (_, n) => task(n, "done")), ...Array.from({ length: 40 }, (_, n) => task(n, "backlog"))];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><TaskBoardColumns tasks={tasks} /></MemoryRouter>
      </QueryClientProvider>,
    );
    const done = () => within(screen.getByTestId("column-done"));
    expect(done().getAllByTestId("card")).toHaveLength(30);
    expect(done().getByText("75")).toBeTruthy();
    expect(within(screen.getByTestId("column-draft")).getAllByTestId("card")).toHaveLength(40);
    const reach = () => act(() => seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    reach();
    expect(done().getAllByTestId("card")).toHaveLength(60);
    reach();
    expect(done().getAllByTestId("card")).toHaveLength(75);
    expect(done().queryByTestId("board-column-more")).toBeNull();
  });
});
