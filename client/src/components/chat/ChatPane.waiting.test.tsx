/*
 * A send pressed while the chat is not ready for sending waits and goes out once (FR-01.86, amendments S-a to S-h).
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatClientFrame, ChatItem, ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"] = "idle", over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const state = (items: ChatItem[] = [], m: ChatMeta = meta(), over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: m, items, ...over });
const sent: ChatClientFrame[] = [];
let accepts = true;
const setSock = (s: Partial<ChatSocket> & { state: ChatState }) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { if (!accepts) return false; sent.push(f); return true; }, retry: vi.fn(), ...s };
};
const up = (items: ChatItem[] = [], m: ChatMeta = meta(), over: Partial<ChatState> = {}) => setSock({ state: state(items, m, over) });
const down = () => setSock({ connection: "disconnected", state: state([], meta(), { ready: false }) });
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
let rerenderPane: (p?: Partial<typeof props>) => void;
const view = (strict = false) => {
  const el = (p: Partial<typeof props> = {}) => (strict ? <StrictMode><ChatPane {...props} {...p} /></StrictMode> : <ChatPane {...props} {...p} />);
  const r = render(el());
  rerenderPane = (p) => r.rerender(el(p));
  return r;
};
const input = () => screen.getByTestId("chat-input") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
const press = () => fireEvent.click(screen.getByTestId("chat-send"));
const sends = () => sent.filter((f): f is Extract<ChatClientFrame, { type: "send" }> => f.type === "send");
const note = () => screen.queryByTestId("chat-waiting");
const user = (clientId: string, text = "hello"): ChatItem => ({ kind: "user", id: "u1", text, ts: 0, clientId });

/** A page that is reconnecting, with a message typed and Send pressed. */
function armed(text = "hello", strict = false) {
  down();
  view(strict);
  type(text);
  press();
}

beforeEach(() => { sent.length = 0; accepts = true; });
afterEach(() => vi.useRealTimers());

