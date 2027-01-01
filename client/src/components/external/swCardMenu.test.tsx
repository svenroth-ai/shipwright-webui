/* The menu and the drag of a Shipwright 2.0 card (FR-01.01): existing actions only, never a column. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskCard } from "./TaskCard";
import { SW_NOT_MOVED, useSwCardMove } from "../../hooks/useSwCardActions";
import * as width from "../../hooks/useWidthClass";
import type { BoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask } from "../../lib/externalApi";
import * as swStart from "../../lib/swStart";
import * as toasts from "../../lib/undoToast";
import * as api from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";

const ID = "sw:p1:matrix";
const change = (over: Partial<ExternalTask> & { swResume?: boolean; swStop?: boolean } = {}) =>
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
const running = change({ state: "active", swStop: true, swResume: false });
const stopped = change({ swResume: true, swStop: false });
const delivered = change({ state: "done", swResume: false, swStop: false });
const draft = change({ taskId: "d1", readOnly: undefined, state: "draft", actionId: "new-iterate" } as Partial<ExternalTask>);

let continued: ReturnType<typeof vi.spyOn>;
let stopRun: ReturnType<typeof vi.spyOn>;
let startDraft: ReturnType<typeof vi.spyOn>;
let notice: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  continued = vi.spyOn(swStart, "continueSwChange").mockResolvedValue(undefined);
  stopRun = vi.spyOn(swStart, "stopSwRun").mockResolvedValue("The stop takes effect after the current step.");
  startDraft = vi.spyOn(swStart, "startSwDraft").mockResolvedValue({ changeId: "x", taskId: "sw:p1:x" });
  notice = vi.spyOn(toasts, "showNotice");
  vi.spyOn(api, "apiFetch").mockRejectedValue(new Error("offline"));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function wrapper(taskView?: "chat" | "terminal" | "unread") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (taskView !== "unread") qc.setQueryData(["settings"], taskView ? { taskView } : {});
  qc.setQueryData(queryKeys.projects.all, [
    { id: "p1", settings: { shipwrightVersion: "2.0" } },
    { id: "one", settings: { shipwrightVersion: "1.0" } },
  ]);
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const openMenu = async (task: ExternalTask) => {
  render(<TaskCard task={task} />, { wrapper: wrapper() });
  await userEvent.click(screen.getByTestId(`task-card-menu-${task.taskId}`));
};
const ONE_ZERO = ["edit", "movecol-trigger", "backlog", "reopen", "close", "delete"];
const entries = () => [
  ...["open", "resume", "stop"].filter((id) => screen.queryByTestId(`task-card-sw-${id}-${ID}`)),
  ...ONE_ZERO.filter((id) => screen.queryByTestId(`task-card-${id}-${ID}`)),
];

describe("menu of a 2.0 card", () => {
  // @covers FR-01.01
  it.each([
    ["a change a run works on", running, ["open", "stop"]],
    ["a stopped change that can be resumed", stopped, ["open", "resume"]],
    ["a delivered change", delivered, ["open"]],
    ["a change that waits for an answer", change({ taskStateId: "waiting" }), ["open"]],
  ])("of %s", async (_name, task, expected) => {
    await openMenu(task);
    expect(entries()).toEqual(expected);
  });

  // @covers FR-01.01
  it("resumes the change", async () => {
    await openMenu(stopped);
    await userEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix"));
  });

  // @covers FR-01.01
  it("stops the run and says what sw said", async () => {
    await openMenu(running);
    await userEvent.click(screen.getByTestId(`task-card-sw-stop-${ID}`));
    await waitFor(() => expect(notice).toHaveBeenCalledWith("The stop takes effect after the current step."));
    expect(stopRun).toHaveBeenCalledWith("p1", "matrix");
  });

  // @covers FR-01.01
  it("says why a Resume was refused", async () => {
    continued.mockRejectedValue(new Error("A run is already working on this change."));
    await openMenu(stopped);
    await userEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(notice).toHaveBeenCalledWith("A run is already working on this change.", { duration: 12_000 }));
  });

  // @covers FR-01.01
  it("has the same entries in the phone sheet", async () => {
    vi.spyOn(width, "useWidthClass").mockReturnValue("compact");
    await openMenu(stopped);
    expect(entries()).toEqual(["open", "resume"]);
    fireEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix"));
  });
});

describe("drag of a 2.0 card", () => {
  const drop = (task: ExternalTask, target: BoardColumn, view?: "chat" | "terminal" | "unread") => {
    const { result } = renderHook(() => useSwCardMove(), { wrapper: wrapper(view) });
    return result.current(task, target);
  };
  const nothingRan = () => {
    expect(stopRun).not.toHaveBeenCalled();
    expect(continued).not.toHaveBeenCalled();
    expect(startDraft).not.toHaveBeenCalled();
  };

  // @covers FR-01.01
  it.each([
    ["chat", running, "backlog"],
    ["chat", running, "done"],
    ["chat", stopped, "backlog"],
    ["chat", delivered, "in_progress"],
    ["terminal", running, "done"],
    ["terminal", stopped, "backlog"],
    ["terminal", stopped, "done"],
    ["terminal", delivered, "backlog"],
    ["terminal", delivered, "in_progress"],
    ["unread", running, "backlog"],
  ] as const)("in %s view, a drop with no action leaves the card and says so (%#)", (view, task, target) => {
    expect(drop(task, target, view)).toBe(true);
    nothingRan();
    expect(notice).toHaveBeenCalledWith(SW_NOT_MOVED);
  });

  // @covers FR-01.01
  it("stops the run when a working change is dropped on Backlog in terminal view", async () => {
    expect(drop(running, "backlog", "terminal")).toBe(true);
    await waitFor(() => expect(stopRun).toHaveBeenCalledWith("p1", "matrix"));
    expect(notice).not.toHaveBeenCalledWith(SW_NOT_MOVED);
  });

  // @covers FR-01.01
  it("treats a Codex change as terminal view, as its task page does", async () => {
    drop(change({ ...running, runtime: "codex" }), "backlog", "chat");
    await waitFor(() => expect(stopRun).toHaveBeenCalled());
  });

  // @covers FR-01.01
  it("starts a saved 2.0 draft dropped on In Progress in terminal view", async () => {
    expect(drop(draft, "in_progress", "terminal")).toBe(true);
    await waitFor(() => expect(startDraft).toHaveBeenCalledWith("p1", "d1"));
  });

  // @covers FR-01.01
  it.each([
    ["a 2.0 draft in chat view", draft, "in_progress", "chat"],
    ["a 2.0 draft before the setting is read", draft, "in_progress", "unread"],
    ["a 2.0 draft dropped on Done", draft, "done", "terminal"],
    ["a 1.0 draft", change({ ...draft, projectId: "one" }), "in_progress", "terminal"],
    ["a 1.0 task", change({ taskId: "t1", readOnly: undefined } as Partial<ExternalTask>), "backlog", "terminal"],
  ] as const)("leaves the 1.0 move to %s", (_name, task, target, view) => {
    expect(drop(task, target, view)).toBe(false);
    nothingRan();
  });
});
