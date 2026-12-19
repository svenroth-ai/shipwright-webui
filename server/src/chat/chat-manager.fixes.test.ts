/*
 * chat-manager.fixes.test.ts — start versus end, detach identity, a spawn that
 * fails late, and memory hygiene (FR-01.86, AC-2, AC-6, E-6, E-7, E-12).
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
function setup() {
  const h = harness();
  return { h, mgr: new ChatManager(h.deps) };
}

describe("a start that is cancelled while it awaits (E-12)", () => {
  it("ending the task while discovery is pending spawns no child and frees the task", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const sending = sendAs(mgr, "t1", { type: "send", text: "hi" });
    await tick();
    expect(mgr.isLive("t1")).toBe(true);
    mgr.endTask("t1", "task_closed");
    expect(mgr.isLive("t1")).toBe(true); // the start is still registered until it has settled
    release();
    expect((await sending)?.code).toBe("start_cancelled");
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
    expect(mgr.sessionOf("t1")).toBeUndefined();
  });

  it("a task that turned done during the start is refused right before the spawn", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (h.deps as { findSession: unknown }).findSession = async () => { await gate; return null; };
    const sending = sendAs(mgr, "t1", { type: "send", text: "hi" });
    await tick();
    h.tasks.set("t1", { ...h.tasks.get("t1")!, state: "done" });
    release();
    expect((await sending)?.code).toBe("task_done");
    expect(h.children).toHaveLength(0);
  });
});

describe("detach identity (AC-6)", () => {
  it("an old socket detaching after a replacement chat started leaves the replacement registered and live", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const detachOld = mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "one" });
    mgr.endTask("t1", "task_closed"); // old entry is ended and discarded once its child exits
    expect(h.children[0]?.killed).toBe(true);
    const detachNew = mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "two" });
    expect(h.children).toHaveLength(2);
    detachOld();
    expect(mgr.isLive("t1")).toBe(true);
    expect(mgr.sessionOf("t1")).toBeDefined();
    detachNew();
  });
});

describe("a failure after the child exists (E-6)", () => {
  it("a launch mark that fails is a warning and the chat goes on", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    (h.deps as { markLaunched: unknown }).markLaunched = async () => { throw new Error("disk full"); };
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => frames.push(f));
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.children[0]?.killed).toBe(false);
    const notices = mgr.sessionOf("t1")!.snapshot();
    expect(JSON.stringify(notices)).toContain("could not be marked as launched");
    h.children[0]?.line(initLine());
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).toBe("running");
  });

  it("any other failure kills the child and ends the session with a typed reason", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const session = () => mgr.sessionOf("t1")!;
    mgr.attach("t1", () => undefined);
    // revive() runs after the spawn; make the unverified-CLI notice path throw through the notice call
    h.state.cli = { ok: true, file: "claude", prefix: [], version: { raw: "9.9.9", parsed: [9, 9, 9], ok: false, reason: "x" } as never };
    const orig = session().addNotice.bind(session());
    let first = true;
    session().addNotice = (...a: Parameters<typeof orig>) => { if (first) { first = false; throw new Error("boom"); } return orig(...a); };
    const refusal = await sendAs(mgr, "t1", { type: "send", text: "hi" });
    session().addNotice = orig;
    expect(refusal?.code).toBe("spawn_failed");
    expect(h.children).toHaveLength(1);
    expect(h.children[0]?.killed).toBe(true);
    expect(session().meta().status).toBe("ended");
    expect(mgr.isLive("t1")).toBe(false);
  });
});

describe("a spawn that fails after the call (AC-10)", () => {
  it("an error event without an exit releases the task and ends the session", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(mgr.isLive("t1")).toBe(true);
    h.children[0]?.emit("error", new Error("spawn ENOENT"));
    expect(mgr.isLive("t1")).toBe(false);
    expect(mgr.sessionOf("t1")!.meta().status).toBe("ended");
  });
});

describe("memory hygiene (E-13)", () => {
  it("a never-started entry nobody listens to is dropped on detach and on refusal", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const detach = mgr.attach("t1", () => undefined);
    detach();
    expect(mgr.sessionOf("t1")).toBeUndefined();
    h.state.trusted = false;
    const att = mgr.attach("nope", () => undefined);
    expect((await mgr.handle("nope", { type: "send", text: "x" }, att.session))?.code).toBe("task_not_found");
    att();
    expect(mgr.sessionOf("nope")).toBeUndefined();
  });

  it("an own-exit record older than the busy window is pruned by the next one", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    h.children[0]?.emitExit(0);
    h.state.clock += 60_000;
    h.state.sessionMtime = h.state.clock - 40_000;
    expect(await sendAs(mgr, "t1", { type: "send", text: "y" })).toBeNull(); // old file, no record needed
    expect(h.children).toHaveLength(2);
    h.children[1]?.line(resultLine());
  });
});

describe("stop with nothing to stop (AC-7)", () => {
  it("writes no interrupt when no turn runs and nothing is pending", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]?.line(initLine());
    h.children[0]?.line(resultLine());
    await tick();
    const before = h.children[0]!.sent.length;
    expect(await sendAs(mgr, "t1", { type: "stop" })).toBeNull();
    expect(h.children[0]!.sent).toHaveLength(before);
  });
});

describe("mode and model are validated first (AC-7, E-4)", () => {
  it("bypassPermissions with no process answers invalid_mode and nothing is written", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "bypassPermissions" }))?.code).toBe("invalid_mode");
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "nope" }))?.code).toBe("invalid_mode");
    expect((await sendAs(mgr, "t1", { type: "set_model", model: "bad model!" }))?.code).toBe("invalid_model");
    expect(h.children).toHaveLength(0);
  });

  it("bypassPermissions during a running turn answers invalid_mode, and a valid mode then says turn_running", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]?.line(initLine());
    await tick();
    const sent = h.children[0]!.sent.length;
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "bypassPermissions" }))?.code).toBe("invalid_mode");
    const turn = await sendAs(mgr, "t1", { type: "set_model", model: "haiku" });
    expect(turn?.code).toBe("turn_running");
    expect(turn?.message).toContain("model");
    expect(h.children[0]!.sent).toHaveLength(sent);
  });
});

describe("a socket never stays on a dropped session (E-12)", () => {
  for (const reason of ["task_closed", "stopped"] as const) {
    it(`after ${reason} the bound socket is closed, a frame from it is refused and starts nothing, a reconnect works`, async () => { // @covers FR-01.86
      const { h, mgr } = setup();
      let closed = 0;
      const frames: ChatServerFrame[] = [];
      const old = mgr.attach("t1", (f) => frames.push(f), () => { closed += 1; });
      await mgr.handle("t1", { type: "send", text: "one" }, old.session);
      expect(h.children).toHaveLength(1);
      mgr.endTask("t1", reason);
      expect(closed).toBe(1);
      expect(frames.some((f) => f.type === "status" && (f as { meta: { status: string } }).meta.status === "ended")).toBe(true);
      expect((await mgr.handle("t1", { type: "send", text: "two" }, old.session))?.code).toBe("session_ended");
      expect(h.children).toHaveLength(1);
      old();
      expect(mgr.isLive("t1")).toBe(false);
      const fresh = mgr.attach("t1", () => undefined, () => undefined);
      expect(await mgr.handle("t1", { type: "send", text: "three" }, fresh.session)).toBeNull();
      expect(h.children).toHaveLength(2);
    });
  }

  it("a frame from a socket whose entry was dropped creates no entry", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const old = mgr.attach("t1", () => undefined, () => undefined);
    old(); // never started, no listener: dropped
    expect(mgr.sessionOf("t1")).toBeUndefined();
    expect((await mgr.handle("t1", { type: "send", text: "x" }, old.session))?.code).toBe("session_ended");
    expect(mgr.sessionOf("t1")).toBeUndefined();
    expect(h.children).toHaveLength(0);
  });
});

describe("start cancellation and typed failures", () => {
  it("a cancelled start answers start_cancelled, and the next start is not cancelled", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = h.deps.findSession;
    (h.deps as { findSession: unknown }).findSession = async (u: string) => { await gate; return real(u); };
    const sending = sendAs(mgr, "t1", { type: "send", text: "hi" });
    await tick();
    mgr.endTask("t1", "closed");
    release();
    expect((await sending)?.code).toBe("start_cancelled");
    expect(await sendAs(mgr, "t1", { type: "send", text: "again" })).toBeNull();
    expect(h.children).toHaveLength(1);
  });

  it("a failure while preparing the launch (pastes folder, argv) is spawn_failed, not invalid_frame", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    (h.deps as { pastesDir: unknown }).pastesDir = () => { throw new Error("EACCES: no folder"); };
    const r = await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(r?.code).toBe("spawn_failed");
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
  });

  it("a title with a newline is flattened by the chat argv, never an error", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.tasks.set("t1", { ...h.tasks.get("t1")!, title: "line one\nline two" });
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.calls[0]!.argv[h.calls[0]!.argv.indexOf("--name") + 1]).toBe("line one line two");
  });
});

describe("an attached image must sit in the pastes folder (E-20, DO-NOT #10)", () => {
  const send = (mgr: ChatManager, image: string) => sendAs(mgr, "t1", { type: "send", text: "look", images: [image] } as never);

  it("a sibling folder that differs only by prefix is refused, the real folder is accepted", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const dir = path.join(h.cwd, "pastes-root");
    const evil = `${dir}-evil`;
    mkdirSync(dir, { recursive: true });
    mkdirSync(evil, { recursive: true });
    writeFileSync(path.join(dir, "ok.png"), "x");
    writeFileSync(path.join(evil, "no.png"), "x");
    (h.deps as { pastesDir: unknown }).pastesDir = () => ({ dir, central: false });
    expect((await send(mgr, path.join(evil, "no.png")))?.code).toBe("image_not_allowed");
    expect((await send(mgr, path.join(dir, "..", "pastes-root-evil", "no.png")))?.code).toBe("image_not_allowed");
    expect((await send(mgr, path.join(dir, "missing.png")))?.code).toBe("image_not_allowed");
    expect(await send(mgr, path.join(dir, "ok.png"))).toBeNull();
  });

  it("an image under a linked pastes folder is accepted by its real path and its link path", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const real = path.join(h.cwd, "real-pastes");
    const link = path.join(h.cwd, "link-pastes");
    mkdirSync(real, { recursive: true });
    writeFileSync(path.join(real, "a.png"), "x");
    try {
      symlinkSync(real, link, "junction");
    } catch {
      return; // no link support on this machine: the realpath rule is the same code path as above
    }
    (h.deps as { pastesDir: unknown }).pastesDir = () => ({ dir: link, central: true });
    expect(await send(mgr, path.join(link, "a.png"))).toBeNull();
    expect(await send(mgr, path.join(real, "a.png"))).toBeNull();
  });
});