describe("Send while the chat is not ready (S)", () => {
  // @covers FR-01.86
  it("keeps the text editable, says so, and sends it once when the chat is ready", () => {
    armed();
    expect(sends()).toEqual([]);
    expect(note()).toHaveTextContent("Sends as soon as the chat is connected.");
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    type("hello, changed");
    up();
    rerenderPane();
    rerenderPane();
    expect(sends()).toEqual([{ type: "send", text: "hello, changed", clientId: expect.stringMatching(/^c-/) }]);
    expect(note()).toBeNull();
  });

  // @covers FR-01.86
  it("Enter arms it too, and no snapshot yet counts as not ready", () => {
    setSock({ state: state([], meta(), { ready: false }) });
    view();
    type("hi");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(sends()).toEqual([]);
    expect(note()).not.toBeNull();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
  });

  // @covers FR-01.86
  it("waits in the window between the end of a stopped chat and the closing socket", () => {
    up([], meta("ended", { endedReason: "stopped" }));
    view();
    type("again");
    press();
    expect(sends()).toEqual([]);
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
  });

  // @covers FR-01.86
  it("sends at once when the Claude process ended but the socket stays open", () => {
    up([], meta("ended", { endedReason: "process_ended" }));
    view();
    type("again");
    press();
    expect(sends()).toHaveLength(1);
    expect(note()).toBeNull();
  });

  // @covers FR-01.86
  it("sends nothing and clears the field when the new snapshot already has the message", () => {
    up([], meta("ended", { endedReason: "stopped" }));
    view();
    type("hello");
    press();
    down();
    rerenderPane();
    // the reserved id is read from a first write that the socket refuses
    up();
    const tried: string[] = [];
    sock.current.send = (f) => { tried.push((f as { clientId: string }).clientId); return false; };
    rerenderPane();
    expect(tried).toHaveLength(1);
    up([user(tried[0]!)]);
    rerenderPane();
    expect(sends()).toEqual([]);
    expect(input().value).toBe("");
    expect(note()).toBeNull();
  });

  // @covers FR-01.86
  it("stays armed when the socket refuses the write and sends on the next chance", () => {
    armed();
    accepts = false;
    up();
    rerenderPane();
    expect(note()).not.toBeNull();
    accepts = true;
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
  });

  // @covers FR-01.86
  it("does not send beside an unconfirmed message while Claude may still be receiving it", () => {
    up();
    view();
    type("hello");
    press();
    down();
    rerenderPane(); // the send is now unconfirmed
    type("hello again");
    press();
    up([], meta("running"));
    rerenderPane();
    expect(sends()).toHaveLength(1);
    expect(note()).toBeNull();
    expect(input().value).toBe("hello again");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("connection was lost");
  });

  // @covers FR-01.86
  it("does not send again a lost message that turns out to have arrived", () => {
    up();
    view();
    type("hello");
    press();
    const id = sends()[0]!.clientId!;
    down();
    rerenderPane();
    press();
    up([user(id)]);
    rerenderPane();
    expect(sends()).toHaveLength(1);
    expect(input().value).toBe("");
    expect(note()).toBeNull();
  });

  // @covers FR-01.86
  it("sends an unchanged unconfirmed message with its old id once the chat rests", () => {
    up();
    view();
    type("hello");
    press();
    down();
    rerenderPane();
    press();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.clientId).toBe(sends()[0]!.clientId);
  });

  // @covers FR-01.86
  it("a refusal because the chat ended re-arms the same message once, never twice", () => {
    up();
    view();
    type("hello");
    press();
    const id = sends()[0]!.clientId!;
    const refused = (nonce: number) => up([], meta(), { lastError: { code: "session_ended", message: "x", nonce, clientId: id } });
    setSock({ connection: "disconnected", state: state([], meta(), { ready: false, lastError: { code: "session_ended", message: "x", nonce: 1, clientId: id } }) });
    rerenderPane();
    expect(note()).not.toBeNull();
    expect(screen.queryByTestId("chat-problem")).toBeNull();
    refused(1);
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.clientId).toBe(id);
    refused(2);
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(input().value).toBe("hello");
    expect(screen.getByTestId("chat-problem")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("gives up after ten seconds, keeps the text and says nothing was sent", () => {
    vi.useFakeTimers();
    armed();
    act(() => { vi.advanceTimersByTime(10_001); });
    expect(note()).toBeNull();
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("Not sent. The chat is not connected.");
    expect(input().value).toBe("hello");
    up();
    rerenderPane();
    expect(sends()).toEqual([]);
  });

  // @covers FR-01.86
  it("does not send when the chat is ready only after the deadline and the timer slept (hidden tab)", () => {
    armed();
    const late = Date.now() + 20_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(late);
    up();
    rerenderPane();
    clock.mockRestore();
    expect(sends()).toEqual([]);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("Not sent");
  });

  // @covers FR-01.86
  it("is dropped by Cancel, by another task, by a closed task and by an emptied field", () => {
    armed();
    screen.getByTestId("chat-waiting-cancel").click();
    up();
    rerenderPane();
    expect(sends()).toEqual([]);

    down();
    rerenderPane();
    press();
    up();
    rerenderPane({ taskId: "t2" });
    expect(sends()).toEqual([]);

    down();
    rerenderPane({ taskId: "t2" });
    press();
    rerenderPane({ taskId: "t2", taskState: "done" });
    up();
    rerenderPane({ taskId: "t2", taskState: "done" });
    expect(sends()).toEqual([]);

    down();
    rerenderPane();
    press();
    type("");
    up();
    rerenderPane();
    expect(sends()).toEqual([]);
    expect(note()).toBeNull();
  });

  // @covers FR-01.86
  it("sends once under StrictMode", () => {
    armed("hello", true);
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
  });

  // @covers FR-01.86
  it("sends nothing after the pane is gone", () => {
    vi.useFakeTimers();
    down();
    const r = view();
    type("hello");
    press();
    r.unmount();
    up();
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(sends()).toEqual([]);
  });
});
