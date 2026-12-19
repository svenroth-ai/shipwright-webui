/*
 * MissionTabRow names the centre pane by the task view (FR-01.86, V-1): "Files & Chat" only once the view is
 * decided as chat; the default page (terminal, or still deciding) never shows it.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../../hooks/useMissionContext", () => ({ useMissionContext: () => ({ data: undefined }) }));
vi.mock("../WatchedByControl", () => ({ WatchedByControl: () => null }));

import { TaskViewContext } from "../../../contexts/TaskViewContext";
import { MissionTabRow } from "./MissionTabRow";

const row = (view: "chat" | "terminal" | "pending") => render(
  <MemoryRouter>
    <TaskViewContext.Provider value={{ view, settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace: () => undefined, requestReload: () => undefined }}>
      <MissionTabRow value="files" onChange={() => undefined} />
    </TaskViewContext.Provider>
  </MemoryRouter>,
);

describe("the second option of the task view switch", () => {
  // @covers FR-01.86
  it("reads Files & Chat in chat view", () => {
    row("chat");
    expect(screen.getByTestId("mission-tab-files")).toHaveTextContent("Files & Chat");
    expect(screen.getByTestId("mission-tab-files").textContent).not.toContain("Terminal");
  });

  // @covers FR-01.86
  it.each(["terminal", "pending"] as const)("stays Files & Terminal in %s view", (view) => {
    row(view);
    expect(screen.getByTestId("mission-tab-files")).toHaveTextContent("Files & Terminal");
    expect(screen.getByTestId("mission-tab-files").textContent).not.toContain("Chat");
  });
});
