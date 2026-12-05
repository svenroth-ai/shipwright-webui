/*
 * AssistantWakeNow.test.tsx — "Doing now" shows a running wake session with a terminal link and a stuck one as stuck;
 * nothing shows for done wake tasks, other assistants or ordinary tasks (wake-session WU 4, FR-01.78).
 */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantWakeNow } from "./AssistantWakeNow";
import { listWakeTasks } from "../../../lib/wakeTasks";

vi.mock("../../../lib/wakeTasks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/wakeTasks")>();
  return { ...actual, listWakeTasks: vi.fn() };
});
const list = vi.mocked(listWakeTasks);

const long = new Date(Date.now() - 60 * 60_000).toISOString();
const task = (over: Record<string, unknown>) => ({ taskId: "w", state: "draft", createdAt: new Date().toISOString(), leadTaskKind: "wake", idempotencyKey: "wake:planner:a", ...over }) as never;

function renderFor(id: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AssistantWakeNow id={id} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.clearAllMocks());

describe("AssistantWakeNow", () => {
  // @covers FR-01.78
  it("shows a running wake with a link to its terminal and an old one without a terminal as stuck", async () => {
    list.mockResolvedValue([task({ taskId: "run", liveSession: true }), task({ taskId: "lost", createdAt: long })]);
    renderFor("planner");
    expect(await screen.findByTestId("assistant-wake-run")).toHaveAttribute("data-status", "running");
    expect(screen.getByTestId("assistant-wake-terminal-run")).toHaveAttribute("href", "/tasks/run");
    expect(screen.getByTestId("assistant-wake-lost")).toHaveAttribute("data-status", "stuck");
    expect(screen.queryByTestId("assistant-wake-terminal-lost")).toBeNull();
    expect(screen.getByTestId("assistant-wake-lost").textContent).toMatch(/stuck/);
  });

  // @covers FR-01.78
  it("shows nothing for a done wake task, another assistant's wake or an ordinary task", async () => {
    list.mockResolvedValue([task({ taskId: "d", state: "done", liveSession: true }), task({ taskId: "o", idempotencyKey: "wake:writer:a", liveSession: true }), task({ taskId: "p", leadTaskKind: undefined, liveSession: true })]);
    renderFor("planner");
    await vi.waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.queryByTestId("assistant-wake-now")).toBeNull();
  });
});
