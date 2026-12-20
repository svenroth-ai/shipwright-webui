/*
 * MissionBody with the chat in the middle column (FR-01.86, unit 3c: AC-1, AC-6, AC-7, AC-8, R-5, R-8, R-11).
 * The chat itself is not rendered here (TaskCenterPane portals it); what matters is the card and the place it registers.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatSlotProvider, useActiveChatPlace, useChatSlotContainer } from "../chatSlot";
import { TaskViewContext } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import type { TaskViewValue } from "../../../lib/taskViewMode";
import type { RunDetailResponse } from "../../../lib/runDataApi";

const missionStateMock = vi.fn<() => "done" | "live" | "designgate">();
const gateLoadingMock = vi.fn<() => boolean>();
vi.mock("../../../hooks/useMissionAgents", () => ({
  useMissionAgents: () => ({ agents: [], runningCount: 0, open: false, selectedId: null, loading: false, failed: false, setOpen: () => {}, select: () => {}, openFor: () => false, canOpen: () => false, refresh: () => {} }),
}));
vi.mock("./MissionInfoSidebar", async () => ({ MissionInfoSidebar: (await import("./MissionInfoSidebar.docs-stub")).MissionInfoSidebarDocsStub }));
vi.mock("../../../hooks/useMissionFileOpen", () => ({ useMissionFileOpen: () => ({ fileOpen: { projectRoot: null, open: () => {} }, request: null }) }));
vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => missionStateMock() }));
vi.mock("../../../hooks/useDesignGateLoading", () => ({ useDesignGateLoading: () => gateLoadingMock() }));
vi.mock("../../../hooks/useRunData", () => ({ useRunDetail: () => ({ data: { status: "ok", run: null } as RunDetailResponse }) }));
vi.mock("../../../hooks/useCampaigns", () => ({ useCampaigns: () => ({ data: [] }) }));
vi.mock("./DesignGateCard", () => ({ DesignGateCard: () => <div data-testid="design-gate-card-stub" /> }));
vi.mock("../../../hooks/useMissionContext", () => ({
  useMissionContext: () => ({ data: undefined }),
  useArtifactDocument: () => ({ data: undefined, isPending: false, isError: false }),
}));

import { MissionBody } from "./MissionBody";

const TASK = { projectId: "p1", taskId: "t1", title: "Survey the hull" } as unknown as ExternalTask;
const originalMatchMedia = window.matchMedia;
const ctx = (view: TaskViewValue["view"]): TaskViewValue => ({ view, settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace: () => undefined, requestReload: () => undefined });

function Probe() {
  useChatSlotContainer(true); // what TaskCenterPane does: ask for the one container
  return <span data-testid="active-place">{useActiveChatPlace()}</span>;
}
function renderBody(view: TaskViewValue["view"], props: Partial<React.ComponentProps<typeof MissionBody>> = {}, wrap: (n: ReactNode) => ReactNode = (n) => n) {
  return render(
    <ChatSlotProvider scope="t1">
      <TaskViewContext.Provider value={ctx(view)}>
        <Probe />
        {wrap(<MissionBody task={TASK} transcriptContent="" onOpenDocument={vi.fn()} {...props} />)}
      </TaskViewContext.Provider>
    </ChatSlotProvider>,
  );
}
const setCompact = (compact: boolean) => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(max-width: 1023px)" ? compact : false, media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
};

afterEach(() => {
  missionStateMock.mockReset();
  gateLoadingMock.mockReset();
  window.matchMedia = originalMatchMedia;
});

describe("MissionBody middle column for a task shown as a chat", () => {
  // @covers FR-01.86
  it("shows the chat card (not .mc-op) and no activity feed; the Mission place becomes active", () => {
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    renderBody("chat");
    const card = screen.getByTestId("mission-chat-place");
    expect(card.tagName).toBe("SECTION");
    for (const cls of ["ft-card", "ft-term", "mc-chat-place"]) expect(card.classList.contains(cls)).toBe(true);
    expect(card.classList.contains("mc-op")).toBe(false);
    expect(screen.queryByTestId("mission-activity-feed")).toBeNull();
    expect(screen.getByTestId("mission-chat-box").childElementCount).toBe(1); // only the moved container
    expect(screen.getByTestId("active-place")).toHaveTextContent("mission");
    expect(card.parentElement).toBe(screen.getByTestId("mission-panel-activity"));
  });

  // @covers FR-01.86
  it("a design gate keeps its card", () => {
    missionStateMock.mockReturnValue("designgate");
    gateLoadingMock.mockReturnValue(false);
    renderBody("chat");
    expect(screen.getByTestId("design-gate-card-stub")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-chat-place")).toBeNull();
    expect(screen.getByTestId("active-place")).toHaveTextContent("home");
  });

  // @covers FR-01.86
  it("keeps the feed while the design-gate answer is loading, then shows the chat", () => {
    missionStateMock.mockReturnValue("done");
    gateLoadingMock.mockReturnValue(true);
    const view = renderBody("chat");
    expect(screen.getByTestId("mission-activity-feed")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-chat-place")).toBeNull();
    gateLoadingMock.mockReturnValue(false);
    view.rerender(
      <ChatSlotProvider scope="t1">
        <TaskViewContext.Provider value={ctx("chat")}><Probe /><MissionBody task={TASK} transcriptContent="" onOpenDocument={vi.fn()} /></TaskViewContext.Provider>
      </ChatSlotProvider>,
    );
    expect(screen.getByTestId("mission-chat-place")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-activity-feed")).toBeNull();
  });

  // @covers FR-01.86
  it("the phone keeps the state summary and the activity (AC-7)", () => {
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    renderBody("chat", { phoneView: "mission" });
    expect(screen.getByTestId("mission-activity-feed")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-chat-place")).toBeNull();
  });

  // @covers FR-01.86
  it.each(["terminal", "pending"] as const)("view %s: the activity feed, no chat card, markup unchanged (AC-8)", (view) => {
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    const { container } = renderBody(view);
    expect(screen.getByTestId("mission-activity-feed")).toBeInTheDocument();
    expect(container.querySelector(".mc-chat-place, [data-chat-slot], textarea")).toBeNull();
    const bare = render(<MissionBody task={TASK} transcriptContent="" onOpenDocument={vi.fn()} />);
    expect(container.querySelector('[data-testid="task-detail-mission"]')?.outerHTML).toBe(bare.container.querySelector('[data-testid="task-detail-mission"]')?.outerHTML);
  });

  // @covers FR-01.86
  it("compact layout: the chat takes the Activity panel and is the active place only while that panel is shown", () => {
    setCompact(true);
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    renderBody("chat");
    const activity = screen.getByTestId("mission-panel-activity");
    expect(within(activity).getByTestId("mission-chat-place")).toBeInTheDocument();
    expect(screen.getByTestId("active-place")).toHaveTextContent("home"); // Overview is in front
    fireEvent.click(screen.getByTestId("mission-compact-tab-activity"));
    expect(screen.getByTestId("active-place")).toHaveTextContent("mission");
    fireEvent.click(screen.getByTestId("mission-compact-tab-info"));
    expect(screen.getByTestId("active-place")).toHaveTextContent("home");
    fireEvent.click(screen.getByTestId("mission-compact-tab-overview"));
    expect(screen.getByTestId("active-place")).toHaveTextContent("home");
  });

  // @covers FR-01.86
  it("a body that is mounted but hidden is not the active place", () => {
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    renderBody("chat", { shown: false });
    expect(screen.getByTestId("active-place")).toHaveTextContent("home");
  });

  // @covers FR-01.86
  it("unmounting the body gives the place back (home is active again)", () => {
    missionStateMock.mockReturnValue("live");
    gateLoadingMock.mockReturnValue(false);
    function Page({ mounted }: { mounted: boolean }) {
      return (
        <ChatSlotProvider scope="t1">
          <TaskViewContext.Provider value={ctx("chat")}>
            <Probe />
            {mounted && <MissionBody task={TASK} transcriptContent="" onOpenDocument={vi.fn()} />}
          </TaskViewContext.Provider>
        </ChatSlotProvider>
      );
    }
    const view = render(<Page mounted />);
    expect(screen.getByTestId("active-place")).toHaveTextContent("mission");
    act(() => view.rerender(<Page mounted={false} />));
    expect(screen.getByTestId("active-place")).toHaveTextContent("home");
  });
});
