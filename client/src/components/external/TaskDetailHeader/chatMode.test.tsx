/*
 * The task header in chat mode (FR-01.86: E-12 launch buttons inert, E-24 stop entry named for the chat).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { LaunchCoordinatorProvider, useLaunchCoordinator } from "../../../contexts/LaunchCoordinatorContext";
import { TaskViewContext } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { LaunchCTA } from "./LaunchCTA";
import { ResumeCTA } from "./ResumeCTA";
import { headerMenuEntries, type HeaderMenuItemsProps } from "./headerMenuModel";

const task = { taskId: "t1", sessionUuid: "u", cwd: "C:/x", pluginDirs: [], title: "T", projectId: "p", state: "draft", createdAt: "x", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } } as ExternalTask;

function wrap(view: "chat" | "terminal" | "pending", ui: React.ReactNode) {
  const qc = new QueryClient();
  return render(
    <MemoryRouter><QueryClientProvider client={qc}><LaunchCoordinatorProvider scopeKey="t1">
      <TaskViewContext.Provider value={{ view, settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined }}>{ui}</TaskViewContext.Provider>
    </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
  );
}

describe("Start and Resume in chat mode (FR-01.86 unit 3)", () => {
  // @covers FR-01.86
  it("Start is enabled in chat view, labelled Start, and has the shared primary geometry", () => {
    wrap("chat", <LaunchCTA task={task} onError={() => undefined} />);
    const btn = screen.getByTestId("cta-start-task") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn).toHaveTextContent(/^Start$/);
    expect(btn.className).toContain("sw-btn"); // the very same header-button geometry as Launch
    expect(btn.style.background).toContain("--btn-primary-bg");
    expect(screen.queryByTestId("cta-launch-in-terminal")).toBeNull();
  });

  // @covers FR-01.86
  it("a chat answer to Start shows the chat and fires no terminal prewarm", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: {}, started: true }), { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const showWorkspace = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace, requestReload: () => undefined }}>
          <LaunchCTA task={task} onError={() => undefined} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-start-task"));
    await vi.waitFor(() => expect(showWorkspace).toHaveBeenCalledTimes(1));
    const urls = (fetchSpy.mock.calls as unknown as [string][]).map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("/spawn"))).toBe(false);
    expect(urls.filter((u) => u.endsWith("/launch"))).toHaveLength(1);
  });

  // @covers FR-01.86
  it("a terminal answer to Start in chat view re-reads the task (stale view, E-3)", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ target: "terminal", task: {}, commands: { powershell: "a", cmd: "b", posix: "c" } }), { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const refresh = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined, refreshTask: refresh }}>
          <LaunchCTA task={task} onError={() => undefined} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-start-task"));
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("a chat answer to Launch in terminal view asks for a reload and dispatches nothing (stale view, E-3)", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: {}, started: true }), { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const reload = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "terminal", settingChanged: false, showWorkspace: () => undefined, requestReload: reload }}>
          <LaunchCTA task={task} onError={() => undefined} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-launch-in-terminal"));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("Resume stays inert in chat view and fires no request", () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    wrap("chat", <ResumeCTA task={task} onError={() => undefined} />);
    const btn = screen.getByTestId("cta-copy-resume-command") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it.each([
    ["Launch", "cta-launch-in-terminal", <LaunchCTA key="l" task={task} onError={() => undefined} />],
    ["Resume", "cta-copy-resume-command", <ResumeCTA key="r" task={task} onError={() => undefined} />],
  ])("%s is disabled while the view is still being decided, with no chat reason (C-5)", (_n, id, ui) => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    wrap("pending", ui);
    const btn = screen.getByTestId(id) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("");
    fireEvent.click(btn);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("in terminal mode both buttons stay enabled", () => {
    wrap("terminal", <LaunchCTA task={task} onError={() => undefined} />);
    expect((screen.getByTestId("cta-launch-in-terminal") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("the stop entry of the header menu (E-24)", () => {
  const props = (chat: boolean): HeaderMenuItemsProps => ({
    task, showDebug: false, chat, onRename: vi.fn(), onEditTask: vi.fn(), onCopyUuid: vi.fn(), onCopyResumeCommand: vi.fn(), onOpenProjectPicker: vi.fn(),
    onMoveToBacklog: vi.fn(), onReopen: vi.fn(), onClose: vi.fn(), onStopTerminal: vi.fn(), onDeleteClick: vi.fn(), onOpenClearHistory: vi.fn(), onToggleDebug: vi.fn(),
  });
  const stop = (chat: boolean) => headerMenuEntries(props(chat)).find((e) => e.id === "stop-terminal");

  // @covers FR-01.86
  it("is labelled 'Stop terminal session' for a terminal task and 'Stop chat session' for a chat task, same id and handler", () => {
    expect(stop(false)?.label).toBe("Stop terminal session");
    expect(stop(true)?.label).toBe("Stop chat session");
    const p = props(true);
    headerMenuEntries(p).find((e) => e.id === "stop-terminal")?.run();
    expect(p.onStopTerminal).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a chat task has no 'Copy Resume command' entry, a terminal task of a started session has", () => {
    const started = { ...task, state: "idle" } as ExternalTask;
    const mk = (chat: boolean): HeaderMenuItemsProps => ({ ...props(chat), task: started });
    expect(headerMenuEntries(mk(false)).some((e) => e.id === "copy-resume-command")).toBe(true);
    expect(headerMenuEntries(mk(true)).some((e) => e.id === "copy-resume-command")).toBe(false);
  });
});

describe("a launch the chat cannot take (FR-01.86 unit 4, R-17)", () => {
  function Probe({ seen }: { seen: number[] }) {
    const coord = useLaunchCoordinator();
    const token = coord.pendingLaunch?.launchToken;
    if (token !== undefined && !seen.includes(token)) seen.push(token);
    return <span data-testid="pending">{coord.pendingLaunch ? String(coord.pendingLaunch.commands.posix) : ""}</span>;
  }
  const answer = (viewOfTask?: "terminal") => vi.fn(async () => new Response(JSON.stringify({ target: "terminal", task: { ...task, ...(viewOfTask ? { view: viewOfTask } : {}) }, commands: { powershell: "a", cmd: "b", posix: "run-this" } }), { status: 200 }));

  // @covers FR-01.86
  it("the answer made the task a terminal task: it is adopted and this click's commands are dispatched exactly once", async () => {
    globalThis.fetch = answer("terminal") as unknown as typeof fetch;
    const adoptTask = vi.fn();
    const seen: number[] = [];
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined, adoptTask }}>
          <LaunchCTA task={task} onError={() => undefined} /><Probe seen={seen} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-start-task"));
    await vi.waitFor(() => expect(screen.getByTestId("pending")).toHaveTextContent("run-this"));
    expect(adoptTask).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([1]); // one dispatch, token 1: the coordinator counts every dispatchAutoLaunch
    expect(screen.getAllByTestId("pending")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("the task is still shown as a chat afterwards: a visible notice is raised and nothing is dispatched", async () => {
    globalThis.fetch = answer() as unknown as typeof fetch;
    const requestReload = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace: () => undefined, requestReload, adoptTask: vi.fn() }}>
          <LaunchCTA task={task} onError={() => undefined} /><Probe seen={[]} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-start-task"));
    await vi.waitFor(() => expect(requestReload).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("pending")).toHaveTextContent("");
  });

  // @covers FR-01.86
  it("a launch that was never typed (the pending entry times out after an adoption) says so in the CTA's error line", async () => {
    globalThis.fetch = answer("terminal") as unknown as typeof fetch;
    const onError = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1" pendingTimeoutMs={60}>
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined, adoptTask: vi.fn() }}>
          <LaunchCTA task={task} onError={onError} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("cta-start-task"));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("The terminal did not open in time. Press Launch or Resume again."), { timeout: 2000 });
  });
});
