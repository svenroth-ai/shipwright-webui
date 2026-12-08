/*
 * Task Detail on a phone (FR-01.38, mobile-app unit 3): the tab state, the four
 * tabs, the menu sheet, the Mission/Info bodies and the terminal notices.
 *
 * @covers FR-01.38
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import type { ExternalTask } from "../../lib/externalApi";

const visibleMock = vi.fn<() => boolean | undefined>(() => true);
vi.mock("../../hooks/useMissionContext", () => ({
  useMissionContext: () => ({ data: { missionTabVisible: visibleMock() } }),
}));
vi.mock("./mission/MissionInfoSidebar", () => ({
  MissionInfoSidebar: ({ embed, visible }: { embed: { segment: string; onSegmentChange: (s: "viewer") => void }; visible: boolean }) => (
    <div data-testid="side-stub" data-segment={embed.segment} data-visible={String(visible)}>
      <button type="button" onClick={() => embed.onSegmentChange("viewer")}>open</button>
    </div>
  ),
}));
vi.mock("./mission/MissionLeftPanel", () => ({
  MissionLeftPanel: ({ part, description }: { part: string; description?: string | null }) => (
    <div data-testid={`left-${part}`}>{description}</div>
  ),
}));
vi.mock("./mission/AgentsPill", () => ({ AgentsPill: () => <div data-testid="agents-pill" /> }));
vi.mock("./mission/Instruments", () => ({ Instruments: () => <div data-testid="instruments-stub" /> }));
vi.mock("./WatchedByControl", () => ({ WatchedByControl: () => <div data-testid="watch-stub" /> }));
vi.mock("./ProjectChipMenu", () => ({ ProjectChipMenu: () => <button type="button">project</button> }));

import { useTaskDetailTabs } from "../../hooks/useTaskDetailTabs";
import { missionSideFits, tabletColumnPlan, usesPhoneLayout } from "../../hooks/useTaskDetailLayout";
import { buildTaskMissionDeepLink, parseMissionIntent } from "../../lib/taskDeepLink";
import { PhoneTaskTabs } from "./PhoneTaskTabs";
import { HeaderMenuSheet } from "./TaskDetailHeader/HeaderMenuSheet";
import { headerMenuEntries, type HeaderMenuItemsProps } from "./TaskDetailHeader/headerMenuModel";
import { MissionPhoneBody } from "./mission/MissionPhoneBody";
import { useTerminalNotices } from "./TerminalNotices";

beforeEach(() => {
  localStorage.clear();
  visibleMock.mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// @covers FR-01.38
describe("useTaskDetailTabs", () => {
  it("starts on the terminal and derives each phone tab", () => {
    const { result } = renderHook(() => useTaskDetailTabs(true));
    expect(result.current.phoneTab).toBe("terminal");
    for (const tab of ["files", "mission", "info", "terminal"] as const) {
      act(() => result.current.selectPhoneTab(tab));
      expect(result.current.phoneTab).toBe(tab);
      expect(result.current.workspaceShown).toBe(tab === "files" || tab === "terminal");
    }
  });

  it("a linked Mission view is not saved; choosing a tab ends it", () => {
    const { result } = renderHook(() => useTaskDetailTabs(false));
    act(() => result.current.showLinkedMission());
    expect(result.current.missionTab).toBe("mission");
    expect(localStorage.getItem("webui:task-detail-mission-tab") ?? "").not.toContain("mission");
    act(() => result.current.showTerminal());
    expect(result.current.missionTab).toBe("files");
    expect(result.current.activePane).toBe("center");
  });

  it("does not carry a linked Mission view, Info or the pane to the next task", () => {
    const { result, rerender } = renderHook(({ id }) => useTaskDetailTabs(true, id), { initialProps: { id: "a" } });
    act(() => result.current.showLinkedMission());
    expect(result.current.phoneTab).toBe("mission");
    rerender({ id: "b" });
    expect(result.current.phoneTab).toBe("terminal");
    act(() => result.current.selectPhoneTab("info"));
    rerender({ id: "c" });
    expect(result.current.phoneTab).toBe("terminal");
  });

  it("Info does not exist off the phone", () => {
    const { result } = renderHook(() => useTaskDetailTabs(false));
    act(() => result.current.openInfo());
    expect(result.current.infoOpen).toBe(false);
  });
});

// @covers FR-01.38
describe("layout numbers and the Mission deep link", () => {
  it("keeps 480px for the terminal", () => {
    expect(tabletColumnPlan(900, 16)).toEqual({ filesInRight: true });
    expect(tabletColumnPlan(1012, 16)).toEqual({ filesInRight: false });
    expect(missionSideFits(1024)).toBe(false);
    expect(missionSideFits(1180)).toBe(true);
  });

  it("an upright tablet gets the phone layout, a landscape one keeps columns", () => {
    for (const width of [768, 820, 834, 1024]) expect(usesPhoneLayout(width, true)).toBe(true);
    for (const width of [900, 1024, 1180]) expect(usesPhoneLayout(width, false)).toBe(false);
    // Too narrow even for two columns (a phone held sideways).
    expect(usesPhoneLayout(844, false)).toBe(true);
    // Upright but wide enough for three columns.
    expect(usesPhoneLayout(1200, true)).toBe(false);
  });

  it("round-trips ?pane=mission", () => {
    const link = buildTaskMissionDeepLink("a b");
    expect(link).toBe("/tasks/a%20b?pane=mission");
    expect(parseMissionIntent(link.slice(link.indexOf("?")))).toBe(true);
    expect(parseMissionIntent("?pane=terminal")).toBe(false);
  });
});

// @covers FR-01.38
describe("PhoneTaskTabs", () => {
  it("offers Mission, Terminal, Files, Info", () => {
    const onChange = vi.fn();
    render(<PhoneTaskTabs taskId="t" value="terminal" onChange={onChange} />);
    expect(screen.getAllByRole("radio").map((t) => t.textContent)).toEqual(["Mission", "Terminal", "Files", "Info"]);
    fireEvent.click(screen.getByTestId("pane-tab-info"));
    expect(onChange).toHaveBeenCalledWith("info");
  });

  it("drops Mission when the task has none and leaves it", () => {
    visibleMock.mockReturnValue(false);
    const onChange = vi.fn();
    render(<PhoneTaskTabs taskId="t" value="mission" onChange={onChange} />);
    expect(screen.queryByTestId("mission-tab-mission")).toBeNull();
    expect(onChange).toHaveBeenCalledWith("terminal");
  });
});

function menuProps(state: string): HeaderMenuItemsProps {
  return {
    task: { state } as unknown as ExternalTask,
    showDebug: false,
    onRename: vi.fn(), onEditTask: vi.fn(), onCopyUuid: vi.fn(), onCopyResumeCommand: vi.fn(),
    onOpenProjectPicker: vi.fn(), onMoveToBacklog: vi.fn(), onReopen: vi.fn(), onClose: vi.fn(),
    onStopTerminal: vi.fn(), onDeleteClick: vi.fn(), onOpenClearHistory: vi.fn(), onToggleDebug: vi.fn(),
  };
}

// @covers FR-01.38
describe("header menu", () => {
  it("gates entries by task state", () => {
    const ids = (s: string) => headerMenuEntries(menuProps(s)).map((e) => e.id);
    expect(ids("draft")).not.toContain("copy-resume-command");
    expect(ids("active")).toContain("backlog");
    expect(ids("done")).toContain("reopen");
    expect(headerMenuEntries(menuProps("done")).find((e) => e.id === "close")?.disabled).toBe(true);
  });

  it("ends with the housekeeping group, Delete last", () => {
    const entries = headerMenuEntries(menuProps("active"));
    expect(entries.slice(-3).map((e) => e.id)).toEqual(["clear-history", "toggle-debug", "delete"]);
    expect(entries.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["clear-history"]);
    render(<HeaderMenuSheet open onOpenChange={() => {}} entries={entries} />);
    expect(document.querySelectorAll(".task-menu-sep")).toHaveLength(1);
  });

  it("sheet: closes first, then acts; a copy runs inside the tap", () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { clipboard: {} });
    const props = menuProps("active");
    const onOpenChange = vi.fn();
    render(<HeaderMenuSheet open onOpenChange={onOpenChange} entries={headerMenuEntries(props)} />);
    fireEvent.click(screen.getByTestId("task-detail-menu-copy-uuid"));
    expect(props.onCopyUuid).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("task-detail-menu-rename"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onRename).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(100));
    expect(props.onRename).toHaveBeenCalled();
  });
});

// @covers FR-01.38
describe("MissionPhoneBody", () => {
  const body = (view: "mission" | "info", description?: string) => (
    <MemoryRouter>
      <MissionPhoneBody
        view={view}
        task={{ taskId: "t", description } as unknown as ExternalTask}
        model={{} as never}
        artifacts={null}
        runLive={false}
        activeNode={null}
        onNodeClick={() => {}}
        middle={<div data-testid="feed" />}
        agents={{ agents: [{}] } as never}
        request={null}
        docs={{} as never}
      />
    </MemoryRouter>
  );

  it("Mission is state, feed, agents; Info holds the lookups; both stay mounted", () => {
    const view = render(body("mission"));
    const mission = screen.getByTestId("mission-panel-activity");
    expect([...mission.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid"))).toEqual(["left-state", "feed", "agents-pill"]);
    expect(screen.getByTestId("side-stub")).toHaveAttribute("data-visible", "false");
    view.rerender(body("info"));
    expect(screen.getByTestId("mission-panel-activity")).not.toBeVisible();
    expect(screen.getByTestId("left-about")).toBeInTheDocument();
    expect(screen.getByTestId("mission-open-ships-log")).toHaveAttribute("href", "/projects");
  });

  it("Info carries the watcher, the instruments and the task's own brief", () => {
    const view = render(body("mission", "  A brief  "));
    expect(screen.queryByTestId("watch-stub")).toBeNull(); // hidden Info asks for nothing
    view.rerender(body("info", "  A brief  "));
    const info = screen.getByTestId("mission-panel-info");
    expect(info).toContainElement(screen.getByTestId("watch-stub"));
    expect(info).toContainElement(screen.getByTestId("instruments-stub"));
    expect(screen.getByTestId("left-about")).toHaveTextContent("A brief");
  });

  it("an opened document has a way back to Info", () => {
    render(body("info"));
    fireEvent.click(screen.getByText("open"));
    expect(screen.queryByTestId("left-about")).toBeNull();
    fireEvent.click(screen.getByTestId("info-viewer-back"));
    expect(screen.getByTestId("side-stub")).toHaveAttribute("data-segment", "info");
  });
});

// @covers FR-01.38
describe("terminal notices", () => {
  function Notices() {
    const n = useTerminalNotices("t1");
    return (
      <>
        <button type="button" onClick={n.onGitignoreSuggestion}>suggest</button>
        <button type="button" onClick={() => n.onPasteImageError("too large")}>fail</button>
        {n.notices}
      </>
    );
  }

  it("shows a paste error and lets it be dismissed", () => {
    render(<Notices />);
    fireEvent.click(screen.getByText("fail"));
    expect(screen.getByRole("alert")).toHaveTextContent("too large");
    fireEvent.click(screen.getByTestId("paste-image-error-dismiss"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the suggestion open with the reason when appending fails, closes on success", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: "no_write" }) })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    render(<Notices />);
    fireEvent.click(screen.getByText("suggest"));
    await act(async () => void fireEvent.click(screen.getByTestId("gitignore-suggestion-append")));
    expect(screen.getByTestId("gitignore-suggestion-error")).toHaveTextContent("no_write");
    await act(async () => void fireEvent.click(screen.getByTestId("gitignore-suggestion-append")));
    expect(screen.queryByTestId("gitignore-suggestion-toast")).toBeNull();
  });
});
