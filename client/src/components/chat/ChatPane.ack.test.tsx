/*
 * ChatPane: the exact send acknowledgement (R-5) and the chat Markdown context (R-1) (FR-01.86, AC-5, E-4, AC-4).
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatClientFrame, ChatItem, ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"] = "idle"): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0 });
const state = (items: ChatItem[] = [], over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: meta(), items, ...over });
const sent: ChatClientFrame[] = [];
const setSock = (s: { state: ChatState; connection?: ChatSocket["connection"] }) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { sent.push(f); return true; }, retry: vi.fn(), ...s };
};
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
const view = () => render(<ChatPane {...props} />);
const user = (id: string, text: string, clientId?: string): ChatItem => ({ kind: "user", id, text, ts: 0, ...(clientId ? { clientId } : {}) });
const lastClientId = (): string => (sent.at(-1) as { clientId: string }).clientId;
const typeAndSend = (text: string) => {
  fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
  fireEvent.click(screen.getByTestId("chat-send"));
};

beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

describe("a send is acknowledged by its own id (R-5)", () => {
  // @covers FR-01.86
  it("another socket sending the same text does not acknowledge this send (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([user("u9", "hello", "another-socket")]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // still waiting for ITS item
    setSock({ state: state([user("u9", "hello", "another-socket"), user("u10", "hello", lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("text typed after Send survives the acknowledgement (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello and then" } });
    setSock({ state: state([user("u1", "hello", lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe(" and then");
  });

  // @covers FR-01.86
  it("an image-only message is acknowledged by its id too (R-5)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ path: "/p/pasted-1.png", kind: "image/png" }), { status: 200 })));
    setSock({ state: state() });
    const { rerender } = view();
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByTestId("chat-send")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent.at(-1)).toMatchObject({ type: "send", text: "", images: ["/p/pasted-1.png"] });
    setSock({ state: state([{ ...user("u1", "", lastClientId()), images: ["pasted-1.png"] } as ChatItem]) });
    rerender(<ChatPane {...props} />);
    expect(screen.queryAllByTestId("chat-thumb-remove")).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});

describe("everything Claude writes is under the chat Markdown context (R-1)", () => {
  // @covers FR-01.86
  it("a plan with a remote image and a fenced code block shows a link, no <img>, and a copy button", () => {
    const plan = ["Plan", "", "![shot](https://example.com/p.png)", "", "```ts", "const a = 1;", "```"].join("\n");
    setSock({ state: state([{ kind: "plan", id: "req:9", plan, input: {}, state: "pending" }]) });
    view();
    const card = screen.getByTestId("chat-plan-card");
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector("a[href='https://example.com/p.png']")).not.toBeNull();
    expect(within(card).getByTestId("chat-code-copy")).toBeInTheDocument();
  });
});

describe("a send whose acknowledgement was lost (C-1)", () => {
  // @covers FR-01.86
  it("send, close, then a snapshot carrying the client id: the draft is consumed and the warning is gone", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const id = lastClientId();
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("connection was lost");
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    setSock({ state: state([user("u1", "hello", id)]) }); // the server delivered it after all; this is the new socket's snapshot
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByTestId("chat-problem")).toBeNull();
  });

  // @covers FR-01.86
  it("an unrelated error frame (a card action) leaves the send pending", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([], { lastError: { code: "unknown_item", message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    setSock({ state: state([], { lastError: { code: "invalid_frame", message: "x", nonce: 2 } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // still in flight
    setSock({ state: state([user("u1", "hello", lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("an error frame with the send's own id keeps the draft and shows the warning", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([], { lastError: { code: "folder_not_trusted", message: "x", nonce: 1, clientId: lastClientId() } }) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("does not trust this folder");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });
});

describe("the first connect is not a lost connection (C-4)", () => {
  // @covers FR-01.86
  it("while first connecting the pane says Connecting, not Connection lost", () => {
    setSock({ connection: "connecting", state: INITIAL_CHAT_STATE });
    view();
    expect(screen.getByTestId("chat-connecting")).toHaveTextContent("Connecting");
    expect(screen.queryByTestId("chat-disconnected")).toBeNull();
  });

  // @covers FR-01.86
  it("a connection that existed and was lost says Connection lost", () => {
    setSock({ state: state() });
    const { rerender } = view();
    expect(screen.queryByTestId("chat-connecting")).toBeNull();
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-disconnected")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-connecting")).toBeNull();
  });
});
