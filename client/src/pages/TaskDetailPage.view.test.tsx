/*
 * TaskDetailPage and the per-task view (FR-01.86 unit 4: AC-2, AC-4, AC-6, R-10). The terminal and the chat pane are mocked:
 * what matters is which one the page mounts when the stored `view` of the task changes, and that a switch never
 * dispatches a stored launch by itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { forwardRef, useImperativeHandle } from "react";

vi.mock("../hooks/useExternalTasks", async (orig) => ({ ...(await orig<object>()), useExternalTask: vi.fn() }));
vi.mock("../hooks/useTaskTranscript", () => ({ useTaskTranscript: vi.fn() }));
vi.mock("../hooks/useSettings", () => ({ useSettings: vi.fn() }));
vi.mock("../components/external/TaskDetailHeader", () => ({ TaskDetailHeader: () => <div data-testid="task-detail-header-mock" /> }));
vi.mock("../components/external/TaskDetailThreePane", () => ({
  TaskDetailThreePane: ({ center }: { center: React.ReactNode }) => <div data-testid="three-pane-center">{center}</div>,
}));
vi.mock("../components/external/FilesTerminalSides", () => ({ FilesCard: () => null, ViewCard: () => null }));
vi.mock("../components/external/mission/MissionBody", () => ({ MissionBody: () => null }));
vi.mock("../components/external/mission/MissionTabRow", () => ({ MissionTabRow: () => null }));
vi.mock("../components/external/SmartViewer/EditorHost", () => ({ EditorHost: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("../components/terminal/EmbeddedTerminal", () => {
  const Mock = forwardRef<{ focus: () => void }, { taskId: string }>(function EmbeddedTerminalMock(_p, ref) {
    useImperativeHandle(ref, () => ({ focus: () => undefined }), []);
    const pending = useLaunchCoordinator().pendingLaunch;
    return <div data-testid="embedded-terminal-mock" data-pending-launch={pending?.commands.posix ?? ""} />;
  });
  return { EmbeddedTerminal: Mock };
});
vi.mock("../components/chat/ChatPane", () => ({ ChatPane: () => <div data-testid="chat-pane" /> }));

import TaskDetailPage from "./TaskDetailPage";
import { useLaunchCoordinator } from "../contexts/LaunchCoordinatorContext";
import { useExternalTask } from "../hooks/useExternalTasks";
import { useTaskTranscript } from "../hooks/useTaskTranscript";
import { useSettings } from "../hooks/useSettings";

const baseTask = { taskId: "t-123", sessionUuid: "uuid-123", title: "Demo task", state: "draft", cwd: "C:\\demo", projectId: "p-1", schemaVersion: 3 };
const setTask = (extra: object = {}) => (useExternalTask as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ data: { ...baseTask, ...extra }, error: null });
const chat = () => (useSettings as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ data: { taskView: "chat" }, isError: false, isLoading: false });

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const tree = () => (
  <QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={["/tasks/t-123"]}>
      <Routes><Route path="/tasks/:taskId" element={<TaskDetailPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>
);

describe("TaskDetailPage follows the stored view of the task", () => {
  beforeEach(() => {
    chat();
    (useTaskTranscript as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ content: "", status: "ok" });
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.clearAllMocks());

  // @covers FR-01.86
  it("a task switched to the terminal opens as a terminal on a fresh page although Settings say chat (reload, second tab)", async () => {
    setTask({ view: "terminal" });
    render(tree());
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
    expect(screen.getByTestId("task-detail-center-header")).toHaveTextContent("Terminal");
    expect(screen.queryByTestId("task-view-reload-notice")).toBeNull();
  });

  // @covers FR-01.86
  it("swaps the chat for the terminal and back without a reload when the field changes", async () => {
    setTask();
    const view = render(tree());
    await screen.findByTestId("chat-pane");
    setTask({ view: "terminal" });
    await act(async () => { view.rerender(tree()); });
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
    setTask();
    await act(async () => { view.rerender(tree()); });
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByTestId("embedded-terminal-mock")).toBeNull();
  });

  // @covers FR-01.86
  it("a launch handed over for the chat is not dispatched into the terminal when the view turns to terminal by itself", async () => {
    setTask();
    const view = render(tree());
    await screen.findByTestId("chat-pane");
    sessionStorage.setItem("webui:pending-auto-launch:t-123", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "stale-command" }, resume: false, ts: Date.now() }));
    setTask({ view: "terminal" });
    await act(async () => { view.rerender(tree()); });
    const terminal = await screen.findByTestId("embedded-terminal-mock");
    await waitFor(() => expect(sessionStorage.getItem("webui:pending-auto-launch:t-123")).toBeNull());
    expect(terminal).toHaveAttribute("data-pending-launch", "");
  });
});
