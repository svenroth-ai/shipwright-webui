/* The empty chat of a saved 2.0 draft does not offer to write a message: only its Launch begins it. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const draft = vi.hoisted(() => ({ is: true }));
vi.mock("../../hooks/useSwDraft", () => ({ useIsSwDraft: () => draft.is }));
vi.mock("./ViewerToggle", () => ({ ViewerToggle: () => null }));
vi.mock("./FocusModeToggle", () => ({ FocusModeToggle: () => null }));
vi.mock("../terminal/EmbeddedTerminal", () => ({ EmbeddedTerminal: () => null }));
vi.mock("./TerminalNotices", () => ({ useTerminalNotices: () => ({ notices: null, onGitignoreSuggestion: vi.fn(), onPasteImageError: vi.fn() }) }));
vi.mock("../chat/ChatPane", () => ({ ChatPane: (p: { emptyHint?: string }) => <p data-testid="hint">{p.emptyHint}</p> }));

import { TaskViewContext } from "../../contexts/TaskViewContext";
import type { ExternalTask } from "../../lib/externalApi";
import { START_WAITING_HINT } from "../../lib/taskViewMode";
import { ChatSlotProvider } from "./chatSlot";
import { TaskCenterPane } from "./TaskCenterPane";

const TASK = { taskId: "t1", state: "draft", actionId: "new-iterate" } as unknown as ExternalTask;
const page = () => (
  <ChatSlotProvider scope="t1">
    <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, showWorkspace: vi.fn(), requestReload: vi.fn() }}>
      <TaskCenterPane task={TASK} phone={false} active terminalRef={null} onReadyChange={() => undefined} fileLinks={undefined as never} />
    </TaskViewContext.Provider>
  </ChatSlotProvider>
);

describe("the empty chat of a never-started task", () => {
  // @covers FR-01.01
  it("says Launch for a 2.0 draft and keeps the 1.0 sentence otherwise", async () => {
    draft.is = true;
    const view = render(page());
    expect((await screen.findByTestId("hint")).textContent).toBe("Launch this draft first.");
    view.unmount();
    draft.is = false;
    render(page());
    expect((await screen.findByTestId("hint")).textContent).toBe(START_WAITING_HINT);
  });
});
