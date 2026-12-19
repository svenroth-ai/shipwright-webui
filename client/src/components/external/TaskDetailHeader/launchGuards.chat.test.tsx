/*
 * Retry / Resume of the launch-failure notice and the design-gate Approve in chat mode (FR-01.86, E-12, D-4):
 * they would queue a terminal launch nothing consumes, so unless the view is decided as terminal they are inert.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
      <TaskViewContext.Provider value={{ view, settingChanged: false, fallBackToTerminal: () => undefined }}>{ui}</TaskViewContext.Provider>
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
  // @covers FR-01.86
  it.each([["launch_failed"], ["jsonl_missing"]])("in chat mode (%s) its actions are disabled with the reason and no request goes out", (state) => {
    const spy = fetchSpy();
    wrap("chat", <LaunchFailureRecovery task={task(state)} />);
    const buttons = actionButtons();
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) {
      expect(b.disabled).toBe(true);
      expect(b.title).toBe("This task runs as a chat");
      fireEvent.click(b);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("locked in chat mode the Retry label stays Retry and a visible note says why (F-3, F-4)", () => {
    fetchSpy();
    wrap("chat", <LaunchFailureRecovery task={task("launch_failed")} />);
    expect(screen.getByTestId("task-detail-failure-t1-retry")).toHaveTextContent(/^Retry$/);
    expect(screen.getByTestId("task-detail-failure-t1-locked-note")).toHaveTextContent("This task runs as a chat");
  });

  // @covers FR-01.86
  it("in terminal mode there is no locked note", () => {
    fetchSpy();
    wrap("terminal", <LaunchFailureRecovery task={task("launch_failed")} />);
    expect(screen.queryByTestId("task-detail-failure-t1-locked-note")).toBeNull();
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
  it("in chat mode it is disabled with the reason and no request goes out", () => {
    const spy = fetchSpy();
    wrap("chat", <DesignGateDecision task={task("in_progress")} savedRound={null} onRequestChanges={() => undefined} />);
    const approve = screen.getByTestId("design-gate-approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(approve.title).toBe("This task runs as a chat");
    expect(screen.getByTestId("design-gate-chat-note")).toHaveTextContent("Approve by writing in the chat");
    fireEvent.click(approve);
    expect(screen.queryByTestId("design-gate-approve-confirm")).toBeNull();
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
