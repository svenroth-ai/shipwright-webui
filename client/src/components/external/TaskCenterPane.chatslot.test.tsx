/*
 * TaskCenterPane with the chat slot (FR-01.86, unit 3c: AC-4/AC-5 at unit level, R-3, R-9, R-10).
 * The chat pane is mocked: what matters is where its one instance lives and what leaving the chat does.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/useSwDraft", () => ({ useIsSwDraft: () => false }));
vi.mock("./ViewerToggle", () => ({ ViewerToggle: () => null }));
vi.mock("./FocusModeToggle", () => ({ FocusModeToggle: () => null }));
vi.mock("../terminal/EmbeddedTerminal", () => ({ EmbeddedTerminal: () => <div data-testid="terminal-mock" /> }));
vi.mock("./TerminalNotices", () => ({ useTerminalNotices: () => ({ notices: null, onGitignoreSuggestion: vi.fn(), onPasteImageError: vi.fn() }) }));
let mounts = 0;
vi.mock("../chat/ChatPane", async () => {
  const { useEffect, useState: useS } = await import("react");
  return {
    ChatPane: ({ place, active, onUnsupported }: { place: string; active: boolean; onUnsupported: () => void }) => {
      const [draft, setDraft] = useS("");
      useEffect(() => { mounts += 1; }, []);
      return (
        <div data-testid="chat-pane" data-place={place} data-active={String(active)}>
          <textarea data-testid="chat-input" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button data-testid="leave" onClick={onUnsupported} />
        </div>
      );
    },
  };
});

import { TaskViewContext } from "../../contexts/TaskViewContext";
import type { ExternalTask } from "../../lib/externalApi";
import type { TaskViewValue } from "../../lib/taskViewMode";
import { ChatSlotProvider, useChatSlotPlace } from "./chatSlot";
import { TaskCenterPane } from "./TaskCenterPane";

const TASK = { taskId: "t1", state: "draft" } as unknown as ExternalTask;
const value = (over: Partial<TaskViewValue> = {}): TaskViewValue => ({ view: "chat", settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined, ...over });

function MissionBox({ shown }: { shown: boolean }) {
  const ref = useChatSlotPlace("mission", shown);
  return <div ref={ref} data-testid="mission-box" />;
}
function Page({ ctx, mission, active = true }: { ctx: TaskViewValue; mission: boolean | "hidden"; active?: boolean }) {
  return (
    <ChatSlotProvider scope="t1">
      <TaskViewContext.Provider value={ctx}>
        <TaskCenterPane task={TASK} phone={false} active={active} terminalRef={null} onReadyChange={() => undefined} fileLinks={undefined as never} />
        {mission && <MissionBox shown={mission === true} />}
      </TaskViewContext.Provider>
    </ChatSlotProvider>
  );
}
const tree = (n: ReactNode) => <StrictMode>{n}</StrictMode>;

describe("TaskCenterPane in chat view", () => {
  // @covers FR-01.86
  it("creates the chat once and keeps it, with its draft, through every change of place", async () => {
    mounts = 0;
    const view = render(tree(<Page ctx={value()} mission={false} />));
    const input = (await screen.findByTestId("chat-input")) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "half a thought" } });
    expect(screen.getByTestId("task-detail-chat-home").contains(input)).toBe(true);
    expect(screen.getByTestId("task-detail-chat-home").childElementCount).toBe(1); // the container only
    for (let i = 0; i < 5; i += 1) {
      view.rerender(tree(<Page ctx={value()} mission active={false} />));
      expect(screen.getByTestId("mission-box").contains(input)).toBe(true);
      expect(screen.getByTestId("chat-pane")).toHaveAttribute("data-place", "mission");
      expect(screen.getByTestId("chat-pane")).toHaveAttribute("data-active", "true"); // visible in the Mission tab although the workspace is hidden
      view.rerender(tree(<Page ctx={value()} mission="hidden" active />));
      expect(screen.getByTestId("task-detail-chat-home").contains(input)).toBe(true);
      expect(screen.getByTestId("chat-pane")).toHaveAttribute("data-place", "home");
    }
    expect(screen.getAllByTestId("chat-input")).toHaveLength(1);
    expect(screen.getByTestId("chat-input")).toBe(input);
    expect(input.value).toBe("half a thought");
    expect(mounts).toBeLessThanOrEqual(2); // StrictMode's own double mount, never one per switch
  });

  // @covers FR-01.86
  it("the 'setting changed' notice is part of the moved column (R-9)", async () => {
    const view = render(<Page ctx={value({ settingChanged: true })} mission />);
    await screen.findByTestId("chat-pane");
    expect(screen.getByTestId("mission-box")).toContainElement(screen.getByTestId("task-view-reload-notice"));
    view.rerender(<Page ctx={value({ settingChanged: true })} mission="hidden" />);
    expect(screen.getByTestId("task-detail-chat-home")).toContainElement(screen.getByTestId("task-view-reload-notice"));
    expect(screen.getAllByTestId("task-view-reload-notice")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("leaving the chat while the Mission place is active also shows the workspace tab (R-10)", async () => {
    const showWorkspace = vi.fn();
    const switchView = vi.fn(async () => true);
    render(<Page ctx={value({ showWorkspace, switchView })} mission />);
    fireEvent.click(await screen.findByTestId("leave"));
    expect(switchView).toHaveBeenCalledWith("terminal");
    await vi.waitFor(() => expect(showWorkspace).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.86
  it("leaving the chat from the home place does not switch tabs", async () => {
    const showWorkspace = vi.fn();
    const switchView = vi.fn(async () => true);
    render(<Page ctx={value({ showWorkspace, switchView })} mission={false} />);
    fireEvent.click(await screen.findByTestId("leave"));
    expect(switchView).toHaveBeenCalledWith("terminal");
    await Promise.resolve();
    expect(showWorkspace).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("switching to the terminal with place and portal unmounting in one commit does not throw", async () => {
    function Switch() {
      const [view, setView] = useState<TaskViewValue["view"]>("chat");
      const ctx = value({ view, switchView: async () => { setView("terminal"); return true; } });
      return <Page ctx={ctx} mission={view === "chat"} />;
    }
    render(<Switch />);
    const leave = await screen.findByTestId("leave");
    await act(async () => { fireEvent.click(leave); });
    expect(screen.getByTestId("terminal-mock")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).toBeNull();
  });

  // @covers FR-01.86
  it("without a provider the chat renders inside the home box as before", async () => {
    render(
      <TaskViewContext.Provider value={value()}>
        <TaskCenterPane task={TASK} phone={false} active terminalRef={null} onReadyChange={() => undefined} fileLinks={undefined as never} />
      </TaskViewContext.Provider>,
    );
    expect(screen.getByTestId("task-detail-chat-home")).toContainElement(await screen.findByTestId("chat-pane"));
  });
});

describe("TaskCenterPane in terminal view", () => {
  // @covers FR-01.86
  it("renders no chat element and no slot container", async () => {
    const { container } = render(<Page ctx={value({ view: "terminal" })} mission={false} />);
    await screen.findByTestId("terminal-mock");
    expect(container.querySelector('[data-testid^="chat-"], [data-chat-slot], textarea, [data-testid="task-detail-chat-home"]')).toBeNull();
  });
});
