/*
 * chat-manager.test.ts — start, attach, answer, lifecycle (FR-01.86, AC-2, AC-4,
 * AC-5, AC-6, AC-7, AC-10, E-3, E-4, E-10, E-11, E-12).
 */
import { describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));

function setup(over = {}) {
  const h = harness(over);
  const mgr = new ChatManager(h.deps);
  const frames: ChatServerFrame[] = [];
  const detach = mgr.attach("t1", (f) => frames.push(f));
  return { h, mgr, frames, detach };
}
const argvOf = (calls: { argv: string[] }[]) => calls[0]?.argv ?? [];

describe("attach alone starts nothing (AC-1, AC-6)", () => {
  it("opening a session spawns no child and hands out an empty idle snapshot", () => { // @covers FR-01.86
    const { h, frames } = setup();
    expect(h.children).toHaveLength(0);
    expect(frames[0]).toMatchObject({ type: "snapshot", items: [], meta: { status: "idle" } });
  });
});

describe("start (AC-2, E-1, E-2, E-3)", () => {
  it("a first message starts exactly one child with the fixed flags, session id, name and add-dir, and marks the task launched", async () => { // @covers FR-01.86
    const { h, mgr } = setup({ pluginDirs: ["/p/one", "/p/two"] });
    expect(await sendAs(mgr, "t1", { type: "send", text: "hello" })).toBeNull();
    expect(h.children).toHaveLength(1);
    const argv = argvOf(h.calls);
    for (const flag of ["-p", "--input-format", "stream-json", "--output-format", "--permission-prompt-tool", "stdio", "--include-partial-messages", "--replay-user-messages", "--verbose"]) expect(argv).toContain(flag);
    expect(argv).toEqual(expect.arrayContaining(["--permission-mode", "default", "--session-id", "11111111-2222-4333-8444-555555555555", "--name", "A task"]));
    expect(argv.filter((a) => a === "--add-dir").length).toBeGreaterThanOrEqual(1);
    expect(argv.filter((a) => a === "--plugin-dir")).toHaveLength(2);
    expect(argv).not.toContain("--resume");
    expect(h.calls[0]?.file).toBe("claude");
    expect(h.launched).toEqual(["t1"]);
    expect(h.children[0]?.sent[0]).toMatchObject({ type: "user", message: { content: "hello" } });
  });

  it("signals starting during history but checks again for another writer before spawning", async () => {
    const h = harness();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let calls = 0;
    h.deps.findSession = async () => {
      if (++calls === 1) { await gate; return null; }
      return { mtimeMs: h.state.clock, sizeBytes: 42 };
    };
    const mgr = new ChatManager(h.deps);
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", frame => frames.push(frame));
    const send = sendAs(mgr, "t1", { type: "send", text: "hello" });
    await tick();
    expect(frames).toContainEqual(expect.objectContaining({ type: "status", meta: expect.objectContaining({ status: "starting" }) }));
    expect(h.children).toHaveLength(0);
    release();
    expect(await send).toMatchObject({ code: "session_maybe_live_elsewhere" });
    expect(h.children).toHaveLength(0);
  });

  it("two sends racing each other start one child (single flight)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await Promise.all([sendAs(mgr, "t1", { type: "send", text: "a" }), sendAs(mgr, "t1", { type: "send", text: "b" })]);
    expect(h.children).toHaveLength(1);
    expect(h.children[0]?.sent).toHaveLength(2);
  });

  it("a second attach joins the same process and gets the whole conversation as its snapshot (AC-6)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]?.line(initLine());
    await tick();
    const second: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => second.push(f));
    expect(h.children).toHaveLength(1);
    expect(second[0]).toMatchObject({ type: "snapshot", meta: { status: "running", model: "claude-fake-1" } });
    expect((second[0] as { items: { kind: string }[] }).items.map((i) => i.kind)).toEqual(["user"]);
  });

  it("an existing session jsonl resumes instead of creating (E-2)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.sessionMtime = h.state.clock - 3_600_000;
    await sendAs(mgr, "t1", { type: "send", text: "again" });
    const argv = argvOf(h.calls);
    expect(argv).toEqual(expect.arrayContaining(["--resume", "11111111-2222-4333-8444-555555555555"]));
    expect(argv).not.toContain("--session-id");
  });

  it("a never-started fork task forks its parent (E-2)", async () => { // @covers FR-01.86
    const { h, mgr } = setup({ parentSessionUuid: "99999999-8888-4777-8666-555555555555" });
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    const argv = argvOf(h.calls);
    expect(argv).toEqual(expect.arrayContaining(["--resume", "99999999-8888-4777-8666-555555555555", "--fork-session", "--session-id", "11111111-2222-4333-8444-555555555555"]));
  });
});

