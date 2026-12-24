/*
 * How long a step selection lives and what it changes around it: it ends with the conversation on screen, the
 * panels it opens keep the user's own choice, and "bring into view" acts once (FR-01.86).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { ChatSlotProvider, useChatSlotPlace } from "../external/chatSlot";
import { useFocusMode } from "../external/focus-mode-context";
import { MissionInfoSidebar } from "../external/mission/MissionInfoSidebar";
import { StepSelectionProvider, useStepPanel, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { TaskDetailThreePane } from "../external/TaskDetailThreePane";
import { ChatActivity } from "./ChatActivity";
import { ChatFeed } from "./ChatFeed";
import type { ImagePreviews } from "./chatImages";
import { FeedDetachContext } from "./ChatStep";
import type { ToolItem } from "./stepKind";

vi.mock("../external/FolderTree", () => ({ FolderTree: () => null }));
vi.mock("../external/SmartViewer", () => ({ SmartViewer: () => <div data-testid="sv-stub" /> }));

const task = { taskId: "t1", projectId: "p1", cwd: "C:/dev/app", state: "active" } as unknown as ExternalTask;
const tool = (id: string): ToolItem => ({ kind: "tool", id, name: "Bash", input: { command: "npm test" }, status: "done", result: "green" });
const items = [tool("s1"), tool("s2")];

let store!: StepStore;
function Probe() {
  store = useStepStore();
  return null;
}
const client = new QueryClient();
const page = (ui: ReactNode) => (
  <QueryClientProvider client={client}>
    <ChatSlotProvider scope="t1">
      <StepSelectionProvider scope="t1"><Probe />{ui}</StepSelectionProvider>
    </ChatSlotProvider>
  </QueryClientProvider>
);
const previews = {} as ImagePreviews; // these items hold no image
const feed = <ChatFeed items={items} previews={previews} running={false} ready active onAnswer={() => undefined} onPlan={() => undefined} />;
const tick = () => act(async () => { await Promise.resolve(); });
const select = (id: string, reveal = false) => act(() => store.select(id, reveal));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

describe("a selection and the conversation on screen", () => {
  const sidebar = <MissionInfoSidebar task={task} compact={false} embed={{ segment: "viewer", onSegmentChange: () => undefined, open: true }} />;
  const viewerBox = () => screen.getByTestId("sv-stub").parentElement!;

  // @covers FR-01.86
  it("ends when the conversation is taken off the page, and the normal viewer shows again", async () => {
    const view = render(page(<>{feed}{sidebar}</>));
    await select("s1");
    expect(screen.getByTestId("chat-step-host")).toContainElement(screen.getByTestId("chat-step-detail"));
    expect(viewerBox()).toHaveClass("hidden");
    view.rerender(page(sidebar));
    await tick();
    expect(store.get().selected).toBeNull();
    expect(screen.queryByTestId("chat-step-host")).toBeNull();
    expect(viewerBox()).not.toHaveClass("hidden");
  });

  // @covers FR-01.86
  it("survives the unmount and remount StrictMode makes of a mounting conversation", async () => {
    const strict = (ui: ReactNode) => <StrictMode>{page(ui)}</StrictMode>;
    const view = render(strict(null));
    await select("s1");
    view.rerender(strict(feed));
    await tick();
    expect(store.get().selected).toBe("s1");
  });
});

describe("a panel opened for a step keeps the user's own choice", () => {
  const KEY = "shipwright:mission-sidebar";
  function MissionPlace({ children }: { children: ReactNode }) {
    const ref = useChatSlotPlace("mission", true);
    return <><div ref={ref} />{children}</>;
  }

  // @covers FR-01.86
  it("in the Mission tab nothing is stored, also when the tab goes away while the step is shown", async () => {
    const stored = JSON.stringify({ width: 400, collapsed: true, segment: "info" });
    localStorage.setItem(KEY, stored);
    const tab = <MissionPlace><MissionInfoSidebar task={task} compact={false} /></MissionPlace>;
    const view = render(page(tab));
    expect(screen.getByTestId("mission-side-expand")).toBeInTheDocument();
    await select("s1");
    expect(screen.getByTestId("chat-step-host")).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe(stored);
    view.rerender(page(null));
    expect(localStorage.getItem(KEY)).toBe(stored);
    act(() => store.clear());
    view.rerender(page(tab));
    expect(screen.getByTestId("mission-side-expand")).toBeInTheDocument();
  });

  function Right({ step }: { step: boolean }) {
    const { sidebar } = useFocusMode();
    return <><button type="button" data-testid="toggle" onClick={sidebar.toggle}>toggle</button>{step && <Host />}</>;
  }
  function Host() {
    useStepPanel("home", true);
    return null;
  }
  const shell = (step: boolean) => <TaskDetailThreePane containerWidth={1400} left={<div />} center={<div />} right={<Right step={step} />} />;
  const collapsed = () => screen.getByTestId("pane-right").getAttribute("data-collapsed");
  const RIGHT = "webui.taskDetail.rightCollapsed";

  // @covers FR-01.86
  it("in the Files and Chat tab the closed card is drawn open, not stored open, and closes again without the step", async () => {
    localStorage.setItem(RIGHT, "true");
    const view = render(page(shell(true)));
    expect(collapsed()).toBe("true");
    await select("s1");
    expect(collapsed()).toBeNull();
    expect(localStorage.getItem(RIGHT)).toBe("true");
    view.rerender(page(shell(false)));
    expect(collapsed()).toBe("true");
    expect(localStorage.getItem(RIGHT)).toBe("true");
  });

  // @covers FR-01.86
  it("the card's own toggle closes a card drawn open and ends the selection", async () => {
    localStorage.setItem(RIGHT, "true");
    render(page(shell(true)));
    await select("s1");
    fireEvent.click(screen.getByTestId("toggle"));
    expect(store.get().selected).toBeNull();
    expect(collapsed()).toBe("true");
    expect(localStorage.getItem(RIGHT)).toBe("true");
  });
});

describe("a file tab used while a step is shown", () => {
  type Seg = "info" | "files" | "viewer";
  const opened = { target: { path: "a.ts", outside: false }, nonce: 1 };
  function Embedded() {
    const [seg, setSegment] = useState<Seg>("viewer");
    return (
      <>
        <button type="button" data-testid="to-info" onClick={() => setSegment("info")}>info</button>
        <span data-testid="seg">{seg}</span>
        <MissionInfoSidebar task={task} compact={false} request={opened} embed={{ segment: seg, onSegmentChange: (s) => setSegment(s as Seg), open: true }} />
      </>
    );
  }
  const start = async () => {
    render(page(<>{feed}<Embedded /></>));
    fireEvent.click(screen.getByTestId("to-info"));
    expect(screen.getByTestId("seg")).toHaveTextContent("info");
    await select("s1");
    expect(screen.getByTestId("chat-step-host")).toBeInTheDocument();
  };

  // @covers FR-01.86
  it("clicking the tab ends the selection and shows the file, not the stored Info", async () => {
    await start();
    fireEvent.click(screen.getByTestId("viewer-tab-a.ts"));
    expect(store.get().selected).toBeNull();
    expect(screen.getByTestId("seg")).toHaveTextContent("viewer");
    expect(screen.getByTestId("sv-stub").parentElement).not.toHaveClass("hidden");
  });

  // @covers FR-01.86
  it("closing the tab ends the selection and stays on the Viewer", async () => {
    await start();
    fireEvent.click(screen.getByTestId("viewer-tab-close-a.ts"));
    expect(store.get().selected).toBeNull();
    expect(screen.getByTestId("seg")).toHaveTextContent("viewer");
  });
});

describe("bring into view acts once", () => {
  function Beside({ available }: { available: boolean }) {
    const panel = useStepPanel("home", available);
    return panel.shown ? <div ref={panel.hostRef} /> : null;
  }
  const spies = () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    return { scroll, detach: vi.fn() };
  };
  const ui = (detach: () => void, available: boolean) =>
    page(<FeedDetachContext.Provider value={detach}><ChatActivity items={items} live={false} /><Beside available={available} /></FeedDetachContext.Provider>);

  // @covers FR-01.86
  it("a plain selection after one from the strip neither scrolls nor stops the feed following", async () => {
    const { scroll, detach } = spies();
    render(ui(detach, false));
    await select("s1", true);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(detach).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByTestId("chat-step")[1]!.querySelector(".chat-step-btn")!);
    expect(store.get().selected).toBe("s2");
    await select("s1");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(detach).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("is not replayed when the room beside the chat changes", async () => {
    const { scroll, detach } = spies();
    const view = render(ui(detach, true));
    await select("s1", true);
    expect(scroll).not.toHaveBeenCalled(); // shown in the panel: the conversation stays where it is
    view.rerender(ui(detach, false));
    view.rerender(ui(detach, true));
    expect(scroll).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
  });
});
