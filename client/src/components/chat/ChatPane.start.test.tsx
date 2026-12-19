/*
 * ChatPane additions of the task start (FR-01.86 unit 3): the empty hint (E-16) and the way out of an untrusted folder (E-21).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { INITIAL_CHAT_STATE } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const base = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
const ready = { ...INITIAL_CHAT_STATE, ready: true, meta: { taskId: "t1", status: "idle" as const, model: null, mode: null, sessionId: null, unknownLines: 0 } };

beforeEach(() => vi.clearAllMocks());

describe("ChatPane start additions", () => {
  // @covers FR-01.86
  it("an empty chat shows the given hint, and the default invitation without one", () => {
    sock.current = { connection: "open", refusal: null, send: () => true, retry: vi.fn(), state: ready };
    const { rerender } = render(<ChatPane {...base} emptyHint="Press Start to begin this task, or write a message." />);
    expect(screen.getByTestId("chat-empty")).toHaveTextContent("Press Start to begin this task, or write a message.");
    rerender(<ChatPane {...base} />);
    expect(screen.getByTestId("chat-empty")).toHaveTextContent("Ask Claude anything about this task.");
  });

  // @covers FR-01.86
  it("a refused upgrade for an untrusted folder offers Open in terminal, which shows the terminal", () => {
    sock.current = { connection: "refused", refusal: { code: "folder_not_trusted", text: "Claude does not trust this folder yet.", final: true }, send: () => true, retry: vi.fn(), state: INITIAL_CHAT_STATE };
    const open = vi.fn();
    render(<ChatPane {...base} onOpenInTerminal={open} />);
    fireEvent.click(screen.getByTestId("chat-open-terminal"));
    expect(open).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("Open in terminal is not offered for other refusals", () => {
    sock.current = { connection: "refused", refusal: { code: "cli_not_found", text: "Claude is not installed.", final: true }, send: () => true, retry: vi.fn(), state: INITIAL_CHAT_STATE };
    render(<ChatPane {...base} onOpenInTerminal={vi.fn()} />);
    expect(screen.queryByTestId("chat-open-terminal")).toBeNull();
  });
});
