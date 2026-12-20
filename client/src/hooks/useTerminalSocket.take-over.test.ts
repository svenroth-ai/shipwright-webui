/*
 * useTerminalSocket.take-over.test.ts — the `writer-demoted` envelope and the
 * `take-writer` outbound message (FR-01.28).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useTerminalSocket } from "./useTerminalSocket";

class FakeWebSocket {
  static OPEN = 1 as const;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  private listeners: Record<string, Array<(e: unknown) => void>> = {};
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.fire("open", {});
    });
  }
  addEventListener(t: string, cb: (e: unknown) => void) {
    (this.listeners[t] ??= []).push(cb);
  }
  removeEventListener() {}
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
  message(o: unknown) {
    this.fire("message", { data: JSON.stringify(o) });
  }
  private fire(t: string, e: unknown) {
    for (const cb of this.listeners[t] ?? []) cb(e);
  }
}

describe("useTerminalSocket — role changes by take over", () => {
  let real: typeof WebSocket;
  beforeEach(() => {
    real = globalThis.WebSocket;
    Object.defineProperty(globalThis, "WebSocket", { configurable: true, writable: true, value: FakeWebSocket });
    Object.defineProperty(window, "location", { writable: true, value: new URL("http://localhost/x") });
    FakeWebSocket.instances = [];
  });
  afterEach(() => {
    Object.defineProperty(globalThis, "WebSocket", { configurable: true, writable: true, value: real });
  });

  async function connect(role: "writer" | "reader") {
    const hook = renderHook(() => useTerminalSocket({ taskId: "t1" }));
    await act(async () => {});
    const ws = FakeWebSocket.instances[0]!;
    await act(async () => {
      ws.message({ type: "ready", role, shellKind: "bash", cwd: "/x" });
    });
    return { ...hook, ws };
  }

  // @covers FR-01.28
  it("AC-3: writer-demoted turns a writer into a reader without reconnecting", async () => {
    const { result, ws } = await connect("writer");
    expect(result.current.role).toBe("writer");
    await act(async () => {
      ws.message({ type: "writer-demoted" });
    });
    expect(result.current.role).toBe("reader");
    expect(result.current.ready).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  // @covers FR-01.28
  it("demotions counts only writer-demoted, not ready or writer-promoted", async () => {
    const { result, ws } = await connect("writer");
    await act(async () => {
      ws.message({ type: "writer-promoted" });
      ws.message({ type: "ready", role: "reader", shellKind: "bash", cwd: "/x" });
    });
    expect(result.current.demotions).toBe(0);
    await act(async () => {
      ws.message({ type: "writer-demoted" });
    });
    expect(result.current.demotions).toBe(1);
  });

  // @covers FR-01.28
  it("AC-2: writer-promoted turns a reader into a writer, and a later demotion turns it back", async () => {
    const { result, ws } = await connect("reader");
    await act(async () => {
      ws.message({ type: "writer-promoted" });
    });
    expect(result.current.role).toBe("writer");
    await act(async () => {
      ws.message({ type: "writer-demoted" });
    });
    expect(result.current.role).toBe("reader");
  });

  // @covers FR-01.28
  it("send() carries the take-writer envelope as plain JSON", async () => {
    const { result, ws } = await connect("reader");
    await act(async () => {
      result.current.send({ type: "take-writer" });
    });
    expect(ws.sent).toEqual([JSON.stringify({ type: "take-writer" })]);
  });
});
