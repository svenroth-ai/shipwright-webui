/*
 * Retry / Resume of the launch-failure notice and the design-gate Approve in chat mode (FR-01.86, E-12, D-4):
 * they would queue a terminal launch nothing consumes, so unless the view is decided as terminal they are inert.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { LaunchCoordinatorProvider } from "../../../contexts/LaunchCoordinatorContext";
import { TaskViewContext } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { DesignGateDecision } from "../mission/DesignGateDecision";
import { LaunchFailureRecovery } from "./LaunchFailureRecovery";

const task = (state: string) => ({ taskId: "t1", sessionUuid: "u", cwd: "C:/x", pluginDirs: [], title: "T", projectId: "p", state, createdAt: "x", launchedAt: "x", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } }) as unknown as ExternalTask;

function wrap(view: "chat" | "terminal" | "pending", ui: React.ReactNode) {
  return render(
    <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
      <TaskViewContext.Provider value={{ view, settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined }}>{ui}</TaskViewContext.Provider>
    </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
  );
}
const fetchSpy = () => {
  const spy = vi.fn(async () => new Response(JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "c" } }), { status: 200 }));
  globalThis.fetch = spy as unknown as typeof fetch;
  return spy;
};
const actionButtons = () => ["retry", "resume"].flatMap((a) => screen.queryAllByTestId(`task-detail-failure-t1-${a}`)) as HTMLButtonElement[];

describe("LaunchFailureRecovery", () => {
  const chatAnswer = () => {
    const spy = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: {}, started: true }), { status: 200 }));
    globalThis.fetch = spy as unknown as typeof fetch;
    return spy;
  };

  // @covers FR-01.86
  it.each([["launch_failed"], ["jsonl_missing"]])("in chat mode (%s) exactly one action 'Start again' is offered and it is not locked", (state) => {
    chatAnswer();
    wrap("chat", <LaunchFailureRecovery task={task(state)} />);
    const buttons = actionButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent(/^Start again$/);
    expect(buttons[0].disabled).toBe(false);
  });

  // @covers FR-01.86
  it("after a successful 'Start again' the failure notice is gone because the answer carries the moved-on task (AC-5)", async () => {
    const answerTask = { ...task("launch_failed"), state: "awaiting_external_start" };
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: answerTask, started: true }), { status: 200 })) as unknown as typeof fetch;
    function Live() {
      const { data } = useQuery({ queryKey: ["external-task", "t1"], queryFn: async () => task("launch_failed"), initialData: task("launch_failed"), staleTime: Infinity });
      return <LaunchFailureRecovery task={data!} />;
    }
    wrap("chat", <Live />);
    fireEvent.click(actionButtons()[0]);
    await vi.waitFor(() => expect(screen.queryByTestId("task-detail-failure-t1")).toBeNull());
  });

  // @covers FR-01.86
  it("in chat mode 'Start again' sends the launch request and, on a chat answer, dispatches nothing and shows the chat", async () => {
    const spy = chatAnswer();
    const showWorkspace = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace, requestReload: () => undefined }}>
          <LaunchFailureRecovery task={task("launch_failed")} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(actionButtons()[0]);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(showWorkspace).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("R-19e/low: in terminal view a 409 view_not_saved shows its sentence, not the raw JSON", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: "view_not_saved", task: task("launch_failed") }), { status: 409 })) as unknown as typeof fetch;
    const onError = vi.fn();
    wrap("terminal", <LaunchFailureRecovery task={task("launch_failed")} onError={onError} />);
    fireEvent.click(actionButtons()[0]);
    await vi.waitFor(() => expect(onError.mock.calls.length).toBeGreaterThan(1)); // the first call clears (null)
    const shown = String(onError.mock.calls[onError.mock.calls.length - 1][0]);
    expect(shown).not.toContain("{");
    expect(shown.length).toBeGreaterThan(10);
  });

  // @covers FR-01.86
  it("while the view is still being decided they are disabled without the chat reason", () => {
    fetchSpy();
    wrap("pending", <LaunchFailureRecovery task={task("launch_failed")} />);
    for (const b of actionButtons()) { expect(b.disabled).toBe(true); expect(b.title).toBe(""); }
  });

  // @covers FR-01.86
  it("in terminal mode they are unchanged: enabled, no title, and Retry sends the launch request", async () => {
    const spy = fetchSpy();
    wrap("terminal", <LaunchFailureRecovery task={task("launch_failed")} />);
    const buttons = actionButtons();
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) { expect(b.disabled).toBe(false); expect(b.title).toBe(""); }
    fireEvent.click(screen.getByTestId("task-detail-failure-t1-retry"));
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
  });
});

describe("DesignGateDecision Approve", () => {
  // @covers FR-01.86
  it("in chat mode it offers 'Open chat' instead of Approve and sends no request", () => {
    const spy = fetchSpy();
    const showWorkspace = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}><LaunchCoordinatorProvider scopeKey="t1">
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace, requestReload: () => undefined }}>
          <DesignGateDecision task={task("in_progress")} savedRound={null} onRequestChanges={() => undefined} />
        </TaskViewContext.Provider>
      </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
    );
    expect(screen.queryByTestId("design-gate-approve")).toBeNull();
    expect(screen.getByTestId("design-gate-chat-note")).toHaveTextContent("Approve by writing in the chat");
    fireEvent.click(screen.getByTestId("design-gate-open-chat"));
    expect(showWorkspace).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("in terminal mode it is unchanged: the first click arms Confirm, which sends the launch request", async () => {
    const spy = fetchSpy();
    wrap("terminal", <DesignGateDecision task={task("in_progress")} savedRound={null} onRequestChanges={() => undefined} />);
    const approve = screen.getByTestId("design-gate-approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    expect(approve.title).toBe("");
    expect(screen.queryByTestId("design-gate-chat-note")).toBeNull();
    fireEvent.click(approve);
    fireEvent.click(screen.getByTestId("design-gate-approve-confirm"));
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
  });
});
