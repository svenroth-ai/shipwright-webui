/*
 * chat-manager.lifecycle.test.ts — the end frame, stop while starting, the
 * pastes check and the inbound queue of a socket (FR-01.86, AC-7, AC-10, E-12, E-13, E-20).
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, holdAfterFirst, sendAs } from "./chat-test-deps.js";
import { chatWsEvents, MAX_FRAMES_IN_FLIGHT } from "./chat-ws.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
function setup() {
  const h = harness();
  return { h, mgr: new ChatManager(h.deps) };
}

describe("end and stop while starting (D3c, D5)", () => {
  it("stop with a child spawned and no init yet kills it and ends the chat as stopped", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    expect(await sendAs(mgr, "t1", { type: "stop" })).toBeNull();
    expect(h.children[0]?.killed).toBe(true);
    expect(mgr.isLive("t1")).toBe(false);
  });

  it("the end frame ends a running chat as stopped and tells the bound socket to close", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let closed = 0;
    const frames: ChatServerFrame[] = [];
    const att = mgr.attach("t1", (f) => frames.push(f), () => { closed += 1; });
    await mgr.handle("t1", { type: "send", text: "hi" }, att.session);
    h.children[0]?.line(initLine());
    await tick();
    expect(await mgr.handle("t1", { type: "end" }, att.session)).toBeNull();
    expect(h.children[0]?.killed).toBe(true);
    expect(closed).toBe(1);
    expect(frames.some((f) => f.type === "status" && f.meta.endedReason === "stopped")).toBe(true);
  });

  it("the end frame while the start is still awaiting cancels it: no child", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = holdAfterFirst(gate);
    const att = mgr.attach("t1", () => undefined, () => undefined);
    const sending = mgr.handle("t1", { type: "send", text: "hi" }, att.session);
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    await mgr.handle("t1", { type: "end" }, att.session);
    release();
    expect((await sending)?.code).toBe("start_cancelled");
    expect(h.children).toHaveLength(0);
  });
});

describe("the pastes folder itself and subfolders are not images (C1)", () => {
  const send = (mgr: ChatManager, image: string) => sendAs(mgr, "t1", { type: "send", text: "look", images: [image] } as never);

  it("the folder, a subfolder and a path through a link to the folder are image_not_allowed", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const real = path.join(h.cwd, "real-pastes");
    mkdirSync(path.join(real, "sub"), { recursive: true });
    writeFileSync(path.join(real, "a.png"), "x");
    (h.deps as { pastesDir: unknown }).pastesDir = () => ({ dir: real, central: false });
    expect((await send(mgr, real))?.code).toBe("image_not_allowed");
    expect((await send(mgr, path.join(real, "sub")))?.code).toBe("image_not_allowed");
    let linked = real;
    try {
      linked = path.join(h.cwd, "link-pastes");
      symlinkSync(real, linked, "junction");
    } catch {
      linked = real; // no link support: the folder case above is the same code path
    }
    (h.deps as { pastesDir: unknown }).pastesDir = () => ({ dir: linked, central: true });
    expect((await send(mgr, linked))?.code).toBe("image_not_allowed");
    expect(await send(mgr, path.join(linked, "a.png"))).toBeNull();
  });
});

describe("the inbound queue of a socket (D7, C4)", () => {
  function fakeWs() {
    const sent: unknown[] = [];
    const closed: [number, string][] = [];
    return { sent, closed, ws: { raw: { readyState: 1, bufferedAmount: 0 }, send: (t: string) => sent.push(JSON.parse(t)), close: (c: number, r: string) => closed.push([c, r]) } };
  }
  function boot() {
    const calls: unknown[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const session = {} as never;
    const manager = {
      attachWhenReady: async () => Object.assign(() => undefined, { session }),
      handle: async (_t: string, frame: unknown) => { calls.push(frame); await gate; return null; },
    };
    const events = chatWsEvents(manager as never, "t1");
    const { ws, sent, closed } = fakeWs();
    events.onOpen?.({} as never, ws as never);
    return { events, ws, sent, closed, calls, release };
  }
  const msg = (n: number) => ({ data: JSON.stringify({ type: "send", text: `m${n}` }) }) as never;

  it("past the in-flight cap the socket gets too_many_frames and is closed, and queued frames are skipped after the close", async () => { // @covers FR-01.86
    const { events, ws, sent, closed, calls, release } = boot();
    for (let i = 0; i < MAX_FRAMES_IN_FLIGHT + 1; i++) events.onMessage?.(msg(i), ws as never);
    expect(sent.some((f) => (f as { code?: string }).code === "too_many_frames")).toBe(true);
    expect(closed[0]?.[0]).toBe(1013);
    release();
    await tick();
    expect(calls.length).toBeLessThanOrEqual(1); // only the one already running; the 15 queued behind it never act
  });

  it("a frame on a socket that has no session is refused with session_ended", async () => { // @covers FR-01.86
    const manager = { attachWhenReady: async () => ({}), handle: async () => null };
    const events = chatWsEvents(manager as never, "t1");
    const { ws, sent } = fakeWs();
    events.onOpen?.({} as never, ws as never);
    events.onMessage?.(msg(1), ws as never);
    await tick();
    expect(sent.some((f) => (f as { code?: string }).code === "session_ended")).toBe(true);
  });
});

describe("end on the socket that started the chat (chain)", () => {
  it("a send that is still starting followed by end on the same socket spawns no child", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = holdAfterFirst(gate);
    const sent: unknown[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (t: string) => sent.push(JSON.parse(t)), close: () => undefined };
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws as never);
    events.onMessage?.({ data: JSON.stringify({ type: "send", text: "hi" }) } as never, ws as never);
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    events.onMessage?.({ data: JSON.stringify({ type: "end" }) } as never, ws as never);
    await tick();
    release();
    await tick();
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
  });
});
