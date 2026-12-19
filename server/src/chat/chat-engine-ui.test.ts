/*
 * chat-engine-ui.test.ts — the engine changes the chat screen needs (FR-01.86,
 * AC-13, E-1, E-6, E-7): stored start values, one status on a resume, a bounded
 * kill retry, the setting re-read before the spawn, ping / pong.
 */
import { describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { parseClientFrame } from "./chat-frame-parse.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
function setup() {
  const h = harness();
  const mgr = new ChatManager(h.deps);
  const frames: ChatServerFrame[] = [];
  const detach = mgr.attach("t1", (f) => frames.push(f));
  return { h, mgr, frames, detach };
}

describe("mode and model before a process exists (AC-13, E-6)", () => {
  it("are stored, announced as a status frame and used by the start", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    expect(await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" })).toBeNull();
    expect(await sendAs(mgr, "t1", { type: "set_model", model: "opus" })).toBeNull();
    const last = frames.filter((f) => f.type === "status").at(-1);
    expect(last).toMatchObject({ meta: { mode: "plan", model: "opus" } });
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const argv = h.calls[0]?.argv ?? [];
    expect(argv[argv.indexOf("--permission-mode") + 1]).toBe("plan");
    expect(argv[argv.indexOf("--model") + 1]).toBe("opus");
  });

  it("an unknown mode or model is still refused before a process exists", async () => { // @covers FR-01.86
    const { mgr } = setup();
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "bypassPermissions" }))?.code).toBe("invalid_mode");
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "bad model!" }))?.code).toBe("invalid_model");
  });

  it("while the status is starting both are refused with turn_running", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const sending = sendAs(mgr, "t1", { type: "send", text: "hi" });
    await tick();
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" }))?.code).toBe("turn_running");
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "opus" }))?.code).toBe("turn_running");
    release();
    await sending;
  });
});

describe("a resumed start", () => {
  it("reports one status change (starting), not idle followed by starting (AC-13)", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "one" });
    h.children[0]?.line(initLine());
    h.children[0]?.line(resultLine());
    await tick();
    h.children[0]?.emitExit(0);
    await tick();
    expect(mgr.sessionOf("t1")?.isEnded).toBe(true);
    h.state.sessionMtime = h.state.clock - 120_000; // the JSONL is old enough not to look live elsewhere
    const before = frames.length;
    await sendAs(mgr, "t1", { type: "send", text: "two" });
    const statuses = frames.slice(before).filter((f) => f.type === "status").map((f) => (f as { meta: { status: string } }).meta.status);
    expect(statuses.slice(0, 2)).not.toEqual(["idle", "starting"]);
    expect(statuses[0]).toBe("starting");
  });
});

describe("the setting is read once more directly before the spawn (AC-13)", () => {
  it("a chat switched off while the checks awaited spawns nothing", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const sending = sendAs(mgr, "t1", { type: "send", text: "hi" });
    await tick();
    h.state.taskView = "terminal";
    release();
    expect((await sending)?.code).toBe("chat_disabled");
    expect(h.children).toHaveLength(0);
  });
});

describe("a child that survives a kill (AC-13, E-7)", () => {
  it("is killed again while a client stays attached, once per sweep, at most three times, then a notice", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    const child = h.children[0]!;
    let kills = 0;
    child.kill = () => { kills++; return true; }; // never exits
    child.line(initLine());
    await tick();
    mgr.endTask("t1", "task_closed");
    expect(kills).toBe(1);
    mgr.sweepIdle();
    expect(kills).toBe(2);
    mgr.sweepIdle();
    expect(kills).toBe(3);
    mgr.sweepIdle();
    mgr.sweepIdle();
    expect(kills).toBe(3);
    expect(frames.filter((f) => f.type === "item_added" && f.item.kind === "notice" && f.item.text.includes("did not stop"))).toHaveLength(1);
  });

  it("no entry is killed twice in one sweep", async () => { // @covers FR-01.86
    const { h, mgr, detach } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    const child = h.children[0]!;
    let kills = 0;
    child.kill = () => { kills++; return true; };
    child.line(initLine());
    await tick();
    mgr.endTask("t1", "idle_timeout");
    detach();
    h.state.clock += 120_000;
    const before = kills;
    mgr.sweepIdle();
    expect(kills - before).toBe(1);
  });
});

describe("ping and pong (E-1)", () => {
  it("a ping frame parses and never reaches the session", async () => { // @covers FR-01.86
    expect(parseClientFrame('{"type":"ping"}')).toEqual({ type: "ping" });
    const { mgr } = setup();
    expect(await sendAs(mgr, "t1", { type: "ping" })).toBeNull();
    expect(mgr.isLive("t1")).toBe(false);
  });
});
