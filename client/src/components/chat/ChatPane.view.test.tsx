/*
 * ChatPane and a task whose view was switched (FR-01.86 unit 4: R-1, R-8): a stale tab refreshes the task on
 * task_view_terminal and on an end with view_switched; the "session may be live elsewhere" refusal says that the
 * terminal session just ended when the task was just switched from the terminal.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"], over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const state = (m: ChatMeta, over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: m, items: [], ...over });
const setSock = (s: Partial<ChatSocket> & { state: ChatState }) => { sock.current = { connection: "open", refusal: null, send: () => true, retry: vi.fn(), ...s }; };
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };

beforeEach(() => vi.clearAllMocks());

describe("a switched view reaches a stale tab", () => {
  // @covers FR-01.86
  it("the refusal task_view_terminal at connect refreshes the task", () => {
    const onTaskViewStale = vi.fn();
    setSock({ state: state(meta("idle")), connection: "refused", refusal: { code: "task_view_terminal", text: "x", final: true } });
    render(<ChatPane {...props} onTaskViewStale={onTaskViewStale} />);
    expect(onTaskViewStale).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("an error frame task_view_terminal refreshes the task", () => {
    const onTaskViewStale = vi.fn();
    setSock({ state: state(meta("idle"), { lastError: { code: "task_view_terminal", message: "m", nonce: 1 } }) });
    render(<ChatPane {...props} onTaskViewStale={onTaskViewStale} />);
    expect(onTaskViewStale).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a chat that ended with view_switched refreshes the task", () => {
    const onTaskViewStale = vi.fn();
    setSock({ state: state(meta("ended", { endedReason: "view_switched" })) });
    render(<ChatPane {...props} onTaskViewStale={onTaskViewStale} />);
    expect(onTaskViewStale).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("an ordinary end does not", () => {
    const onTaskViewStale = vi.fn();
    setSock({ state: state(meta("ended", { endedReason: "stopped" })) });
    render(<ChatPane {...props} onTaskViewStale={onTaskViewStale} />);
    expect(onTaskViewStale).not.toHaveBeenCalled();
  });
});

describe("the refusal after a terminal session just ended (R-1)", () => {
  const refused = { state: state(meta("idle"), { lastError: { code: "session_maybe_live_elsewhere", message: "m", nonce: 1 } }) };

  // @covers FR-01.86
  it("says the terminal session just ended and the chat can continue in a few seconds", () => {
    setSock(refused);
    render(<ChatPane {...props} afterTerminal />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent(/terminal session of this task just ended/i);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent(/few seconds/i);
  });

  // @covers FR-01.86
  it("keeps the ordinary text otherwise", () => {
    setSock(refused);
    render(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent(/another terminal/i);
  });
});
