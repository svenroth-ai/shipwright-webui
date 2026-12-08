/*
 * The card that asked is gone by the time the question is answered: Delete and
 * Done must still reach the server, and the board must read the list again.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { TaskDialogHost } from "./TaskDialogHost";
import { useTaskActions } from "./useTaskActions";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import type { ExternalTask } from "../../lib/externalApi";

const base = { taskId: "t1", title: "Report", state: "active", projectId: "p1", tags: [], createdAt: "2026-01-01T00:00:00Z" };

function Card({ task }: { task: ExternalTask }) {
  const { menu, dialogs } = useTaskActions(task);
  return (
    <>
      {menu}
      {dialogs}
    </>
  );
}

function Board({ task, card }: { task: ExternalTask; card: boolean }) {
  useExternalTasks(); // the list the board shows
  return <TaskDialogHost tasks={[task]}>{card ? <Card task={task} /> : null}</TaskDialogHost>;
}

afterEach(() => vi.unstubAllGlobals());

// @covers FR-01.38
describe("TaskDialogHost with the card gone", () => {
  it.each([
    ["delete", base, "confirm-delete-confirm", "DELETE", /\/tasks\/t1$/],
    ["close", { ...base, assistantWork: {}, liveSession: true }, "confirm-end-session-confirm", "POST", /\/tasks\/t1\/close$/],
  ])("%s still calls the server and refreshes the list", async (action, raw, confirm, method, url) => {
    const task = raw as unknown as ExternalTask;
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input).split("?")[0]}`);
      return new Response(JSON.stringify({ tasks: [task], task, ok: true }), { headers: { "Content-Type": "application/json" } });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (card: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Board task={task} card={card} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const user = userEvent.setup();
    const view = render(page(true));
    const lists = () => calls.filter((c) => /^GET .*\/tasks$/.test(c)).length;
    await waitFor(() => expect(lists()).toBe(1));
    await user.click(screen.getByTestId("task-card-menu-t1"));
    await user.click(screen.getByTestId(`task-card-${action}-t1`));
    view.rerender(page(false));
    const before = lists();
    await user.click(screen.getByTestId(confirm));
    await waitFor(() => expect(calls.some((c) => c.startsWith(method) && url.test(c))).toBe(true));
    await waitFor(() => expect(lists()).toBeGreaterThan(before));
  });
});
