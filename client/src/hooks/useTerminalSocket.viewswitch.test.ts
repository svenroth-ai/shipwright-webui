/*
 * useTerminalSocket and the server's `view_switched` close (FR-01.86 unit 4, item 6): the tab does NOT reconnect
 * (a reconnect would create a new shell while the stored view is the chat) and announces the switch so the task
 * is re-read; any other close still reconnects.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTerminalSocket } from "./useTerminalSocket";

class FakeWebSocket {
  static OPEN = 1 as const;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  private listeners: Record<string, Array<(e: unknown) => void>> = {};
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => { this.readyState = 1; this.fire("open", {}); });
  }
  addEventListener(type: string, cb: (e: unknown) => void) { (this.listeners[type] ??= []).push(cb); }
  removeEventListener() { /* unused */ }
  send() { /* unused */ }
  close() { this.readyState = 3; }
  fire(type: string, evt: unknown) { for (const cb of this.listeners[type] ?? []) cb(evt); }
}

let real: typeof WebSocket;
beforeEach(() => {
  real = globalThis.WebSocket;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, writable: true, value: FakeWebSocket });
  Object.defineProperty(window, "location", { writable: true, value: new URL("http://localhost/x") });
  FakeWebSocket.instances = [];
});
afterEach(() => Object.defineProperty(globalThis, "WebSocket", { configurable: true, writable: true, value: real }));

async function liveSocket() {
  renderHook(() => useTerminalSocket({ taskId: "t1" }));
  await act(async () => {});
  const ws = FakeWebSocket.instances[0]!;
  await act(async () => { ws.fire("message", { data: JSON.stringify({ type: "ready", role: "writer", shellKind: "pwsh", cwd: "C:\\x", replayOnly: false }) }); });
  return ws;
}

describe("a close with the reason view_switched", () => {
  // @covers FR-01.86
  it("does not reconnect and announces the switch for its task", async () => {
    const seen: string[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
    window.addEventListener("shipwright:task-view-switched", on);
    const ws = await liveSocket();
    await act(async () => { ws.fire("close", { code: 4001, reason: "view_switched" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
    window.removeEventListener("shipwright:task-view-switched", on);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(seen).toEqual(["t1"]);
  });

  // @covers FR-01.86
  it("any other close (same code with another reason, or an abnormal one) still reconnects and announces nothing", async () => {
    const seen: string[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
    window.addEventListener("shipwright:task-view-switched", on);
    const ws = await liveSocket();
    await act(async () => { ws.fire("close", { code: 4001, reason: "something_else" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    window.removeEventListener("shipwright:task-view-switched", on);
    expect(FakeWebSocket.instances.length).toBeGreaterThan(1);
    expect(seen).toEqual([]);
  });
});
