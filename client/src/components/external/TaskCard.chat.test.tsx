/*
 * TaskCard in chat view (FR-01.86, O-1): a never-started task offers Start, no card offers Resume; terminal view is unchanged.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { TaskCard } from "./TaskCard";

const task = (over: Partial<ExternalTask> = {}): ExternalTask => ({
  taskId: "task-1", sessionUuid: "11111111-1111-1111-1111-111111111111", title: "A task", cwd: "/tmp/p", pluginDirs: [], projectId: "p1", state: "draft",
  createdAt: "2026-04-23T15:00:00Z", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, ...over,
});
function card(t: ExternalTask, taskView: "chat" | "terminal" | undefined) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (taskView) qc.setQueryData(["settings"], { taskView });
  return render(<QueryClientProvider client={qc}><MemoryRouter><TaskCard task={t} /></MemoryRouter></QueryClientProvider>);
}
afterEach(() => vi.unstubAllGlobals());

describe("the board card in chat view", () => {
  // @covers FR-01.86
  it("a never-started task offers Start and no Launch; a click calls the launch route like the header's Start", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: task(), started: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    card(task(), "chat");
    expect(screen.getByTestId("task-card-start-task-1")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-launch-task-1")).toBeNull();
    const btn = screen.getByTestId("terminal-launch-solid-start");
    expect(btn).toHaveTextContent("Start");
    fireEvent.click(btn);
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String((c as unknown[])[0]).includes("/launch"))).toBe(true));
    expect(sessionStorage.getItem("webui:pending-auto-launch:task-1")).toBeNull(); // no terminal is built
  });

  // @covers FR-01.86
  it.each<[string, Partial<ExternalTask>]>([
    ["idle", { state: "idle" }],
    ["active", { state: "active" }],
    ["a draft that ran", { state: "draft", firstJsonlObservedAt: "2026-04-23T15:00:00Z" }],
  ])("no Resume: %s", (_l, over) => {
    card(task(over), "chat");
    expect(screen.queryByTestId("task-card-resume-task-1")).toBeNull();
    expect(screen.queryByTestId("task-card-start-task-1")).toBeNull();
    expect(screen.queryByText("Resume")).toBeNull();
  });

  // @covers FR-01.86
  it("a task switched to the terminal in its info panel stays a terminal task: Launch and Resume as before", () => {
    card(task({ view: "terminal" }), "chat");
    expect(screen.getByTestId("task-card-launch-task-1")).toBeInTheDocument();
    expect(screen.getByTestId("terminal-launch-solid-launch")).toHaveTextContent("Launch");
  });

  // @covers FR-01.86
  it("terminal view (or an unreadable setting): Launch for a draft, Resume for an idle task, exactly as before", () => {
    const a = card(task(), "terminal");
    expect(screen.getByTestId("task-card-launch-task-1")).toBeInTheDocument();
    expect(screen.queryByTestId("task-card-start-task-1")).toBeNull();
    a.unmount();
    card(task({ state: "idle" }), undefined);
    expect(screen.getByTestId("task-card-resume-task-1")).toBeInTheDocument();
    expect(screen.getByTestId("terminal-launch-solid-resume")).toHaveTextContent("Resume");
  });
});
