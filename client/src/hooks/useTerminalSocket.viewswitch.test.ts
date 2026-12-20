/*
 * useTerminalSocket and the server's `view_switched` close (FR-01.86 unit 4, item 6): the tab does NOT reconnect
 * (a reconnect would create a new shell while the stored view is the chat) and announces the switch so the task
 * is re-read; any other close still reconnects.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("after the dedicated close no revive path opens a socket (R-16c)", () => {
  // @covers FR-01.86
  it("focus, pageshow, online and visibilitychange open nothing after view_switched", async () => {
    const ws = await liveSocket();
    await act(async () => { ws.fire("close", { code: 4001, reason: "view_switched" }); });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("pageshow"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe("a close refused for a chat reason backs off instead of reconnecting at once (R-16c)", () => {
  // @covers FR-01.86
  it("announces the refusal for its task and escalates the retry delay (200 ms, then 400 ms)", async () => {
    const seen: Array<{ taskId: string; refused?: boolean }> = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ taskId: string; refused?: boolean }>).detail);
    window.addEventListener("shipwright:task-view-switched", on);
    const ws = await liveSocket();
    await act(async () => { ws.fire("close", { code: 4001, reason: "chat_view" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
    expect(FakeWebSocket.instances).toHaveLength(1); // not at once
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(FakeWebSocket.instances).toHaveLength(2);
    await act(async () => { FakeWebSocket.instances[1]!.fire("close", { code: 4001, reason: "chat_view" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(FakeWebSocket.instances).toHaveLength(2); // the second delay is longer than the first
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(FakeWebSocket.instances).toHaveLength(3);
    window.removeEventListener("shipwright:task-view-switched", on);
    expect(seen).toEqual([{ taskId: "t1", refused: true }, { taskId: "t1", refused: true }]);
  });
});

describe("the latch after view_switched is released when the task is still a terminal", () => {
  // @covers FR-01.86
  it("the still-terminal event unlatches and reconnects on the ordinary backoff; another task's event does nothing", async () => {
    const ws = await liveSocket();
    await act(async () => { ws.fire("close", { code: 4001, reason: "view_switched" }); });
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-still-terminal", { detail: { taskId: "other" } })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(FakeWebSocket.instances).toHaveLength(1);
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-still-terminal", { detail: { taskId: "t1" } })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

describe("a run of chat refusals ends when an attach reaches ready", () => {
  // @covers FR-01.86
  it("after a ready the next refusal starts at 200 ms again", async () => {
    const ws = await liveSocket(); // ready arrived on the first socket
    await act(async () => { ws.fire("close", { code: 4001, reason: "chat_view" }); }); // refusal 1 -> 200 ms
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    const second = FakeWebSocket.instances[1]!;
    await act(async () => { second.fire("close", { code: 4001, reason: "chat_view" }); }); // refusal 2 -> 400 ms
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(FakeWebSocket.instances).toHaveLength(2);
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const third = FakeWebSocket.instances[2]!;
    await act(async () => { third.fire("message", { data: JSON.stringify({ type: "ready", role: "writer", shellKind: "pwsh", cwd: "C:\\x", replayOnly: false }) }); });
    await act(async () => { third.fire("close", { code: 4001, reason: "chat_view" }); }); // back to 200 ms
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    expect(FakeWebSocket.instances).toHaveLength(4);
  });
});

describe("the listener a view_switched close installs does not outlive the pane", () => {
  // @covers FR-01.86
  it("after unmount the still-terminal event does nothing and the listener was removed", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const view = renderHook(() => useTerminalSocket({ taskId: "t1" }));
    await act(async () => {});
    const ws = FakeWebSocket.instances[0]!;
    await act(async () => { ws.fire("message", { data: JSON.stringify({ type: "ready", role: "writer", shellKind: "pwsh", cwd: "C:\\x", replayOnly: false }) }); });
    await act(async () => { ws.fire("close", { code: 4001, reason: "view_switched" }); });
    expect(add.mock.calls.filter(([t]) => t === "shipwright:task-view-still-terminal")).toHaveLength(1);
    view.unmount();
    expect(remove.mock.calls.filter(([t]) => t === "shipwright:task-view-still-terminal")).toHaveLength(1);
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-still-terminal", { detail: { taskId: "t1" } })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(FakeWebSocket.instances).toHaveLength(1);
    add.mockRestore();
    remove.mockRestore();
  });
});
