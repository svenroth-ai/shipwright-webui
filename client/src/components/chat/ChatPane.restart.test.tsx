/*
 * "The server was restarted" is true only once a server answers again (FR-01.86): the shutting-down server announces
 * itself while it still runs, and the page then shows "Connection lost" alone.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"], over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const state = (m: ChatMeta, ready = true): ChatState => ({ ...INITIAL_CHAT_STATE, ready, meta: m, items: [] });
const setSock = (s: ChatState, connection: ChatSocket["connection"] = "open") => { sock.current = { connection, refusal: null, send: () => true, retry: vi.fn(), state: s }; };
const pane = () => <ChatPane taskId="t1" taskState="active" active onUnsupported={() => undefined} />;

describe("a server that shuts down", () => {
  it("shows no restart notice until a server answers again", () => { // @covers FR-01.86
    setSock(state(meta("idle")));
    const view = render(pane());
    setSock(state(meta("ended", { endedReason: "server_shutdown" })));
    view.rerender(pane());
    expect(screen.queryByTestId("chat-ended")).toBeNull();
    setSock(state(meta("ended", { endedReason: "server_shutdown" })), "closed" as ChatSocket["connection"]);
    view.rerender(pane());
    expect(screen.getByTestId("chat-disconnected")).toBeTruthy();
    expect(screen.queryByTestId("chat-ended")).toBeNull();
    setSock(state(meta("idle")));
    view.rerender(pane());
    expect(screen.getByTestId("chat-ended").textContent).toContain("The server was restarted.");
  });
});
