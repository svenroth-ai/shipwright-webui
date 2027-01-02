/* The chat pane of a 2.0 change: no prompt as the operator's bubble, Send not blocked, the model chosen as in any chat, no choice of mode. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { meta, resetPane, sends, sent, sock, up } from "./chatPaneWaiting.harness";
import { ChatPane } from "./ChatPane";
import { SwMessagesContext, SwStopContext, SwWaitingContext } from "./swChat";
import type React from "react";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

const older = vi.hoisted(() => ({ pages: [] as unknown[][] }));
vi.mock("./useOlderPages", () => ({ useOlderPages: () => ({ pages: older.pages, status: "idle", before: null, load: () => undefined, beforeCommit: { current: null } }) }));

beforeEach(resetPane);
afterEach(() => { older.pages = []; });
afterEach(() => vi.useRealTimers());

// The frame around the live chat (SwChatPane) reads nothing here: the pane under it is what is tested.
vi.mock("./SwChatPane", () => ({ SwChatPane: ({ live }: { live: (work: null) => React.ReactNode }) => (
  <SwStopContext.Provider value={stopStep.value}>
    <SwMessagesContext.Provider value={[{ number: 1, messageId: "a", text: "from turn output" }]}>
      <SwWaitingContext.Provider value={waiting}>{live(null)}</SwWaitingContext.Provider>
    </SwMessagesContext.Provider>
  </SwStopContext.Provider>
) }));
const waiting = vi.hoisted(() => ({ list: undefined as { messageId: string; text?: string }[] | undefined, at: undefined as number | undefined }));
const stopStep = vi.hoisted(() => ({ value: undefined as "now" | undefined }));
afterEach(() => { waiting.list = undefined; stopStep.value = undefined; });

const pane = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ChatPane taskId="sw:p:one" taskState="idle" active onUnsupported={() => undefined} />
  </QueryClientProvider>,
);

describe("the chat pane of a 2.0 change", () => {
  it("shows the operator's messages and the waiting text, and no prompt", () => {
    up([
      { kind: "user", id: "h-1", text: "Any prompt of the loop", ts: 1 },
      { kind: "user", id: "sw-message-b", text: "still waiting", ts: 2, queued: true },
    ]);
    pane();
    expect(screen.queryByText("Any prompt of the loop")).not.toBeInTheDocument();
    expect(screen.getByText("from turn output")).toBeInTheDocument();
    expect(screen.getByTestId("chat-queued")).toHaveTextContent("Waiting for the next step");
  });

  it("shows what the core lists as waiting after a restart of the server", () => {
    waiting.list = [{ messageId: "z", text: "kept by the core" }];
    up([]);
    pane();
    expect(screen.getByText("kept by the core")).toBeInTheDocument();
    expect(screen.getByTestId("chat-queued")).toHaveTextContent("Waiting for the next step");
  });

  it("sends at once, with the model menu of every chat and the mode fixed", () => {
    up([], meta("idle", { model: "claude-opus-4-1" }));
    pane();
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "go" } });
    expect(screen.getByTestId("chat-send")).toBeEnabled();
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sends()).toMatchObject([{ text: "go" }]);
    expect(screen.getByTestId("chat-chip-model")).toBeEnabled();
    expect(screen.getByTestId("chat-chip-model")).toHaveTextContent("Opus 4.1");
    expect(screen.getByTestId("chat-chip-mode-fixed")).toHaveTextContent("Unattended step");
    expect(screen.queryByTestId("chat-chip-mode")).not.toBeInTheDocument();
  });

  // @covers FR-01.86
  it("stops the running step from the composer where the frame says it can", () => {
    stopStep.value = "now";
    up([], meta("running"));
    pane();
    expect(screen.getByTestId("chat-stop")).toHaveAttribute("aria-label", "Stop this step now");
    fireEvent.click(screen.getByTestId("chat-stop"));
    expect(sent).toContainEqual({ type: "stop" });
  });

  // An earlier step named a session: no process of it holds the model, so "Default" stays selectable too.
  it.each([["Sonnet", "sonnet"], ["Default", null]])("sends set_model for %s between two steps", (label, value) => {
    up([], meta("idle", { model: "claude-opus-4-1", sessionId: "s" }));
    pane();
    fireEvent.keyDown(screen.getByTestId("chat-chip-model"), { key: "Enter" });
    const item = screen.getAllByTestId("chat-menu-model-item").find((i) => i.textContent?.startsWith(label))!;
    expect(item).not.toHaveAttribute("data-disabled");
    fireEvent.click(item);
    expect(sent).toContainEqual({ type: "set_model", model: value });
  });

  it("renders past an older page that held only a prompt of the loop", () => {
    older.pages = [[{ kind: "user", id: "h-0", text: "Only a prompt", ts: 1 }]];
    up([{ kind: "assistant_text", id: "r", text: "Still here", done: true }]);
    pane();
    expect(screen.getByText("Still here")).toBeInTheDocument();
    expect(screen.queryByText("Only a prompt")).not.toBeInTheDocument();
  });
});
