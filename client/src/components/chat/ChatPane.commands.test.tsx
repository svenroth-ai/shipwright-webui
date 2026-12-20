/*
 * ChatPane with commands (FR-01.86, unit 3b: AC-1, AC-6, AC-7, AC-8).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatClientFrame, ChatCommand, ChatMeta, ChatServerFrame } from "../../types/chatWire";
import fixture from "./__fixtures__/chat-frames.json";
import { applyFrames, INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta: ChatMeta = { taskId: "t1", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0 };
const cmd = (name: string, kind: ChatCommand["kind"]): ChatCommand => ({ name, description: "", argumentHint: "", kind });
const sent: ChatClientFrame[] = [];
const setSock = (over: Partial<ChatState>, extra: Partial<ChatSocket> = {}) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { sent.push(f); return true; }, retry: vi.fn(), state: { ...INITIAL_CHAT_STATE, ready: true, meta, ...over }, ...extra };
};
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
const input = () => screen.getByTestId("chat-input") as HTMLTextAreaElement;

beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

describe("the pane hands the commands of the state to the field", () => {
  // @covers FR-01.86
  it("a slash opens the list from the commands of the state, before any message was sent (a second task of the folder)", () => {
    setSock({ commands: [cmd("compact", "builtin"), cmd("my-skill", "skill")], items: [] });
    render(<ChatPane {...props} />);
    fireEvent.change(input(), { target: { value: "/" } });
    expect(screen.getAllByTestId("chat-command")).toHaveLength(2);
  });

  // @covers FR-01.86
  it("without commands in the state a slash opens nothing", () => {
    setSock({ commands: [] });
    render(<ChatPane {...props} />);
    fireEvent.change(input(), { target: { value: "/" } });
    expect(screen.queryByTestId("chat-commands")).toBeNull();
  });
});

describe("the clear refusal (AC-6)", () => {
  // @covers FR-01.86
  it("keeps the text in the field and explains in words that a new task is the way to start over", () => {
    setSock({});
    const { rerender } = render(<ChatPane {...props} />);
    fireEvent.change(input(), { target: { value: "/clear" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = (sent[0] as { clientId: string }).clientId;
    expect(sent[0]).toMatchObject({ type: "send", text: "/clear" });
    setSock({ lastError: { code: "session_clear_refused", message: "x", nonce: 1, clientId } });
    rerender(<ChatPane {...props} />);
    expect(input().value).toBe("/clear");
    const problem = screen.getByTestId("chat-problem");
    expect(problem).toHaveTextContent(/detach this task from its history/);
    expect(problem).toHaveTextContent(/start a new task/);
  });
});

describe("compact (AC-7)", () => {
  // @covers FR-01.86
  it("shows one quiet line and no bubble with the summary, from the frames the server recorded for a real /compact turn", () => {
    const state = applyFrames(INITIAL_CHAT_STATE, fixture.frames as unknown as ChatServerFrame[]); // the recorded run ends with /compact
    expect(state.items.at(-1)).toMatchObject({ kind: "notice", text: "Conversation compacted" });
    setSock({ items: state.items });
    render(<ChatPane {...props} />);
    expect(screen.getAllByText("Conversation compacted")).toHaveLength(1);
    expect(screen.queryByText(/SUMMARY-OF-THE-CONVERSATION|session is being continued/)).toBeNull();
    const users = screen.getAllByTestId("chat-user");
    expect(users.at(-1)).toHaveTextContent("/compact");
  });
});
