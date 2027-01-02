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
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix", undefined));
  });

  // @covers FR-01.04
  it("resumes with the identifier of the stop the card was drawn with", async () => {
    await openMenu(change({ swResume: true, swStop: false, swStopId: "a".repeat(32) } as never));
    await userEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix", "a".repeat(32)));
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
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix", undefined));
  });
});

describe("while a write runs", () => {
  // @covers FR-01.01
  it.each([
    ["resume", stopped, "Preparing…"],
    ["stop", running, "Stopping…"],
  ] as const)("marks the card busy and offers %s no second time", async (kind, task, label) => {
    const write = kind === "resume" ? continued : stopRun;
    write.mockReturnValue(new Promise<never>(() => {}));
    await openMenu(task);
    await userEvent.click(screen.getByTestId(`task-card-sw-${kind}-${ID}`));
    await waitFor(() => expect(screen.getByTestId(`task-card-${ID}`)).toHaveAttribute("aria-busy", "true"));
    await userEvent.click(screen.getByTestId(`task-card-menu-${ID}`));
    const entry = screen.getByTestId(`task-card-sw-${kind}-${ID}`);
    expect(entry).toHaveTextContent(label);
    expect(entry).toHaveAttribute("data-disabled");
  });
});

describe("drag of a 2.0 card", () => {
  const drop = (task: ExternalTask, target: BoardColumn, view?: "chat" | "terminal" | "unread") => {
    const { result } = renderHook(() => useSwCardMove(), { wrapper: wrapper(view) });
    return result.current(task, target);
  };
  const nothingRan = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20)); // a write would have begun by now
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
  ] as const)("in %s view, a drop with no action leaves the card and says so (%#)", async (view, task, target) => {
    expect(drop(task, target, view)).toBe(true);
    await nothingRan();
    expect(notice).toHaveBeenCalledWith(SW_NOT_MOVED);
  });

  // @covers FR-01.01
  it("stops the run when a working change is dropped on Backlog in terminal view", async () => {
    expect(drop(running, "backlog", "terminal")).toBe(true);
    await waitFor(() => expect(stopRun).toHaveBeenCalledWith("p1", "matrix"));
    expect(notice).not.toHaveBeenCalledWith(SW_NOT_MOVED);
  });

  // @covers FR-01.01
  it("decides on the setting alone for a Codex change, as its page does", async () => {
    const codex = change({ ...running, runtime: "codex" });
    expect(drop(codex, "backlog", "chat")).toBe(true);
    await nothingRan();
    expect(notice).toHaveBeenCalledWith(SW_NOT_MOVED);
    drop(codex, "backlog", "terminal");
    await waitFor(() => expect(stopRun).toHaveBeenCalledWith("p1", "matrix"));
  });

  // @covers FR-01.01
  it("starts a saved 2.0 draft dropped on In Progress in terminal view", async () => {
    expect(drop(draft, "in_progress", "terminal")).toBe(true);
    await waitFor(() => expect(startDraft).toHaveBeenCalledWith("p1", "d1"));
  });

  // @covers FR-01.01
  it.each([
    ["before the setting is read", draft, "in_progress", "unread"],
    ["dropped on Done", draft, "done", "terminal"],
    ["stored in In Progress and dropped on Backlog", change({ ...draft, boardColumn: "in_progress" }), "backlog", "terminal"],
    ["stored in Done and dropped on In Progress", change({ ...draft, boardColumn: "done" }), "in_progress", "terminal"],
  ] as const)("leaves a 2.0 draft and says so when its drop starts nothing: %s", async (_name, task, target, view) => {
    expect(drop(task, target, view)).toBe(true);
    await nothingRan();
    expect(notice).toHaveBeenCalledWith(SW_NOT_MOVED);
  });

  // @covers FR-01.01
  it.each([
    ["a 2.0 draft in chat view", draft, "in_progress", "chat"],
    ["a Codex 2.0 draft in chat view", change({ ...draft, runtime: "codex" }), "in_progress", "chat"],
    ["a 1.0 draft", change({ ...draft, projectId: "one" }), "in_progress", "terminal"],
    ["a 1.0 task", change({ taskId: "t1", readOnly: undefined } as Partial<ExternalTask>), "backlog", "terminal"],
  ] as const)("leaves the 1.0 move to %s", async (_name, task, target, view) => {
    expect(drop(task, target, view)).toBe(false);
    await nothingRan();
  });
});

describe("the card of a change that cannot be read", () => {
  // @covers FR-01.01
  it("says so on a line of its own, and only there", () => {
    const Wrapper = wrapper("terminal");
    const line = () => screen.queryByTestId(`task-card-sw-unread-${ID}`);
    const { unmount } = render(<Wrapper><TaskCard task={change({ swUnavailable: "GitHub cannot be read" } as never)} /></Wrapper>);
    expect(line()?.textContent).toBe("Shipwright 2.0 status could not be read: GitHub cannot be read");
    expect(screen.getByTestId(`task-card-link-${ID}`).textContent).toBe("matrix");
    unmount();
    render(<Wrapper><TaskCard task={stopped} /></Wrapper>);
    expect(line()).toBeNull();
  });
});
