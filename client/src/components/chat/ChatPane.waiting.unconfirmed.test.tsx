/*
 * The waiting send beside an unconfirmed or refused message (FR-01.86, amendments C-1 to C-4).
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { sock, meta, state, setSock, up, down, view, rerenderPane, input, type, press, sends, note, user, resetPane } from "./chatPaneWaiting.harness";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

beforeEach(resetPane);
afterEach(() => vi.useRealTimers());

describe("Send beside an unconfirmed or refused message (S, C-1 to C-4)", () => {
  /** A send that went out and lost its acknowledgement with the connection. */
  function lost() {
    up();
    view();
    type("hello");
    press();
    down();
    rerenderPane();
  }
  /** A ready page with a send in flight; answers its id. */
  function inFlight(): string {
    up();
    view();
    type("hello");
    press();
    return sends()[0]!.clientId!;
  }
  const refusal = (clientId: string, nonce = 1) => ({ lastError: { code: "session_ended" as const, message: "x", nonce, clientId } });
  const problem = () => screen.queryByTestId("chat-problem");

  // @covers FR-01.86
  it("does not send beside an unconfirmed message while Claude may still be receiving it", () => {
    lost();
    type("hello again");
    press();
    expect(note()).toBeNull();
    expect(problem()).toHaveTextContent("connection was lost");
    expect(screen.getByTestId("chat-disconnected")).not.toHaveTextContent("A message you send now");
    up([], meta("running"));
    rerenderPane();
    expect(sends()).toHaveLength(1);
    expect(input().value).toBe("hello again");
  });

  // @covers FR-01.86
  it("does not send again a lost message that turns out to have arrived", () => {
    lost();
    const id = sends()[0]!.clientId!;
    press();
    expect(note()).toBeNull();
    up([user(id)]);
    rerenderPane();
    expect(sends()).toHaveLength(1);
    expect(input().value).toBe("");
    expect(problem()).toBeNull();
  });

  // @covers FR-01.86
  it("sends an unchanged unconfirmed message with its old id only when the user presses again", () => {
    lost();
    press();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
    press();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.clientId).toBe(sends()[0]!.clientId);
  });

  // @covers FR-01.86
  it("a write the socket refuses on a ready page waits and goes out once with that id", () => {
    up();
    view();
    type("hello");
    const tried: string[] = [];
    sock.current.send = (f) => { tried.push((f as { clientId: string }).clientId); return false; };
    press();
    expect(note()).not.toBeNull();
    expect(problem()).toBeNull();
    down();
    rerenderPane();
    up();
    rerenderPane();
    rerenderPane();
    expect(sends()).toEqual([{ type: "send", text: "hello", clientId: tried[0] }]);
  });

  // @covers FR-01.86
  it("a refusal because the chat ended re-arms the same message once, never twice", () => {
    const id = inFlight();
    up([], meta("ended", { endedReason: "stopped" }), refusal(id));
    rerenderPane();
    expect(note()).not.toBeNull();
    expect(problem()).toBeNull();
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.clientId).toBe(id);
    up([], meta("ended", { endedReason: "stopped" }), refusal(id, 2));
    rerenderPane();
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(input().value).toBe("hello");
  });

  // @covers FR-01.86
  it("a re-armed send whose text was edited goes out under a new id", () => {
    const id = inFlight();
    up([], meta("ended", { endedReason: "stopped" }), refusal(id));
    rerenderPane();
    type("hello, edited");
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.text).toBe("hello, edited");
    expect(sends()[1]!.clientId).not.toBe(id);
  });

  // @covers FR-01.86
  it("a re-armed send that gained a picture goes out under a new id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ path: "/p/pasted-1.png", kind: "image/png" }), { status: 200 })));
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    const id = inFlight();
    up([], meta("ended", { endedReason: "stopped" }), refusal(id));
    rerenderPane();
    await act(async () => {
      fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    });
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]).toMatchObject({ text: "hello", images: ["/p/pasted-1.png"] });
    expect(sends()[1]!.clientId).not.toBe(id);
    vi.unstubAllGlobals();
  });

  // @covers FR-01.86
  it("a refusal that arrives a render after the ended status still goes out once on the next socket", () => {
    const items: ChatItem[] = [];
    const ended = meta("ended", { endedReason: "stopped" });
    const id = inFlight();
    up(items, ended);
    rerenderPane();
    up(items, ended, refusal(id));
    rerenderPane();
    expect(note()).not.toBeNull();
    setSock({ connection: "disconnected", state: state(items, ended, { ready: false }) });
    rerenderPane();
    up(items);
    rerenderPane();
    rerenderPane();
    expect(sends()).toHaveLength(2);
    expect(sends()[1]!.clientId).toBe(id);
  });

  // @covers FR-01.86
  it("a refusal re-arms when the socket is already gone", () => {
    const id = inFlight();
    setSock({ connection: "disconnected", state: state([], meta(), { ready: false, ...refusal(id) }) });
    rerenderPane();
    expect(note()).not.toBeNull();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(2);
  });

  // @covers FR-01.86
  it("shows the refusal and arms nothing while the socket stays open", () => {
    const id = inFlight();
    up([], meta("ended", { endedReason: "process_ended" }), refusal(id));
    rerenderPane();
    expect(note()).toBeNull();
    expect(problem()).toBeInTheDocument();
    expect(input().value).toBe("hello");
    expect(sends()).toHaveLength(1);
  });

  // @covers FR-01.86
  it("says to send again when the ten seconds end while the page is connected", () => {
    vi.useFakeTimers();
    up([], meta("ended", { endedReason: "stopped" }));
    view();
    type("hello");
    press();
    act(() => { vi.advanceTimersByTime(10_001); });
    expect(note()).toBeNull();
    expect(problem()).toHaveTextContent("Not sent. Send it again.");
    expect(input().value).toBe("hello");
  });
});
