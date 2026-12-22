/*
 * chat-engine-ui.test.ts — the engine changes the chat screen needs (FR-01.86,
 * AC-13, E-1, E-6, E-7): stored start values, one status on a resume, a bounded
 * kill retry, the setting re-read before the spawn, ping / pong.
 */
import { afterEach, describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { forgetModels, rememberModels } from "./chat-known-models.js";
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
  afterEach(forgetModels);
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

  it("a well-formed model the CLI did not list is refused with no process and no stored value (O-6)", async () => { // @covers FR-01.86
    const { mgr } = setup();
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "fable" }))?.code).toBe("invalid_model");
    expect(await sendAs(mgr, "t1", { type: "set_model", model: "sonnet" })).toBeNull();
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

  // @covers FR-01.86
  it.each(["fresh", "resumed"])("a %s start sends exactly ONE status frame, `starting`, between the send and the first init (AC-13)", async (kind) => {
    const { h, mgr, frames } = setup();
    if (kind === "resumed") {
      await sendAs(mgr, "t1", { type: "send", text: "one" });
      h.children[0]?.line(initLine());
      h.children[0]?.line(resultLine());
      await tick();
      h.children[0]?.emitExit(0);
      await tick();
      expect(mgr.sessionOf("t1")?.isEnded).toBe(true);
      h.state.sessionMtime = h.state.clock - 120_000;
    }
    const before = frames.length;
    await sendAs(mgr, "t1", { type: "send", text: "go" });
    const child = h.children[kind === "resumed" ? 1 : 0]!;
    const untilInit = frames.slice(before).filter((f) => f.type === "status") as { meta: { status: string } }[];
    expect(untilInit.map((f) => f.meta.status)).toEqual(["starting"]); // nothing else, nothing twice, before any init
    child.line(initLine());
    await tick();
    expect(child.sent.length).toBeGreaterThan(0);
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

describe("the kill cap holds in the shared kill path (E-7)", () => {
  // @covers FR-01.86
  it("repeated endTask calls, header stops and reaper sweeps never exceed three kills of a surviving child", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    const child = h.children[0]!;
    let kills = 0;
    child.kill = () => { kills++; return true; }; // survives every kill
    child.line(initLine());
    await tick();
    for (let i = 0; i < 6; i++) mgr.endTask("t1", "stopped"); // the header stop route, pressed again and again
    expect(kills).toBe(3);
    mgr.sweepIdle();
    mgr.sweepIdle();
    mgr.endTask("t1", "task_closed");
    mgr.endAll("server_shutdown");
    expect(kills).toBe(3);
  });
});

describe("the default model before a process exists (E-17, R-6)", () => {
  // @covers FR-01.86
  it("choosing Default clears the stored start model: the process starts without a model argument", async () => {
    const { h, mgr, frames } = setup();
    expect(await sendAs(mgr, "t1", { type: "set_model", model: "sonnet" })).toBeNull();
    expect(await sendAs(mgr, "t1", { type: "set_model", model: null })).toBeNull();
    expect(frames.filter((f) => f.type === "status").at(-1)).toMatchObject({ meta: { model: null } });
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(h.calls[0]?.argv).not.toContain("--model");
  });

  // @covers FR-01.86
  it("with a live process a reset is refused, and a null model parses while a number does not", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]?.line(initLine());
    await tick();
    expect((await sendAs(mgr, "t1", { type: "set_model", model: null }))?.code).toBe("invalid_model");
    expect(parseClientFrame('{"type":"set_model","model":null}')).toEqual({ type: "set_model", model: null });
    expect(() => parseClientFrame('{"type":"set_model","model":5}')).toThrow();
  });
});

describe("a client-made id on send (R-5)", () => {
  // @covers FR-01.86
  it("is validated: letters, digits and hyphen, 1 to 64 characters", () => {
    expect(parseClientFrame('{"type":"send","text":"a","clientId":"ab-12-CD"}')).toMatchObject({ clientId: "ab-12-CD" });
    for (const bad of ['"has space"', '"a_b"', '""', `"${"x".repeat(65)}"`, "5", "null"]) {
      expect(() => parseClientFrame(`{"type":"send","text":"a","clientId":${bad}}`), bad).toThrow();
    }
    expect(parseClientFrame('{"type":"send","text":"a"}')).toEqual({ type: "send", text: "a" });
  });

  // @covers FR-01.86
  it("is stored on the user item and echoed in the frame and the snapshot", async () => {
    const { mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "same", clientId: "id-one" });
    await sendAs(mgr, "t1", { type: "send", text: "same", clientId: "id-two" });
    const added = frames.filter((f) => f.type === "item_added" && f.item.kind === "user").map((f) => (f as { item: { clientId?: string } }).item.clientId);
    expect(added).toEqual(["id-one", "id-two"]);
    const snap = mgr.sessionOf("t1")!.snapshot() as unknown as { items: { kind: string; clientId?: string }[] };
    expect(snap.items.filter((i) => i.kind === "user").map((i) => i.clientId)).toEqual(["id-one", "id-two"]);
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
