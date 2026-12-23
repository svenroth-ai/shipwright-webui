/*
 * A send pressed while the chat is not ready for sending waits and goes out once (FR-01.86, amendments S-a to S-h).
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sock, meta, state, sent, setSock, up, down, view, rerenderPane, input, type, press, sends, note, user, armed, resetPane } from "./chatPaneWaiting.harness";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

beforeEach(resetPane);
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
    sock.accepts = false;
    up();
    rerenderPane();
    expect(note()).not.toBeNull();
    sock.accepts = true;
    down();
    rerenderPane();
    up();
    rerenderPane();
    expect(sends()).toHaveLength(1);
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
