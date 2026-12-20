/*
 * ViewRow - the "View" row of the info panel's Environment section (FR-01.86 unit 4: AC-1, AC-2, AC-3, AC-5, AC-8, AC-9;
 * E-8, E-10, R-2, R-11). It reads the task-view context only; three mounted panels share one state.
 */
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { TaskViewContext, type TaskViewValue } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { MissionInfoPanel } from "./MissionInfoPanel";
import { ViewRow } from "./ViewRow";

const base: TaskViewValue = { view: "chat", settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace: () => undefined, requestReload: () => undefined, canSwitch: true, switchView: async () => true };
const withCtx = (v: Partial<TaskViewValue>, ui: React.ReactNode) => <TaskViewContext.Provider value={{ ...base, ...v }}>{ui}</TaskViewContext.Provider>;

afterEach(() => cleanup());

describe("ViewRow", () => {
  // @covers FR-01.86
  it("shows the current view and a control that switches to the other one", () => {
    const switchView = vi.fn(async () => true);
    render(withCtx({ switchView }, <ViewRow />));
    expect(screen.getByTestId("env-view")).toHaveTextContent("Chat");
    fireEvent.click(screen.getByTestId("env-view-switch"));
    expect(switchView).toHaveBeenCalledWith("terminal");
  });

  // @covers FR-01.86
  it("in the terminal view the control goes back to the chat", () => {
    const switchView = vi.fn(async () => true);
    render(withCtx({ view: "terminal", switchView }, <ViewRow />));
    expect(screen.getByTestId("env-view")).toHaveTextContent("Terminal");
    fireEvent.click(screen.getByTestId("env-view-switch"));
    expect(switchView).toHaveBeenCalledWith("chat");
  });

  // @covers FR-01.86
  it.each([
    ["Settings say terminal (no switch offered)", { canSwitch: false }],
    ["the view is still pending", { view: "pending" as const }],
    ["the page offers no switch at all (a stub context)", { canSwitch: undefined }],
  ])("renders nothing when %s", (_n, over) => {
    const { container } = render(withCtx(over, <ViewRow />));
    expect(container.querySelector('[data-testid="env-view"]')).toBeNull();
  });

  // @covers FR-01.86
  it("is disabled while a switch is in flight", () => {
    render(withCtx({ switching: true }, <ViewRow />));
    expect(screen.getByTestId("env-view-switch")).toBeDisabled();
  });

  // @covers FR-01.86
  it("a confirmation question replaces the control: yes sends again with confirm, no closes it", () => {
    const switchView = vi.fn(async () => true);
    const dismissConfirm = vi.fn();
    const { rerender } = render(withCtx({ confirmFor: { to: "terminal", running: "answer" }, switchView, dismissConfirm }, <ViewRow />));
    expect(screen.getByTestId("env-view-confirm")).toHaveTextContent("running answer is stopped");
    expect(screen.queryByTestId("env-view-switch")).toBeNull();
    fireEvent.click(screen.getByTestId("env-view-confirm-yes"));
    expect(switchView).toHaveBeenCalledWith("terminal", true);
    fireEvent.click(screen.getByTestId("env-view-confirm-no"));
    expect(dismissConfirm).toHaveBeenCalled();
    rerender(withCtx({ view: "terminal", confirmFor: { to: "chat", running: "terminal" }, switchView, dismissConfirm }, <ViewRow />));
    expect(screen.getByTestId("env-view-confirm")).toHaveTextContent("terminal session");
    fireEvent.click(screen.getByTestId("env-view-confirm-yes"));
    expect(switchView).toHaveBeenLastCalledWith("chat", true);
  });

  // @covers FR-01.86
  it("an unknown or missing running kind gets a generic question, never a guessed one", () => {
    render(withCtx({ confirmFor: { to: "terminal", running: null } }, <ViewRow />));
    const text = screen.getByTestId("env-view-confirm").textContent ?? "";
    expect(text).toContain("What is running in this view is stopped");
    expect(text).not.toContain("answer");
  });

  // @covers FR-01.86
  it("names the reason under the row when a switch did not happen", () => {
    render(withCtx({ viewProblem: "The terminal session did not stop in time." }, <ViewRow />));
    expect(screen.getByTestId("env-view-problem")).toHaveTextContent("did not stop in time");
  });
});

