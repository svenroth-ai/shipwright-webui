/*
 * ChatPane: the refusal of a start at the chat limit shows the server's own sentence, with the count (FR-01.86, unit 4c, AC-3).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (): ChatMeta => ({ taskId: "t1", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0 });
const state = (over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: meta(), items: [], ...over });
const sent: { clientId?: string }[] = [];
const setSock = (s: { state: ChatState }) => { sock.current = { connection: "open", refusal: null, send: (f) => { sent.push(f as never); return true; }, retry: vi.fn(), ...s }; };
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };

beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

// @covers FR-01.86
describe("too_many_chats on the page", () => {
  it("shows the server's sentence with the count of working chats; without one the fixed text shows", () => {
    setSock({ state: state() });
    const { rerender } = render(<ChatPane {...props} />);
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = sent.at(-1)!.clientId;
    setSock({ state: state({ lastError: { code: "too_many_chats", message: "3 chats are working and the limit is 3. Wait for one to finish or stop one, then try again.", nonce: 1, clientId } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("3 chats are working and the limit is 3");
    setSock({ state: state({ lastError: { code: "too_many_chats", message: "", nonce: 2 } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("Too many chats are working at once");
  });
});
