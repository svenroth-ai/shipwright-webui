/*
 * Settings → Task states. iterate-2026-12-02-board-task-state-search-triage-perf.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskStateDef } from "../../lib/taskStates";
import { TaskStatesCard } from "./TaskStatesCard";

const BUILTINS: TaskStateDef[] = [
  { id: "builtin-backlog", label: "Backlog", color: "slate", column: "backlog", builtin: true },
  { id: "builtin-in-progress", label: "In Progress", color: "blue", column: "in_progress", builtin: true },
  { id: "builtin-done", label: "Done", color: "green", column: "done", builtin: true },
];
const SERVER: TaskStateDef[] = [...BUILTINS, { id: "paused", label: "Paused", color: "amber", column: null }];

let puts: unknown[] = [];
beforeEach(() => {
  puts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { states: { id: string; label: string; color: string }[] };
        puts.push(body.states);
        const saved = body.states.map((s, i) => ({ id: s.id || `ts-new${i}`, label: s.label, color: s.color, column: null }));
        return new Response(JSON.stringify({ data: [...BUILTINS, ...saved] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: SERVER }), { status: 200 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TaskStatesCard />
    </QueryClientProvider>,
  );
}

describe("TaskStatesCard", () => {
  // @covers FR-01.01
  it("lists the locked builtins and the editable custom states", async () => {
    renderCard();
    expect(await screen.findByTestId("task-state-row-paused")).toBeInTheDocument();
    expect(screen.getByTestId("task-state-builtin-builtin-done")).toBeInTheDocument();
    expect(screen.queryByTestId("task-state-delete-builtin-done")).toBeNull(); // builtins are not editable
    expect(screen.getByTestId("task-state-save")).toBeDisabled(); // nothing changed yet
  });

  // @covers FR-01.01
  it("add + rename + save sends only the custom list; a new row's throwaway id is not sent", async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByTestId("task-state-row-paused");
    await user.click(screen.getByTestId("task-state-add"));
    const inputs = screen.getAllByLabelText(/Name of task state/);
    await user.type(inputs[1], "Parked");
    await user.click(screen.getByTestId("task-state-save"));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual([
      { id: "paused", label: "Paused", color: "amber" },
      { id: "", label: "Parked", color: "slate" },
    ]);
  });

  // @covers FR-01.01
  it("blocks saving a blank or duplicate name (and a builtin's name)", async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByTestId("task-state-row-paused");
    await user.click(screen.getByTestId("task-state-add")); // blank
    expect(screen.getByTestId("task-state-save")).toBeDisabled();
    const inputs = screen.getAllByLabelText(/Name of task state/);
    await user.type(inputs[1], "paused"); // duplicate, different case
    expect(screen.getByTestId("task-state-save")).toBeDisabled();
    await user.clear(inputs[1]);
    await user.type(inputs[1], "done"); // clashes with a builtin
    expect(screen.getByTestId("task-state-save")).toBeDisabled();
    expect(screen.getByTestId("task-state-invalid")).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("deleting a state removes its row from the pending list", async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByTestId("task-state-row-paused");
    await user.click(screen.getByTestId("task-state-delete-paused"));
    expect(screen.queryByTestId("task-state-row-paused")).toBeNull();
    await user.click(screen.getByTestId("task-state-save"));
    await waitFor(() => expect(puts).toEqual([[]]));
  });
});