describe("answers (AC-4, AC-5, AC-7, E-4, E-10)", () => {
  async function pending() {
    const s = setup();
    await sendAs(s.mgr, "t1", { type: "send", text: "write" });
    const child = s.h.children[0]!;
    child.line(initLine());
    child.line({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Write", input: { file_path: "a.txt", content: "x" }, tool_use_id: "toolu_1" } });
    await tick();
    return { ...s, child };
  }

  it("allow sends the original input back; a second answer to the same id is already_decided", async () => { // @covers FR-01.86
    const { mgr, child } = await pending();
    expect(await sendAs(mgr, "t1", { type: "permission", id: "req:r1", decision: "allow" })).toBeNull();
    const last = child.sent.at(-1) as { response: { response: { behavior: string; updatedInput: unknown } } };
    expect(last.response.response).toEqual({ behavior: "allow", updatedInput: { file_path: "a.txt", content: "x" } });
    expect((await sendAs(mgr, "t1", { type: "permission", id: "req:r1", decision: "deny" }))?.code).toBe("already_decided");
    expect((await sendAs(mgr, "t1", { type: "permission", id: "nope", decision: "deny" }))?.code).toBe("unknown_item");
  });

  it("an answer of the wrong kind is refused and nothing is written", async () => { // @covers FR-01.86
    const { mgr, child } = await pending();
    const before = child.written.length;
    expect((await sendAs(mgr, "t1", { type: "answer", id: "req:r1", answers: { q: "a" } }))?.code).toBeTruthy();
    expect(child.written).toHaveLength(before);
  });

  it("stop sends an interrupt and keeps the session usable; bypassPermissions is invalid_mode and sends nothing (AC-7)", async () => { // @covers FR-01.86
    const { mgr, child } = await pending();
    expect(await sendAs(mgr, "t1", { type: "stop" })).toBeNull();
    expect(child.sent.at(-1)).toMatchObject({ type: "control_request", request: { subtype: "interrupt" } });
    child.line(resultLine({ subtype: "error_during_execution", is_error: true }));
    await tick();
    const before = child.written.length;
    expect((await sendAs(mgr, "t1", { type: "set_mode", mode: "bypassPermissions" }))?.code).toBe("invalid_mode");
    expect(child.written).toHaveLength(before);
    expect(await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" })).toBeNull();
    expect(await sendAs(mgr, "t1", { type: "send", text: "next" })).toBeNull();
  });

  it("a CLI that reports bypassPermissions is killed and the session ends bypass_detected (E-4)", async () => { // @covers FR-01.86
    const { mgr, h, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    h.children[0]?.line(initLine({ permissionMode: "bypassPermissions" }));
    await tick();
    expect(h.children[0]?.killed).toBe(true);
    expect(frames.some((f) => f.type === "status" && f.meta.endedReason === "bypass_detected")).toBe(true);
    expect(mgr.isLive("t1")).toBe(false);
  });
});

describe("lifecycle (AC-10, E-11, E-12)", () => {
  it("killAll ends every child and tells the clients why", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    mgr.killAll();
    expect(h.children[0]?.killed).toBe(true);
    expect(frames.some((f) => f.type === "status" && f.meta.endedReason === "server_shutdown")).toBe(true);
  });

  it("a child that exits on its own marks the session ended with the reason", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    expect(mgr.isLive("t1")).toBe(true);
    h.children[0]?.stderr.write("boom happened");
    await tick();
    h.children[0]?.emitExit(2);
    expect(mgr.isLive("t1")).toBe(false);
    const ended = frames.find((f) => f.type === "status" && f.meta.status === "ended");
    expect(ended).toMatchObject({ meta: { endedReason: "process_ended" } });
    expect(JSON.stringify(frames)).toContain("exit code 2");
  });

  it("a message after the child ended starts a new process and resumes the same conversation", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "one" });
    h.children[0]?.emitExit(0);
    h.state.sessionMtime = h.state.clock - 60_000;
    expect(await sendAs(mgr, "t1", { type: "send", text: "two" })).toBeNull();
    expect(h.children).toHaveLength(2);
    expect(h.calls[1]?.argv).toContain("--resume");
    expect(mgr.sessionOf("t1")?.items.filter((i) => i.kind === "user")).toHaveLength(2);
  });

  it("endTask (close, delete, backlog) kills the child and reports task_closed", async () => { // @covers FR-01.86
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    mgr.endTask("t1", "task_closed");
    expect(h.children[0]?.killed).toBe(true);
    expect(frames.some((f) => f.type === "status" && f.meta.endedReason === "task_closed")).toBe(true);
    expect(() => mgr.endTask("unknown", "task_closed")).not.toThrow();
  });

  it("idle: a chat with no client is ended after the limit without activity, one with a client never (E-11)", async () => { // @covers FR-01.86
    const { h, mgr, detach } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    h.children[0]?.line(initLine());
    await tick();
    h.state.clock += 120_000;
    mgr.sweepIdle();
    expect(h.children[0]?.killed).toBe(false); // a client is attached
    detach();
    h.state.clock += 30_000; // detaching counts as activity: still inside the limit
    mgr.sweepIdle();
    expect(h.children[0]?.killed).toBe(false);
    h.state.clock += 40_000;
    mgr.sweepIdle();
    expect(h.children[0]?.killed).toBe(true); // a turn is flagged running, nobody is watching, nothing moved: ended
  });

  it("idle: a pending request, no client, past the limit: ended; with a client it is kept", async () => { // @covers FR-01.86
    const { h, mgr, detach } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "x" });
    h.children[0]?.line(initLine());
    h.children[0]?.line({ type: "control_request", request_id: "r9", request: { subtype: "can_use_tool", tool_name: "Write", input: {}, tool_use_id: "t" } });
    await tick();
    h.state.clock += 10 * 3_600_000;
    mgr.sweepIdle();
    expect(h.children[0]?.killed).toBe(false);
    detach();
    h.state.clock += 61_000;
    mgr.sweepIdle();
    expect(h.children[0]?.killed).toBe(true);
  });
});
