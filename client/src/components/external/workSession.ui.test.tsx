/*
 * workSession.ui.test.tsx — a task whose session an assistant started
 * (FR-01.82): Done ends it (asked first while it runs) on every path, nothing
 * offers Launch or Resume while it runs, and a prompt reads "Waiting for you".
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskBoardColumns } from "./TaskBoardColumns";
import { TaskCard } from "./TaskCard";
import { TaskList } from "./TaskList";
import { TaskDetailHeader } from "./TaskDetailHeader";
import { AnswerInTerminalButton } from "./BubbleTranscript/AnswerInTerminalButton";
import type { ExternalTask } from "../../lib/externalApi";
import type { TaskCardMenuProps } from "./taskCardMenuModel";

const drag = vi.hoisted(() => ({ end: undefined as undefined | ((ev: unknown) => void) }));
vi.mock("@dnd-kit/core", async (orig) => {
  const actual = await orig<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: React.ComponentProps<typeof actual.DndContext>) => {
      drag.end = props.onDragEnd as never;
      return <actual.DndContext {...props} />;
    },
  };
});
// The two menu paths without Radix's portal submenu: the card hands them these callbacks.
vi.mock("./TaskCardMenu", () => ({
  TaskCardMenu: (p: TaskCardMenuProps) => (
    <span onClick={(ev) => ev.stopPropagation()}>
      <button type="button" data-testid={`move-done-${p.taskId}`} onClick={() => p.onMoveColumn?.("done")}>move</button>
      <button type="button" data-testid={`close-${p.taskId}`} onClick={p.onClose}>close</button>
    </span>
  ),
}));

const posts: string[] = [];
beforeEach(() => {
  posts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") posts.push(String(url).replace(/^.*\/tasks\//, ""));
    return new Response(JSON.stringify({ task: { taskId: "w", state: "done" } }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const task = (over: Partial<ExternalTask> = {}): ExternalTask => ({
  taskId: "w",
  sessionUuid: "uuid-w",
  title: "Fix the handler",
  cwd: "/tmp/p",
  pluginDirs: [],
  projectId: "p",
  state: "active",
  createdAt: "2026-12-07T00:00:00Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  ...over,
});
const work = { assistant: "ada", startedAt: "2026-12-07T00:00:00Z", spawnedAt: "2026-12-07T00:00:01Z" };
const running = () => task({ assistantWork: work, assistantWorkSession: "running" });

function show(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const dropOnDone = () => act(() => drag.end?.({ active: { id: "w", data: { current: { column: "in_progress" } } }, over: { id: "done" } }));
const dialog = () => screen.queryByTestId("confirm-end-session-dialog");

describe("moving a card to Done", () => {
  // @covers FR-01.82
  it("by drag asks first while the work session runs; cancel sends nothing", async () => {
    show(<TaskBoardColumns tasks={[running()]} />);
    dropOnDone();
    expect(dialog()).not.toBeNull();
    fireEvent.click(screen.getByTestId("confirm-end-session-cancel"));
    expect(dialog()).toBeNull();
    expect(posts).toEqual([]);
  });

  // @covers FR-01.82
  it("by drag, confirmed, goes through close and never through the column move", async () => {
    show(<TaskBoardColumns tasks={[running()]} />);
    dropOnDone();
    fireEvent.click(screen.getByTestId("confirm-end-session-confirm"));
    await waitFor(() => expect(posts).toEqual(["w/close"]));
  });

  // @covers FR-01.82
  it("of an ended work session ends its terminal without asking", async () => {
    show(<TaskBoardColumns tasks={[task({ assistantWork: work, state: "idle" })]} />);
    dropOnDone();
    expect(dialog()).toBeNull();
    await waitFor(() => expect(posts).toEqual(["w/close"]));
  });

  // @covers FR-01.82
  it("asks first when the operator has a terminal open on the card since the work session ended", async () => {
    show(<TaskBoardColumns tasks={[task({ assistantWork: work, state: "idle", liveSession: true })]} />);
    dropOnDone();
    expect(dialog()).not.toBeNull();
    expect(posts).toEqual([]);
  });

  // @covers FR-01.82
  it("of an ordinary card is the plain column move, without asking", async () => {
    show(<TaskBoardColumns tasks={[task({ liveSession: true })]} />);
    dropOnDone();
    expect(dialog()).toBeNull();
    await waitFor(() => expect(posts).toEqual(["w/column"]));
  });

  // @covers FR-01.82
  it.each(["move-done-w", "close-w"])("from the card menu (%s) asks first while it runs", async (button) => {
    show(<TaskCard task={running()} />);
    fireEvent.click(screen.getByTestId(button));
    expect(dialog()).not.toBeNull();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByTestId("confirm-end-session-confirm"));
    await waitFor(() => expect(posts).toEqual(["w/close"]));
  });
});

describe("Close from the list and the detail page", () => {
  const openMenu = (testId: string) => fireEvent.keyDown(screen.getByTestId(testId), { key: "Enter" });

  // @covers FR-01.82
  it.each([
    ["the list", () => <TaskList tasks={[running()]} />, "task-list-menu-w", "task-list-close-w"],
    ["the detail page", () => <TaskDetailHeader task={running()} />, "task-detail-menu-trigger", /close \(mark done\)|mark done|close/i],
  ] as const)("asks first on %s; cancel sends nothing, confirm closes once", async (_where, ui, trigger, item) => {
    show(ui());
    const choose = () => {
      openMenu(trigger);
      fireEvent.click(typeof item === "string" ? screen.getByTestId(item) : screen.getByRole("menuitem", { name: item }));
    };
    choose();
    fireEvent.click(screen.getByTestId("confirm-end-session-cancel"));
    expect(posts).toEqual([]);
    choose();
    fireEvent.click(screen.getByTestId("confirm-end-session-confirm"));
    await waitFor(() => expect(posts).toEqual(["w/close"]));
  });
});

describe("while the work session runs", () => {
  // @covers FR-01.82
  it.each(["active", "idle", "draft", "awaiting_external_start", "jsonl_missing"] as const)("the card (%s) offers the terminal and no Launch or Resume", (state) => {
    show(<TaskCard task={task({ assistantWork: work, assistantWorkSession: "running", state })} />);
    expect(screen.getByTestId("open-work-terminal")).toBeTruthy();
    expect(screen.queryByTestId("task-card-launch-w")).toBeNull();
    expect(screen.queryByTestId("task-card-resume-w")).toBeNull();
    expect(screen.queryByTestId("task-card-failure-w")).toBeNull();
  });

  // @covers FR-01.82
  it("the list row offers the terminal", () => {
    show(<TaskList tasks={[running()]} />);
    expect(screen.getByTestId("open-work-terminal")).toBeTruthy();
    expect(screen.queryByTestId("terminal-launch-compact")).toBeNull();
  });

  // @covers FR-01.82
  it("the detail header offers the terminal and no Resume", () => {
    show(<TaskDetailHeader task={running()} />);
    expect(screen.getByTestId("open-work-terminal")).toBeTruthy();
    expect(screen.queryByTestId("cta-launch-in-terminal")).toBeNull();
    expect(screen.queryByRole("button", { name: /resume/i })).toBeNull();
  });

  // @covers FR-01.82
  it("the transcript's Answer button opens the terminal instead of copying a resume command", () => {
    show(<AnswerInTerminalButton task={running()} />);
    fireEvent.click(screen.getByTestId("open-work-terminal"));
    expect(screen.queryByTestId("askuser-answer-in-terminal")).toBeNull();
    expect(posts).toEqual([]);
  });

  // @covers FR-01.82
  it("Resume is back once the session ended, also with a plain shell open", () => {
    show(<TaskCard task={task({ assistantWork: work, state: "idle", liveSession: true })} />);
    expect(screen.getByTestId("task-card-resume-w")).toBeTruthy();
    expect(screen.queryByTestId("open-work-terminal")).toBeNull();
  });

  // @covers FR-01.82
  it("a session on a prompt reads Waiting for you on its card", () => {
    show(<TaskCard task={task({ assistantWork: work, assistantWorkSession: "waiting_for_you" })} />);
    expect(screen.getByTestId("task-card-session-waiting-w").textContent).toBe("Waiting for you");
  });
});
