/* The rows of a Shipwright 2.0 change in both list views carry the menu of its card (FR-01.01, FR-01.38). */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskList } from "./TaskList";
import { PhoneTaskList } from "./PhoneTaskList";
import { TaskCard } from "./TaskCard";
import * as width from "../../hooks/useWidthClass";
import type { ExternalTask } from "../../lib/externalApi";
import * as swStart from "../../lib/swStart";
import * as api from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";

const ID = "sw:p1:matrix";
const task = (over: Record<string, unknown> = {}) =>
  ({
    taskId: ID,
    sessionUuid: "",
    title: "matrix",
    cwd: "/p",
    pluginDirs: [],
    projectId: "p1",
    state: "idle",
    createdAt: "",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    readOnly: true,
    ...over,
  }) as ExternalTask;
const running = task({ state: "active", swStop: true, swResume: false });
const stopped = task({ swResume: true, swStop: false, swStopId: "stop-1" });
const delivered = task({ state: "done", swResume: false, swStop: false });
const waiting = task({ taskStateId: "waiting" });
const oneZero = task({ taskId: "t1", readOnly: undefined });

let continued: ReturnType<typeof vi.spyOn>;
let stopRun: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  continued = vi.spyOn(swStart, "continueSwChange").mockResolvedValue(undefined);
  stopRun = vi.spyOn(swStart, "stopSwRun").mockResolvedValue("The stop takes effect after the current step.");
  vi.spyOn(api, "apiFetch").mockRejectedValue(new Error("offline"));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LABELS = { backlog: "Backlog", in_progress: "In Progress", done: "Done" };
const LISTS = [
  { name: "the table", compact: false, draw: (t: ExternalTask) => <TaskList tasks={[t]} /> },
  { name: "the phone list", compact: true, draw: (t: ExternalTask) => <PhoneTaskList tasks={[t]} labels={LABELS} sort="updated-desc" /> },
];

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

describe.each(LISTS)("a row of $name", ({ compact, draw }) => {
  const show = (t: ExternalTask, element: ReactNode = draw(t)) => {
    vi.spyOn(width, "useWidthClass").mockReturnValue(compact ? "compact" : "expanded");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(["settings"], {});
    qc.setQueryData(queryKeys.projects.all, [{ id: "p1", name: "p", settings: { shipwrightVersion: "2.0" } }]);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Routes>
            <Route path="*" element={<>{element}<Where /></>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };
  const openMenu = async (t: ExternalTask) => {
    show(t);
    await userEvent.click(screen.getByTestId(`task-card-menu-${t.taskId}`));
  };
  const entries = () => ["open", "resume", "stop"].filter((id) => screen.queryByTestId(`task-card-sw-${id}-${ID}`));

  // @covers FR-01.01
  it.each([
    ["a change a run works on", running, ["open", "stop"]],
    ["a stopped change that can be resumed", stopped, ["open", "resume"]],
    ["a delivered change", delivered, ["open"]],
    ["a change that waits for an answer", waiting, ["open"]],
  ])("of %s offers the card's entries and no 1.0 entry", async (_name, t, expected) => {
    await openMenu(t);
    expect(entries()).toEqual(expected);
    for (const id of ["edit", "close", "delete", "backlog", "reopen"]) {
      expect(screen.queryByTestId(`task-card-${id}-${ID}`)).toBeNull();
    }
    expect(screen.queryByTestId(`task-list-menu-${ID}`)).toBeNull();
    expect(screen.queryByTestId(`task-list-launch-${ID}`)).toBeNull();
    // Opening the menu does not open the task.
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  // @covers FR-01.01
  it.each([
    ["a change a run works on", running],
    ["a stopped change", stopped],
    ["a delivered change", delivered],
  ])("of %s offers exactly what its board card offers", async (_name, t) => {
    // Every entry of the open menu or sheet, whatever it is.
    const offered = () =>
      (compact
        ? [...screen.getByTestId("task-card-action-sheet").querySelectorAll("button.sw-action")]
        : screen.getAllByRole("menuitem")
      ).map((e) => e.textContent?.trim());
    await openMenu(t);
    const row = offered();
    cleanup();
    show(t, <TaskCard task={t} />);
    await userEvent.click(screen.getByTestId(`task-card-menu-${t.taskId}`));
    expect(row).toEqual(offered());
  });

  // @covers FR-01.01
  it("stops the run through the card's server call", async () => {
    await openMenu(running);
    await userEvent.click(screen.getByTestId(`task-card-sw-stop-${ID}`));
    await waitFor(() => expect(stopRun).toHaveBeenCalledWith("p1", "matrix"));
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  // @covers FR-01.01
  it.each([
    ["stop", running, () => stopRun],
    ["resume", stopped, () => continued],
  ])("is marked busy and dimmed while its %s is sent, as the card is", async (kind, t, call) => {
    let answer = () => {};
    call().mockImplementation(() => new Promise<undefined>((done) => (answer = () => done(undefined))));
    await openMenu(t);
    const row = screen.getByTestId(`task-list-row-${ID}`);
    expect(row).not.toHaveAttribute("aria-busy");
    await userEvent.click(screen.getByTestId(`task-card-sw-${kind}-${ID}`));
    await waitFor(() => expect(row).toHaveAttribute("aria-busy", "true"));
    expect(row.className).toContain("opacity-60");
    answer();
    await waitFor(() => expect(row).not.toHaveAttribute("aria-busy"));
    expect(row.className).not.toContain("opacity-60");
  });

  // @covers FR-01.01
  it("resumes the change with the stop it was drawn from", async () => {
    await openMenu(stopped);
    await userEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix", "stop-1"));
  });

  // @covers FR-01.01
  it("opens the change from the menu", async () => {
    await openMenu(delivered);
    await userEvent.click(screen.getByTestId(`task-card-sw-open-${ID}`));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/tasks/${ID}`));
  });

  // @covers FR-01.38
  it("of a 1.0 task keeps its own menu and none of the 2.0 entries", async () => {
    show(oneZero);
    const trigger = screen.getByTestId(compact ? "task-card-menu-t1" : "task-list-menu-t1");
    expect(screen.queryByTestId(compact ? "task-list-menu-t1" : "task-card-menu-t1")).toBeNull();
    await userEvent.click(trigger);
    expect(screen.getByTestId(compact ? "task-card-delete-t1" : "task-list-delete-t1")).toBeInTheDocument();
    expect(screen.getByTestId(compact ? "task-card-close-t1" : "task-list-close-t1")).toBeInTheDocument();
    expect(document.querySelector('[data-testid^="task-card-sw-"]')).toBeNull();
  });
});
