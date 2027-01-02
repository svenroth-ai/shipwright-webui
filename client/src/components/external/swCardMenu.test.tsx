/* The menu and the drop of a Shipwright 2.0 card (FR-01.01): a drop sets the column; only the trigger table runs an action. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskCard } from "./TaskCard";
import { useDoneGuard } from "./useDoneGuard";
import { useSetBoardColumn } from "../../hooks/useExternalTasks";
import { useSwColumnTrigger } from "../../hooks/useSwCardActions";
import * as width from "../../hooks/useWidthClass";
import * as columnApi from "../../lib/boardColumnApi";
import type { BoardColumn } from "../../lib/boardColumnApi";
import { SW_CARDS_KEY } from "../../lib/swBoard";
import { SW_COLUMN_TRIGGERS, type SwColumnTriggers } from "../../lib/swColumnTriggers";
import * as externalApi from "../../lib/externalApi";
import * as reopenApi from "../../lib/taskReopenApi";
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

let continued: ReturnType<typeof vi.spyOn>;
let stopRun: ReturnType<typeof vi.spyOn>;
let setColumn: ReturnType<typeof vi.spyOn>;
let reopened: ReturnType<typeof vi.spyOn>;
let closed: ReturnType<typeof vi.spyOn>;
let notice: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  continued = vi.spyOn(swStart, "continueSwChange").mockResolvedValue(undefined);
  stopRun = vi.spyOn(swStart, "stopSwRun").mockResolvedValue("The stop takes effect after the current step.");
  setColumn = vi.spyOn(columnApi, "setBoardColumn").mockResolvedValue(running);
  reopened = vi.spyOn(reopenApi, "reopenTask").mockResolvedValue(running as never);
  closed = vi.spyOn(externalApi, "closeTask").mockResolvedValue(running);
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
const ONE_ZERO = ["edit", "backlog", "reopen", "close", "delete"];
const entries = () => [
  ...["open", "resume", "stop"].filter((id) => screen.queryByTestId(`task-card-sw-${id}-${ID}`)),
  ...["movecol-trigger", ...ONE_ZERO].filter((id) => screen.queryByTestId(`task-card-${id}-${ID}`)),
];

describe("menu of a 2.0 card", () => {
  // @covers FR-01.01
  it.each([
    ["a change a run works on", running, ["open", "stop", "movecol-trigger"]],
    ["a stopped change that can be resumed", stopped, ["open", "resume", "movecol-trigger"]],
    ["a delivered change", delivered, ["open", "movecol-trigger"]],
    ["a change that waits for an answer", change({ taskStateId: "waiting" }), ["open", "movecol-trigger"]],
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
    expect(entries()).toEqual(["open", "resume", "movecol-trigger"]);
    fireEvent.click(screen.getByTestId(`task-card-sw-resume-${ID}`));
    await waitFor(() => expect(continued).toHaveBeenCalledWith("p1", "matrix", undefined));
  });
});

describe("\"Move to\u2026\" of a 2.0 card", () => {
  // @covers FR-01.01
  it.each([
    ["the dropdown", "wide"],
    ["the phone sheet", "compact"],
  ] as const)("sets the column and nothing else, from %s", async (_name, size) => {
    vi.spyOn(width, "useWidthClass").mockReturnValue(size as never);
    await openMenu(delivered);
    const trigger = screen.getByTestId(`task-card-movecol-trigger-${ID}`);
    expect(trigger).toHaveTextContent("Move to\u2026");
    if (size === "compact") fireEvent.click(trigger);
    else {
      trigger.focus();
      await userEvent.keyboard("{ArrowRight}");
    }
    // The card of a delivered change stands in Done: that entry cannot be chosen.
    const here = await screen.findByTestId(`task-card-movecol-done-${ID}`);
    expect(here.hasAttribute("disabled") || here.hasAttribute("data-disabled")).toBe(true);
    const target = screen.getByTestId(`task-card-movecol-backlog-${ID}`);
    if (size === "compact") fireEvent.click(target);
    else {
      target.focus();
      await userEvent.keyboard("{Enter}");
    }
    await waitFor(() => expect(setColumn).toHaveBeenCalledWith(ID, "backlog"));
    expect(reopened).not.toHaveBeenCalled();
    expect(stopRun).not.toHaveBeenCalled();
    expect(continued).not.toHaveBeenCalled();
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

describe("drop of a 2.0 card", () => {
  const drop = (task: ExternalTask, target: BoardColumn, triggers?: SwColumnTriggers) => {
    const { result } = renderHook(
      () => ({ done: useDoneGuard(), trigger: useSwColumnTrigger(triggers) }),
      { wrapper: wrapper() },
    );
    act(() => {
      result.current.done.move(task, target);
      result.current.trigger(task, target);
    });
  };
  const nothingRan = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20)); // a write would have begun by now
    expect(stopRun).not.toHaveBeenCalled();
    expect(continued).not.toHaveBeenCalled();
    expect(reopened).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
  };

  // @covers FR-01.01
  it("holds no trigger: the 1.0 board's have no 2.0 counterpart", () => {
    expect(SW_COLUMN_TRIGGERS).toEqual({ backlog: null, in_progress: null, done: null });
  });

  // @covers FR-01.01
  it.each([
    [running, "backlog"],
    [running, "done"],
    [stopped, "backlog"],
    [stopped, "done"],
    [delivered, "backlog"],
    [delivered, "in_progress"],
  ] as const)("sets the column and nothing else (%#)", async (task, target) => {
    drop(task, target);
    await waitFor(() => expect(setColumn).toHaveBeenCalledWith(ID, target));
    await nothingRan();
    expect(notice).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it.each([
    ["stop", running],
    ["resume", stopped],
  ] as const)("runs %s where the table says so and the card offers it", async (action, task) => {
    drop(task, "backlog", { ...SW_COLUMN_TRIGGERS, backlog: action });
    await waitFor(() => expect(action === "stop" ? stopRun : continued).toHaveBeenCalled());
  });

  // @covers FR-01.01
  it("runs no action the card does not offer, and none for a 1.0 task", async () => {
    const all: SwColumnTriggers = { backlog: "stop", in_progress: "resume", done: "resume" };
    drop(stopped, "backlog", all);
    drop(running, "in_progress", all);
    drop(change({ taskId: "t1", readOnly: undefined, swStop: true } as never), "backlog", all);
    await nothingRan();
  });
});

describe("the column of a 2.0 card on screen", () => {
  const cards = (qc: QueryClient) => qc.getQueryData<ExternalTask[]>(SW_CARDS_KEY)!;
  const moved = () => {
    const qc = new QueryClient();
    qc.setQueryData(SW_CARDS_KEY, [stopped]);
    const hook = renderHook(() => useSetBoardColumn(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    return { qc, hook };
  };

  // @covers FR-01.01
  it("shows the move before the server answers, in the 2.0 cards", async () => {
    setColumn.mockReturnValue(new Promise<never>(() => {}));
    const { qc, hook } = moved();
    act(() => hook.result.current.mutate({ taskId: ID, column: "done" }));
    await waitFor(() => expect(cards(qc)[0].boardColumn).toBe("done"));
    expect(cards(qc)[0].state).toBe("idle");
  });

  // @covers FR-01.01
  it("puts the card back when the column could not be saved", async () => {
    setColumn.mockRejectedValue(new Error("The column was not saved"));
    const { qc, hook } = moved();
    act(() => hook.result.current.mutate({ taskId: ID, column: "done" }));
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(cards(qc)[0].boardColumn).toBeUndefined();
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
