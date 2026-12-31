/*
 * TaskDetailPage in chat mode (FR-01.86: AC-1, E-9, E-10, E-11, E-12).
 * The terminal and the chat pane are mocked: what matters is which one the page mounts and when.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { forwardRef, useImperativeHandle } from "react";

vi.mock("../hooks/useExternalTasks", () => ({ useExternalTask: vi.fn(), detailKey: (id: string) => ["external-task", id] }));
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
    const pending = useLaunchCoordinator().pendingLaunch; // what the real terminal's injection effect reads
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
const setSettings = (v: unknown) => (useSettings as unknown as ReturnType<typeof vi.fn>).mockReturnValue(v);
const setTask = (extra: object = {}) => (useExternalTask as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ data: { ...baseTask, ...extra }, error: null });

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const tree = () => (
  <QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={["/tasks/t-123"]}>
      <Routes><Route path="/tasks/:taskId" element={<TaskDetailPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>
);
const renderPage = () => render(tree());

describe("TaskDetailPage centre pane by task view", () => {
  beforeEach(() => {
    setTask();
    (useTaskTranscript as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ content: "", status: "ok" });
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.clearAllMocks());

  // @covers FR-01.86
  it("chat setting on an ordinary task mounts the chat and never the terminal", async () => {
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    renderPage();
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByTestId("embedded-terminal-mock")).toBeNull();
    expect(screen.getByTestId("task-detail-center-header")).toHaveTextContent("Chat");
  });

  // @covers FR-01.86
  it("the chat sits in the one slot container inside the centre card's home box, the box holds nothing else (unit 3c)", async () => {
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    const { container } = renderPage();
    const chat = await screen.findByTestId("chat-pane");
    const home = screen.getByTestId("task-detail-chat-home");
    expect(home.contains(chat)).toBe(true);
    expect(home.childElementCount).toBe(1);
    expect(container.querySelectorAll("[data-chat-slot]")).toHaveLength(1);
    expect(screen.getAllByTestId("chat-pane")).toHaveLength(1);
  });

  // @covers FR-01.86
  it.each([
    ["absent", {}],
    ["terminal", { taskView: "terminal" }],
  ])("setting %s: the terminal, no element with a chat- test id, no message field", async (_n, data) => {
    setSettings({ data, isError: false, isLoading: false });
    const { container } = renderPage();
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
    expect(container.querySelector('[data-testid^="chat-"]')).toBeNull();
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.querySelector("[data-chat-slot]")).toBeNull(); // the provider is mounted, the container is never created
  });

  // @covers FR-01.86
  it("while the settings load neither pane mounts", () => {
    setSettings({ data: undefined, isError: false, isLoading: true });
    const { container } = renderPage();
    expect(screen.queryByTestId("embedded-terminal-mock")).toBeNull();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
    expect(container.querySelector('[data-testid^="chat-"]')).toBeNull();
  });

  // @covers FR-01.86
  it("failed settings mean the terminal", async () => {
    setSettings({ data: undefined, isError: true, isLoading: false });
    renderPage();
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it.each([
    ["a Codextender task", { runtime: "codex", codexIntegrationMode: "codextender" }],
    ["a claimed task", { claimedBy: "assistant-1" }],
    ["a lead task kind", { leadTaskKind: "triage" }],
    ["an assistant session", { assistantSession: { startedAt: "x" } }],
  ])("%s keeps the terminal although the setting is chat", async (_n, extra) => {
    setTask(extra);
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    renderPage();
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
  });

  // @covers FR-01.86
  it("the view is decided once: a setting flipped while the page is open does not swap the pane", async () => {
    setSettings({ data: { taskView: "terminal" }, isError: false, isLoading: false });
    const view = renderPage();
    expect(await screen.findByTestId("embedded-terminal-mock")).toBeInTheDocument();
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    await act(async () => { view.rerender(tree()); });
    expect(screen.getByTestId("embedded-terminal-mock")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
  });

  // @covers FR-01.86
  it("a pending auto-launch survives slow settings and is handed to the terminal afterwards", async () => {
    sessionStorage.setItem("webui:pending-auto-launch:t-123", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "c" }, resume: false, ts: Date.now() }));
    setSettings({ data: undefined, isError: false, isLoading: true });
    const view = renderPage();
    expect(sessionStorage.getItem("webui:pending-auto-launch:t-123")).not.toBeNull();
    setSettings({ data: { taskView: "terminal" }, isError: false, isLoading: false });
    await act(async () => { view.rerender(tree()); });
    await waitFor(() => expect(sessionStorage.getItem("webui:pending-auto-launch:t-123")).toBeNull());
  });

  // @covers FR-01.86
  it("a stored handed-off launch with a stale chat task: the task is re-read first, and when it is a terminal task now the launch is dispatched (R-18)", async () => {
    sessionStorage.setItem("webui:pending-auto-launch:t-123", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "run-this" }, resume: false, ts: Date.now() }));
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    let view: ReturnType<typeof renderPage>;
    // The fresh task is in the query cache at once; the page itself re-renders with it only LATER. The decision is made on the data
    // (dispatch now), not on what the page happens to show right after the re-read (the old setTimeout(0) timing would have shown the notice).
    const spy = vi.spyOn(qc, "invalidateQueries").mockImplementation(async () => {
      qc.setQueryData(["external-task", "t-123"], { ...baseTask, view: "terminal" });
      setTimeout(() => { setTask({ view: "terminal" }); act(() => view.rerender(tree())); }, 80);
    });
    view = renderPage();
    const terminal = await screen.findByTestId("embedded-terminal-mock");
    await waitFor(() => expect(terminal).toHaveAttribute("data-pending-launch", "run-this"));
    expect(screen.queryByTestId("task-view-reload-notice")).toBeNull();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
    spy.mockRestore();
  });

  // @covers FR-01.86
  it("a stored handed-off launch while the task is still shown as a chat after the re-read: the reload notice appears, nothing is typed, the entry is gone", async () => {
    sessionStorage.setItem("webui:pending-auto-launch:t-123", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "run-this" }, resume: false, ts: Date.now() }));
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    const spy = vi.spyOn(qc, "invalidateQueries").mockImplementation(async () => { qc.setQueryData(["external-task", "t-123"], { ...baseTask }); }); // fresh data: still a chat
    renderPage();
    await screen.findByTestId("chat-pane");
    expect(await screen.findByTestId("task-view-reload-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("embedded-terminal-mock")).toBeNull();
    expect(sessionStorage.getItem("webui:pending-auto-launch:t-123")).toBeNull();
    spy.mockRestore();
  });

  // @covers FR-01.86
  it("in chat mode without a pending launch the chat shows and no terminal mounts", async () => {
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    renderPage();
    await screen.findByTestId("chat-pane");
    expect(screen.queryByTestId("embedded-terminal-mock")).toBeNull();
  });
});

describe("failed settings with a pending auto-launch (E-9, R-4)", () => {
  beforeEach(() => {
    setTask();
    (useTaskTranscript as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ content: "", status: "ok" });
    sessionStorage.clear();
  });
  afterEach(() => vi.clearAllMocks());

  // @covers FR-01.86
  it("the terminal mounts and the pending launch reaches it", async () => {
    sessionStorage.setItem("webui:pending-auto-launch:t-123", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "run-this" }, resume: false, ts: Date.now() }));
    setSettings({ data: undefined, isError: true, isLoading: false });
    renderPage();
    const terminal = await screen.findByTestId("embedded-terminal-mock");
    await waitFor(() => expect(terminal).toHaveAttribute("data-pending-launch", "run-this"));
    expect(sessionStorage.getItem("webui:pending-auto-launch:t-123")).toBeNull();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
  });
});

describe("the reload notice, both directions (E-10, R-8)", () => {
  beforeEach(() => {
    setTask();
    (useTaskTranscript as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ content: "", status: "ok" });
    sessionStorage.clear();
  });
  afterEach(() => vi.clearAllMocks());

  // @covers FR-01.86
  it("a page that mounted the terminal and then sees chat asks for a reload and keeps the terminal", async () => {
    setSettings({ data: { taskView: "terminal" }, isError: false, isLoading: false });
    const view = renderPage();
    await screen.findByTestId("embedded-terminal-mock");
    expect(screen.queryByTestId("task-view-reload-notice")).toBeNull();
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    await act(async () => { view.rerender(tree()); });
    expect(screen.getByTestId("task-view-reload-notice")).toHaveTextContent("Reload the page");
    expect(screen.getByTestId("embedded-terminal-mock")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("a page that mounted the chat and then sees terminal asks for a reload and keeps the chat", async () => {
    setSettings({ data: { taskView: "chat" }, isError: false, isLoading: false });
    const view = renderPage();
    await screen.findByTestId("chat-pane");
    setSettings({ data: { taskView: "terminal" }, isError: false, isLoading: false });
    await act(async () => { view.rerender(tree()); });
    expect(screen.getByTestId("task-view-reload-notice")).toBeInTheDocument();
    expect(screen.getByTestId("chat-pane")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it.each([
    ["absent", {}],
    ["terminal", { taskView: "terminal" }],
  ])("an unchanged default page (%s) shows no notice and no chat element", async (_n, data) => {
    setSettings({ data, isError: false, isLoading: false });
    const { container } = renderPage();
    await screen.findByTestId("embedded-terminal-mock");
    expect(screen.queryByTestId("task-view-reload-notice")).toBeNull();
    expect(container.querySelector('[data-testid^="chat-"]')).toBeNull();
  });
});