describe("the row in every mounted panel", () => {
  const task = { taskId: "t1", projectId: "p1", cwd: "C:\\dev", state: "draft" } as unknown as ExternalTask;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const panels = (v: Partial<TaskViewValue>) => withCtx(v, (
    <QueryClientProvider client={qc}>
      {[0, 1, 2].map((i) => <div key={i} data-testid={`panel-${i}`}><MissionInfoPanel task={task} onOpenOutput={() => undefined} active={false} /></div>)}
    </QueryClientProvider>
  ));

  // @covers FR-01.86
  it("three mounted panels show the same view, and all three are disabled while one switch runs", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { rerender } = render(panels({}));
    expect(screen.getAllByTestId("env-view")).toHaveLength(3);
    for (const b of screen.getAllByTestId("env-view-switch")) expect(b).not.toBeDisabled();
    rerender(panels({ switching: true, view: "terminal" }));
    for (const row of screen.getAllByTestId("env-view")) expect(row).toHaveTextContent("Terminal");
    for (const b of screen.getAllByTestId("env-view-switch")) expect(b).toBeDisabled();
  });

  // @covers FR-01.86
  it("a default page (no switch offered) has no View row in any panel", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(panels({ canSwitch: false }));
    expect(screen.queryAllByTestId("env-view")).toHaveLength(0);
  });
});

describe("focus follows the interaction (item 11)", () => {
  // A small stateful context like the hook's: switchView asks first, a confirmed switch swaps the view after a tick.
  function Harness({ answers }: { answers: "ask" | "ok" }) {
    const [view, setView] = useState<"chat" | "terminal">("chat");
    const [confirm, setConfirm] = useState<TaskViewValue["confirmFor"]>(null);
    const [switching, setSwitching] = useState(false);
    const switchView = async (to: "chat" | "terminal", confirmed = false) => {
      setConfirm(null);
      if (answers === "ask" && !confirmed) { setConfirm({ to, running: "answer" }); return false; }
      setSwitching(true);
      await Promise.resolve();
      setView(to);
      setSwitching(false);
      return true;
    };
    const v: TaskViewValue = { ...base, view, confirmFor: confirm, switching, switchView, dismissConfirm: () => setConfirm(null) };
    return <TaskViewContext.Provider value={v}><ViewRow /><ViewRow /></TaskViewContext.Provider>;
  }

  // @covers FR-01.86
  it("moves onto Yes when the question appears, only in the instance that was used", async () => {
    render(<Harness answers="ask" />);
    const first = screen.getAllByTestId("env-view-switch")[0]!;
    first.focus();
    await act(async () => { fireEvent.click(first); });
    const yes = screen.getAllByTestId("env-view-confirm-yes");
    expect(document.activeElement).toBe(yes[0]);
    expect(document.activeElement).not.toBe(yes[1]);
  });

  // @covers FR-01.86
  it("returns to the switch button when No closes the question", async () => {
    render(<Harness answers="ask" />);
    await act(async () => { fireEvent.click(screen.getAllByTestId("env-view-switch")[1]!); });
    await act(async () => { fireEvent.click(screen.getAllByTestId("env-view-confirm-no")[1]!); });
    expect(document.activeElement).toBe(screen.getAllByTestId("env-view-switch")[1]);
  });

  // @covers FR-01.86
  it("after a successful swap focus lands on the switch button of the new state", async () => {
    render(<Harness answers="ask" />);
    await act(async () => { fireEvent.click(screen.getAllByTestId("env-view-switch")[0]!); });
    await act(async () => { fireEvent.click(screen.getAllByTestId("env-view-confirm-yes")[0]!); });
    expect(screen.getAllByTestId("env-view-current")[0]).toHaveTextContent("Terminal");
    expect(document.activeElement).toBe(screen.getAllByTestId("env-view-switch")[0]);
    expect(screen.getAllByTestId("env-view-switch")[0]).toHaveTextContent("chat");
  });

  // @covers FR-01.86
  it("an instance nobody used never takes focus", async () => {
    render(<Harness answers="ok" />);
    await act(async () => { fireEvent.click(screen.getAllByTestId("env-view-switch")[0]!); });
    expect(document.activeElement).not.toBe(screen.getAllByTestId("env-view-switch")[1]);
  });
});
