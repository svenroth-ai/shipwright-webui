/*
 * chat-ws.ping.test.ts — E-1: a ping is answered beside the frame chain, so a send that waits on a
 * slow start keeps the socket open and produces no error frame (FR-01.86).
 */
import { describe, expect, it } from "vitest";

import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";
import { chatWsEvents } from "./chat-ws.js";

const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));

describe("ping while a start is slow (E-1)", () => {
  it("answers pong at once, never closes the socket and sends no error frame", async () => { // @covers FR-01.86
    const h = harness();
    const mgr = new ChatManager(h.deps);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const sent: Record<string, unknown>[] = [];
    let closed = false;
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as Record<string, unknown>), close: () => { closed = true; } } as never;
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws);
    events.onMessage?.({ data: JSON.stringify({ type: "send", text: "hi" }) } as never, ws);
    await tick();
    for (let i = 0; i < 20; i++) events.onMessage?.({ data: JSON.stringify({ type: "ping" }) } as never, ws); // more than the in-flight cap
    await tick();
    expect(sent.filter((f) => f.type === "pong")).toHaveLength(20);
    expect(sent.some((f) => f.type === "error")).toBe(false);
    expect(closed).toBe(false);
    release();
    await tick(40);
    events.onClose?.({} as never, ws);
  });
});

describe("an error for a refused send carries its client id (C-1)", () => {
  function socket() {
    const sent: Record<string, unknown>[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as Record<string, unknown>), close: () => undefined } as never;
    return { sent, ws };
  }
  it("a refused send echoes clientId; a refused card action does not", async () => { // @covers FR-01.86
    const h = harness();
    h.state.trusted = false; // the start is refused
    const mgr = new ChatManager(h.deps);
    const { sent, ws } = socket();
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws);
    events.onMessage?.({ data: JSON.stringify({ type: "send", text: "hi", clientId: "c-abc-1" }) } as never, ws);
    events.onMessage?.({ data: JSON.stringify({ type: "plan", id: "nope", decision: "approve" }) } as never, ws);
    await tick(60);
    const errors = sent.filter((f) => f.type === "error");
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatchObject({ code: "folder_not_trusted", clientId: "c-abc-1" });
    expect(errors[1]).not.toHaveProperty("clientId");
    events.onClose?.({} as never, ws);
  });
});
