/* The chat frame of a 2.0 change takes the Mission feed's place with the task view on chat, or after "Open as chat". */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSettings } from "../../hooks/useSettings";
import type { ExternalTask } from "../../lib/externalApi";
import { fetchSwChatFrame } from "../../lib/swChatApi";
import { SwChatPlace } from "./TaskCenterPane";

vi.mock("../../hooks/useSettings", () => ({ useSettings: vi.fn() }));
vi.mock("../chat/ChatPane", () => ({ ChatPane: () => <div data-testid="chat-pane" /> }));

vi.mock("../../lib/swChatApi", async (orig) => ({ ...(await orig<typeof import("../../lib/swChatApi")>()), fetchSwChatFrame: vi.fn() }));

const LIVE = { items: [{ kind: "notice", id: "n" }], entries: [], live: true };
/** A Codex change, or one without an author session: step lines and cards, no message field. */
const NO_FIELD = { items: [{ kind: "notice", id: "n" }], entries: [] };
const frames = (frame: unknown) => vi.mocked(fetchSwChatFrame).mockResolvedValue(frame as never);
beforeEach(() => void frames(LIVE));

const task = { taskId: "sw:p:one", state: "idle" } as ExternalTask;
const show = (taskView: string | undefined, data: unknown = { taskView }) => {
  vi.mocked(useSettings).mockReturnValue({ data: data ?? undefined } as never);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SwChatPlace task={task} shown fallback={<p>feed</p>} />
    </QueryClientProvider>,
  );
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

  it.each(["terminal", undefined])("says where the change is talked to and offers it (setting %s)", async (taskView) => { // @covers FR-01.86
    show(taskView);
    expect(await screen.findByText("This change is talked to in the chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open as chat" })).toBeInTheDocument();
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).not.toBeInTheDocument();
  });

  it("opens the chat of this change on the button, and offers it again on the next visit", async () => { // @covers FR-01.86
    const first = show("terminal");
    fireEvent.click(await screen.findByRole("button", { name: "Open as chat" }));
    expect(await screen.findByTestId("chat-pane")).toBeInTheDocument();
    expect(screen.queryByText("feed")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
    first.unmount();
    show("terminal");
    expect(await screen.findByRole("button", { name: "Open as chat" })).toBeInTheDocument();
    expect(screen.queryByTestId("chat-pane")).not.toBeInTheDocument();
  });

  it.each([
    ["has no message field", NO_FIELD],
    ["is not read yet", { items: [], entries: [], pending: true }],
  ])("offers nothing where the chat %s", async (_why, frame) => { // @covers FR-01.86
    frames(frame);
    show("terminal");
    await waitFor(() => expect(fetchSwChatFrame).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
    expect(screen.queryByText("This change is talked to in the chat.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open as chat" })).not.toBeInTheDocument();
  });

  it("offers nothing while the settings are not read", () => {
    show(undefined, null);
    expect(screen.getByText("feed")).toBeInTheDocument();
    expect(screen.queryByTestId("sw-chat-offer")).not.toBeInTheDocument();
  });
});
