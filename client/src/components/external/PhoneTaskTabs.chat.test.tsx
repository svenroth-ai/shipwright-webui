/*
 * PhoneTaskTabs: the Terminal tab is labelled "Chat" when the task is shown as a chat (FR-01.86, AC-1).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../../hooks/useMissionContext", () => ({ useMissionContext: () => ({ data: undefined }) }));
vi.mock("./TerminalExpandButton", () => ({ TerminalExpandButton: () => null }));

import { TaskViewContext } from "../../contexts/TaskViewContext";
import { PhoneTaskTabs } from "./PhoneTaskTabs";

const ui = (view: "chat" | "terminal") => (
  <TaskViewContext.Provider value={{ view, settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace: () => undefined, requestReload: () => undefined }}>
    <PhoneTaskTabs taskId="t1" value="terminal" onChange={() => undefined} onHidden={() => undefined} />
  </TaskViewContext.Provider>
);

describe("PhoneTaskTabs label", () => {
  // @covers FR-01.86
  it("says Chat in chat mode and Terminal otherwise, with the same test id", () => {
    const { unmount } = render(ui("chat"));
    expect(screen.getByTestId("pane-tab-terminal")).toHaveTextContent("Chat");
    unmount();
    render(ui("terminal"));
    expect(screen.getByTestId("pane-tab-terminal")).toHaveTextContent("Terminal");
  });
});
