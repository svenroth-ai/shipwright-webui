/*
 * TaskCenterPane and "Open in terminal" (FR-01.86 unit 4: AC-7, E-11, R-12): the button uses the one view switch; when the
 * switch fails the client-only fallback engages so the user is never stuck; "unsupported" stays client-only.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./ViewerToggle", () => ({ ViewerToggle: () => null }));
vi.mock("./FocusModeToggle", () => ({ FocusModeToggle: () => null }));
vi.mock("../terminal/EmbeddedTerminal", () => ({ EmbeddedTerminal: () => <div data-testid="terminal-mock" /> }));
vi.mock("./TerminalNotices", () => ({ useTerminalNotices: () => ({ notices: null, onGitignoreSuggestion: vi.fn(), onPasteImageError: vi.fn() }) }));
vi.mock("../chat/ChatPane", () => ({
  ChatPane: (p: { onUnsupported: () => void; onOpenInTerminal?: () => void; onTaskViewStale?: () => void; afterTerminal?: boolean }) => (
    <div data-testid="chat-pane" data-after-terminal={String(p.afterTerminal === true)}>
      <button data-testid="unsupported" onClick={p.onUnsupported} />
      <button data-testid="open-terminal" onClick={p.onOpenInTerminal} />
      <button data-testid="stale" onClick={p.onTaskViewStale} />
    </div>
  ),
}));

import { TaskViewContext } from "../../contexts/TaskViewContext";
import type { ExternalTask } from "../../lib/externalApi";
import type { TaskViewValue } from "../../lib/taskViewMode";
import { ChatSlotProvider, useChatSlotPlace } from "./chatSlot";
import { TaskCenterPane } from "./TaskCenterPane";

const TASK = { taskId: "t1", state: "draft" } as unknown as ExternalTask;
const ctx = (over: Partial<TaskViewValue> = {}): TaskViewValue => ({ view: "chat", settingChanged: false, fallBackToTerminal: vi.fn(), showWorkspace: vi.fn(), requestReload: vi.fn(), ...over });
function MissionPlace() { const ref = useChatSlotPlace("mission", true); return <div ref={ref} data-testid="mission-place" />; }
const page = (c: TaskViewValue, inMission = false) => (
  <ChatSlotProvider scope="t1">
    {inMission ? <MissionPlace /> : null}
    <TaskViewContext.Provider value={c}>
      <TaskCenterPane task={TASK} phone={false} active terminalRef={null} onReadyChange={() => undefined} fileLinks={undefined as never} />
    </TaskViewContext.Provider>
  </ChatSlotProvider>
);

describe("Open in terminal uses the one switch", () => {
  // @covers FR-01.86
  it("calls switchView terminal and does not touch the client-only fallback when it succeeds", async () => {
    const c = ctx({ switchView: vi.fn(async () => true) });
    render(page(c));
    fireEvent.click(await screen.findByTestId("open-terminal"));
    await waitFor(() => expect(c.switchView).toHaveBeenCalledWith("terminal"));
    expect(c.fallBackToTerminal).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("falls back to the client-only terminal when the switch fails", async () => {
    const c = ctx({ switchView: vi.fn(async () => false) });
    render(page(c));
    fireEvent.click(await screen.findByTestId("open-terminal"));
    await waitFor(() => expect(c.fallBackToTerminal).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("without a switch (a stub context) it is the client-only fallback at once", async () => {
    const c = ctx();
    render(page(c));
    fireEvent.click(await screen.findByTestId("open-terminal"));
    await waitFor(() => expect(c.fallBackToTerminal).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("a chat the engine refuses by design stays a client-only fallback, no request", async () => {
    const c = ctx({ switchView: vi.fn(async () => true) });
    render(page(c));
    fireEvent.click(await screen.findByTestId("unsupported"));
    expect(c.fallBackToTerminal).toHaveBeenCalledTimes(1);
    expect(c.switchView).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("from the Mission tab a left chat shows the workspace, from the home place it does not", async () => {
    const mission = ctx({ switchView: vi.fn(async () => true) });
    const view = render(page(mission, true));
    fireEvent.click(await screen.findByTestId("open-terminal"));
    await waitFor(() => expect(mission.showWorkspace).toHaveBeenCalledTimes(1));
    view.unmount();
    const home = ctx({ switchView: vi.fn(async () => true) });
    render(page(home));
    fireEvent.click(await screen.findByTestId("open-terminal"));
    await waitFor(() => expect(home.switchView).toHaveBeenCalled());
    expect(home.showWorkspace).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("hands the pane the stale-view refresh and the after-terminal flag from the context", async () => {
    const refreshTask = vi.fn();
    render(page(ctx({ refreshTask, justLeftTerminal: true })));
    expect(await screen.findByTestId("chat-pane")).toHaveAttribute("data-after-terminal", "true");
    fireEvent.click(screen.getByTestId("stale"));
    expect(refreshTask).toHaveBeenCalledTimes(1);
  });
});
