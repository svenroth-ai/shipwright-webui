/* The chat frame of a 2.0 change takes the Mission feed's place with the task view on chat, or after "Open as chat". */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useSettings } from "../../hooks/useSettings";
import type { ExternalTask } from "../../lib/externalApi";
import { SwChatPlace } from "./TaskCenterPane";

vi.mock("../../hooks/useSettings", () => ({ useSettings: vi.fn() }));
vi.mock("../chat/ChatPane", () => ({ ChatPane: () => <div data-testid="chat-pane" /> }));

const task = { taskId: "sw:p:one", state: "idle" } as ExternalTask;
const show = (taskView: string | undefined, data: unknown = { taskView }) => {
  vi.mocked(useSettings).mockReturnValue({ data: data ?? undefined } as never);
  return render(<SwChatPlace task={task} shown fallback={<p>feed</p>} />);
};

describe("where the chat frame of a 2.0 change sits", () => {
  it("leaves the feed in place with the terminal setting", () => {
    show("terminal");
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-chat-place")).not.toBeInTheDocument();
  });

  it("replaces the feed with the chat setting", async () => {
    show("chat");
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByText("feed")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
  });

  it.each(["terminal", undefined])("says where the change is talked to and offers it (setting %s)", (taskView) => { // @covers FR-01.86
    show(taskView);
    expect(screen.getByText("This change is talked to in the chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open as chat" })).toBeInTheDocument();
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).not.toBeInTheDocument();
  });

  it("opens the chat of this change on the button, and offers it again on the next visit", async () => { // @covers FR-01.86
    const first = show("terminal");
    fireEvent.click(screen.getByRole("button", { name: "Open as chat" }));
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByText("feed")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
    first.unmount();
    show("terminal");
    expect(screen.getByRole("button", { name: "Open as chat" })).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).not.toBeInTheDocument();
  });

  it("offers nothing while the settings are not read", () => {
    show(undefined, null);
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
  });
});
