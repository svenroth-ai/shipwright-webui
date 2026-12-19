/*
 * useChatSocket.test — connect, snapshot, reconnect, refusals, double mount (FR-01.86: AC-9, E-2, E-3, E-5, E-22).
 */
import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { advance, FakeWebSocket, flush, installFakeWebSocket } from "../../test/fakeTerminalSocket";
import type { ChatMeta, ChatServerFrame } from "../../types/chatWire";
import { useChatSocket } from "./useChatSocket";

const meta: ChatMeta = { taskId: "t1", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0 };
const snapshot = (seq = 0): ChatServerFrame => ({ type: "snapshot", seq, meta, items: [] });
const deliver = async (ws: FakeWebSocket, f: ChatServerFrame) => {
  await act(async () => { ws.__message(JSON.stringify(f)); });
  await advance(120);
};
// The fake opens itself on a microtask even after close(); a real socket does not. So "live" = never closed by the hook.
const closedBy = new Set<FakeWebSocket>();
const live = () => FakeWebSocket.instances.filter((w) => !closedBy.has(w));

let restore: () => void;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  restore = installFakeWebSocket();
  closedBy.clear();
  const realClose = FakeWebSocket.prototype.close;
  vi.spyOn(FakeWebSocket.prototype, "close").mockImplementation(function (this: FakeWebSocket, code?: number) { closedBy.add(this); realClose.call(this, code); });
  fetchMock = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => restore());

describe("useChatSocket", () => {
  // @covers FR-01.86
  it("opens /api/chat/<id>/ws and is ready only after the snapshot", async () => {
    const { result } = renderHook(() => useChatSocket("t1"));
    await flush();
    expect(FakeWebSocket.last.url).toBe("ws://localhost/api/chat/t1/ws");
    expect(result.current.connection).toBe("open");
    expect(result.current.state.ready).toBe(false);
    await deliver(FakeWebSocket.last, snapshot());
    expect(result.current.state.ready).toBe(true);
  });

  // @covers FR-01.86
  it("reconnects after every close, never stops, and is not ready again until the new snapshot (E-2, E-5)", async () => {
    const { result } = renderHook(() => useChatSocket("t1"));
    await flush();
    await deliver(FakeWebSocket.last, snapshot(40));
    for (let round = 0; round < 3; round++) {
      const count = FakeWebSocket.instances.length;
      await act(async () => { FakeWebSocket.last.__close(); });
      expect(result.current.connection).toBe("disconnected");
      await advance(400);
      await flush();
      expect(FakeWebSocket.instances.length).toBe(count + 1); // the dying entry closes it again: the schedule goes on
      expect(result.current.state.ready).toBe(false);
    }
    await deliver(FakeWebSocket.last, snapshot(0));
    expect(result.current.state.ready).toBe(true);
    expect(result.current.state.seq).toBe(0);
  });

  // @covers FR-01.86
  it("a known refusal after a failed connect stops the schedule and shows its text; Try again connects once more (E-3)", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "folder_not_trusted" }), { status: 403 }));
    FakeWebSocket.nextMode = "fail";
    const { result } = renderHook(() => useChatSocket("t1"));
    await flush();
    await flush();
    expect(result.current.connection).toBe("refused");
    expect(result.current.refusal?.code).toBe("folder_not_trusted");
    const count = FakeWebSocket.instances.length;
    await advance(60_000);
    expect(FakeWebSocket.instances.length).toBe(count);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/chat/t1/ws");
    FakeWebSocket.nextMode = "open";
    await act(async () => { result.current.retry(); });
    await flush();
    expect(FakeWebSocket.instances.length).toBe(count + 1);
    expect(result.current.connection).toBe("open");
  });

  // @covers FR-01.86
  it("window focus re-arms a refused chat", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "chat_disabled" }), { status: 403 }));
    FakeWebSocket.nextMode = "fail";
    const { result } = renderHook(() => useChatSocket("t1"));
    await flush();
    await flush();
    expect(result.current.connection).toBe("refused");
    FakeWebSocket.nextMode = "open";
    const count = FakeWebSocket.instances.length;
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await flush();
    expect(FakeWebSocket.instances.length).toBeGreaterThan(count);
  });

  // @covers FR-01.86
  it("any other answer is transient: the backoff carries on", async () => {
    fetchMock.mockResolvedValue(new Response("oops", { status: 500 }));
    FakeWebSocket.nextMode = "fail";
    renderHook(() => useChatSocket("t1"));
    await flush();
    await flush();
    const count = FakeWebSocket.instances.length;
    await advance(300);
    await flush();
    expect(FakeWebSocket.instances.length).toBeGreaterThan(count);
  });

  // @covers FR-01.86
  it("send is false while closed and true on an open socket", async () => {
    const { result } = renderHook(() => useChatSocket("t1"));
    expect(result.current.send({ type: "stop" })).toBe(false); // still connecting
    await flush();
    expect(result.current.send({ type: "stop" })).toBe(true);
    expect(FakeWebSocket.last.sent).toContain(JSON.stringify({ type: "stop" }));
    await act(async () => { FakeWebSocket.last.__close(); });
    expect(result.current.send({ type: "stop" })).toBe(false);
  });

  // @covers FR-01.86
  it("a double mount leaves exactly one live socket, and unmounting leaves none and no retry (E-22)", async () => {
    const { unmount } = renderHook(() => useChatSocket("t1"), { wrapper: StrictMode });
    await flush();
    expect(live()).toHaveLength(1);
    unmount();
    expect(live()).toHaveLength(0);
    const count = FakeWebSocket.instances.length;
    await advance(10_000);
    expect(FakeWebSocket.instances.length).toBe(count);
  });

  // @covers FR-01.86
  it("a frame batch keeps order: item frames after the snapshot are applied together", async () => {
    const { result } = renderHook(() => useChatSocket("t1"));
    await flush();
    const ws = FakeWebSocket.last;
    await act(async () => {
      ws.__message(JSON.stringify(snapshot()));
      ws.__message(JSON.stringify({ type: "item_added", seq: 1, item: { kind: "user", id: "u1", text: "hi", ts: 0 } }));
      ws.__message(JSON.stringify({ type: "item_added", seq: 2, item: { kind: "user", id: "u2", text: "ho", ts: 0 } }));
    });
    await advance(120);
    expect(result.current.state.items.map((i) => i.id)).toEqual(["u1", "u2"]);
  });
});
