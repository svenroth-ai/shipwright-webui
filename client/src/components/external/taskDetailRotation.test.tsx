/*
 * Turning a tablet (FR-01.38): nothing that holds the user's work is remounted.
 *
 * @covers FR-01.38
 */
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";

import type { ExternalTask } from "../../lib/externalApi";

vi.mock("./SmartViewer/MarkdownEditorModal", () => ({
  MarkdownEditorModal: ({ path, onSaved, onOpenChange }: { path: string; onSaved: () => void; onOpenChange: (o: boolean) => void }) => (
    <div data-testid="editor-stub">
      <textarea aria-label={path} />
      <button type="button" onClick={onSaved}>save</button>
      <button type="button" onClick={() => onOpenChange(false)}>close</button>
    </div>
  ),
}));
vi.mock("../../hooks/useMissionContext", () => ({ useMissionContext: () => ({ data: undefined }) }));
const asked = vi.hoisted(() => ({ live: [] as unknown[], agents: [] as unknown[] }));
vi.mock("../../hooks/useMissionLive", () => ({
  useMissionLive: (_task: unknown, _content: unknown, options: { active?: boolean }) => {
    asked.live.push(options.active);
    return { missionState: "running", feed: { cards: [] }, nodes: [] };
  },
}));
vi.mock("../../hooks/useMissionAgents", () => ({
  useMissionAgents: (taskId: unknown) => {
    asked.agents.push(taskId);
    return { agents: [], setOpen: () => {}, openFor: () => false, canOpen: () => false };
  },
}));
vi.mock("../../hooks/useMissionFileOpen", () => ({ useMissionFileOpen: () => ({ fileOpen: null, request: null }) }));
vi.mock("./mission/MissionLeftPanel", () => ({ MissionLeftPanel: () => <div /> }));
vi.mock("./mission/MissionActivityFeed", () => ({ MissionActivityFeed: () => <div data-testid="feed" /> }));
vi.mock("./mission/PhoneInfoHead", () => ({ PhoneInfoHead: () => null }));
vi.mock("./mission/AgentsDock", () => ({ AgentsDock: () => null }));
vi.mock("./mission/MissionInfoSidebar", () => ({
  MissionInfoSidebar: function Stub({ visible }: { visible: boolean }) {
    const [typed, setTyped] = useState("");
    return <input data-testid="side-state" data-visible={String(visible)} value={typed} onChange={(e) => setTyped(e.target.value)} />;
  },
}));

import { useTaskDetailTabs } from "../../hooks/useTaskDetailTabs";
import { MissionBody } from "./mission/MissionBody";
import { EditorHost, useEditorHost } from "./SmartViewer/EditorHost";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

const task = { taskId: "t", projectId: "p", state: "idle" } as ExternalTask;
const body = (phoneView?: "mission" | "info", shown = true) => (
  <MissionBody task={task} transcriptContent="" onOpenDocument={() => {}} phoneView={phoneView} shown={shown} />
);

// @covers FR-01.38
describe("MissionBody across layouts", () => {
  it("keeps the feed and the sidebar's state from columns to phone and back", () => {
    const view = render(body());
    const feed = screen.getByTestId("feed");
    fireEvent.change(screen.getByTestId("side-state"), { target: { value: "draft" } });
    for (const next of [body("mission"), body("info"), body("info", false), body()]) {
      view.rerender(next);
      expect(screen.getByTestId("feed")).toBe(feed);
      expect(screen.getByTestId("side-state")).toHaveValue("draft");
    }
  });

  it("a hidden Mission shows nothing and switches its live view and agent scan off", () => {
    render(body("info", false));
    expect(asked.live.at(-1)).toBe(false);
    expect(asked.agents.at(-1)).toBeNull();
    expect(screen.getByTestId("task-detail-mission")).toHaveClass("hidden");
    expect(screen.getByTestId("side-state")).toHaveAttribute("data-visible", "false");
  });
});

// @covers FR-01.38
describe("the Info choice when the phone layout ends", () => {
  it("moves to Mission without saving it", () => {
    const hook = renderHook(({ phone }) => useTaskDetailTabs(phone, "t"), { initialProps: { phone: true } });
    act(() => hook.result.current.selectPhoneTab("info"));
    hook.rerender({ phone: false });
    expect(hook.result.current.missionTab).toBe("mission");
    expect(JSON.parse(localStorage.getItem("webui:task-detail-mission-tab") ?? '"files"')).toBe("files");
    hook.rerender({ phone: true });
    expect(hook.result.current.infoOpen).toBe(false);
  });

  it("a hidden Mission tab falls back without overwriting the saved choice", () => {
    const hook = renderHook(() => useTaskDetailTabs(false, "t"));
    act(() => hook.result.current.setMissionTab("mission"));
    act(() => hook.result.current.fallBackToFiles());
    expect(hook.result.current.missionTab).toBe("files");
    expect(JSON.parse(localStorage.getItem("webui:task-detail-mission-tab")!)).toBe("mission");
  });
});

function Opener() {
  const host = useEditorHost()!;
  return (
    <>
      <button type="button" onClick={() => host.open("p", "notes.md")}>edit</button>
      <span data-testid="tick">{host.savedTick}</span>
    </>
  );
}

// @covers FR-01.38
describe("EditorHost", () => {
  it("keeps the editor and its text when the viewer that opened it goes away", async () => {
    const page = (viewer: boolean, scope = "a") => (
      <EditorHost scope={scope}>{viewer ? <Opener /> : <span>other layout</span>}</EditorHost>
    );
    const view = render(page(true));
    fireEvent.click(screen.getByText("edit"));
    const area = await screen.findByLabelText("notes.md");
    fireEvent.change(area, { target: { value: "unsaved" } });
    view.rerender(page(false));
    expect(screen.getByLabelText("notes.md")).toHaveValue("unsaved");
    view.rerender(page(true));
    fireEvent.click(screen.getByText("save"));
    expect(screen.getByTestId("tick")).toHaveTextContent("1");
    fireEvent.click(screen.getByText("close"));
    expect(screen.queryByTestId("editor-stub")).toBeNull();
    fireEvent.click(screen.getByText("edit"));
    view.rerender(page(true, "b"));
    expect(screen.queryByTestId("editor-stub")).toBeNull();
  });
});
