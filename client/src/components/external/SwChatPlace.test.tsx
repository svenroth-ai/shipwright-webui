/* The chat frame of a 2.0 change takes the Mission feed's place only with the task view set to chat. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useSettings } from "../../hooks/useSettings";
import type { ExternalTask } from "../../lib/externalApi";
import { SwChatPlace } from "./TaskCenterPane";

vi.mock("../../hooks/useSettings", () => ({ useSettings: vi.fn() }));
vi.mock("../chat/ChatPane", () => ({ ChatPane: () => <div data-testid="chat-pane" /> }));

const task = { taskId: "sw:p:one", state: "idle" } as ExternalTask;
const show = (taskView: string) => {
  vi.mocked(useSettings).mockReturnValue({ data: { taskView } } as never);
  render(<SwChatPlace task={task} shown fallback={<p>feed</p>} />);
};

describe("where the chat frame of a 2.0 change sits", () => {
  // @covers FR-01.86
  it("leaves the feed in place with the terminal setting", () => {
    show("terminal");
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-chat-place")).not.toBeInTheDocument();
  });

  // @covers FR-01.86
  it("replaces the feed with the chat setting", async () => {
    show("chat");
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByText("feed")).not.toBeInTheDocument();
  });
});
