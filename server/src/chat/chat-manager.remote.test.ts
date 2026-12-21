/*
 * chat-manager.remote.test.ts — Remote Control through the chat manager (FR-01.86, R-3, R-9, E-13).
 * The CLI is the in-memory fake child; lines have the shapes measured on CLI 2.1.353.
 */
import { describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, makeTask, sendAs } from "./chat-test-deps.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
const URL_OK = "https://claude.ai/code/session_FIXTURE";
const sub = (m: Record<string, unknown>) => (m.request as { subtype?: string; enabled?: boolean } | undefined);

function setup(remoteSetting?: boolean, limit = 8) {
  const h = harness();
  (h.deps as { maxProcesses: number }).maxProcesses = limit;
  h.tasks.set("t2", makeTask({ taskId: "t2" }, h.cwd));
  const mgr = new ChatManager(h.deps);
  if (remoteSetting !== undefined) mgr.remote.noteSetting(remoteSetting); // the boot read of the settings
  return { h, mgr };
}
const rcRequests = (child: { sentAll: Record<string, unknown>[] }) => child.sentAll.filter((m) => sub(m)?.subtype === "remote_control");

describe("Remote Control in the manager (R-3)", () => {
  it("the setting on: the request is written after the command-list request, and the lines reach the store, not the chat", async () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    const session = mgr.attach("t1", () => undefined).session;
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    const kinds = child.sentAll.map((m) => sub(m)?.subtype ?? m.type);
    expect(kinds.indexOf("remote_control")).toBeGreaterThan(kinds.indexOf("initialize"));
    expect(mgr.remote.view("t1").state).toBe("connecting");
    const id = (rcRequests(child)[0] as { request_id: string }).request_id;
    child.line({ type: "control_response", response: { subtype: "success", request_id: id, response: { session_url: URL_OK, bridge_epoch: 1 } } });
    child.line({ type: "system", subtype: "bridge_state", state: "ready" });
    child.line({ type: "system", subtype: "bridge_state", state: "connected", bridge_epoch: 1 });
    child.line(initLine());
    await tick();
    expect(mgr.remote.view("t1")).toMatchObject({ state: "connected" });
    expect(session.meta().unknownLines).toBe(0);
    expect(session.items.filter((i) => i.kind === "notice")).toEqual([]);
    expect(JSON.stringify(session.items) + JSON.stringify(session.meta())).not.toContain("session_FIXTURE"); // the address is nowhere in the chat
  });

  it("the setting off writes nothing; a wish stored before the process connects with the next message", async () => { // @covers FR-01.86
    const { h, mgr } = setup(false);
    expect(mgr.remote.set("t1", true).state).toBe("waiting"); // no entry, no process
    expect(h.children).toHaveLength(0);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(rcRequests(h.children[0]!)).toHaveLength(1);
    expect(mgr.remote.view("t1").state).toBe("connecting");
  });

  it("a chat without a stored wish and the setting off sends no request", async () => { // @covers FR-01.86
    const { h, mgr } = setup(false);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(rcRequests(h.children[0]!)).toHaveLength(0);
  });

  it("the process ends while wanted: waiting, no link; the next spawn connects again", async () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    child.line({ type: "system", subtype: "bridge_state", state: "connected" });
    await tick();
    child.emitExit(0);
    await tick();
    expect(mgr.remote.view("t1")).toMatchObject({ state: "waiting", canSwitch: true, mayBeLive: false });
    await sendAs(mgr, "t1", { type: "send", text: "again" });
    expect(h.children).toHaveLength(2);
    expect(rcRequests(h.children[1]!)).toHaveLength(1);
  });

  it("the stderr tail at an exit never shows an address, with or without a scheme (R-5)", async () => { // @covers FR-01.86
    const { h, mgr } = setup(false);
    const session = mgr.attach("t1", () => undefined).session;
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    child.stderr.write("bridge failed for claude.ai/code/session_FIXTURE and https://claude.ai/code/session_FIXTURE\n");
    await tick();
    child.emitExit(1);
    await tick();
    const notices = session.items.filter((i) => i.kind === "notice").map((i) => (i as { text: string }).text).join("\n");
    expect(notices).toContain("The Claude process ended");
    expect(notices).not.toContain("session_FIXTURE");
  });

  it("an address that starts before the 400-character cut of the stderr tail leaks no tail (redact first, then cut)", async () => { // @covers FR-01.86
    const { h, mgr } = setup(false);
    const session = mgr.attach("t1", () => undefined).session;
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    child.stderr.write(`${"x".repeat(100)} https://claude.ai/code/session_${"A1b2".repeat(60)}TAILMARK ${"y".repeat(150)}\n`);
    await tick();
    child.emitExit(1);
    await tick();
    const notices = session.items.filter((i) => i.kind === "notice").map((i) => (i as { text: string }).text).join("\n");
    expect(notices).toContain("[address]");
    expect(notices).not.toMatch(/A1b2|TAILMARK|session_/);
  });

  it("a switch-off with a process writes enabled:false to that process", async () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    mgr.remote.set("t1", false);
    const reqs = rcRequests(h.children[0]!);
    expect(reqs.map((m) => sub(m)?.enabled)).toEqual([true, false]);
    expect(mgr.remote.view("t1").state).toBe("off");
  });

  it("each end that takes the task away from the chat leaves off and no link; ending the setting clears every task", async () => { // @covers FR-01.86
    for (const reason of ["task_closed", "view_switched", "task_taken"] as const) {
      const { h, mgr } = setup(false);
      mgr.attach("t1", () => undefined);
      mgr.remote.set("t1", true);
      await sendAs(mgr, "t1", { type: "send", text: "hi" });
      mgr.endTask("t1", reason);
      h.children[0]?.emitExit(null, "SIGKILL");
      await tick();
      expect(mgr.remote.view("t1"), reason).toMatchObject({ state: "off", canSwitch: true, mayBeLive: false });
    }
    const { h, mgr } = setup(false);
    mgr.remote.set("t1", true);
    mgr.remote.set("t2", true);
    mgr.endAll("stopped");
    expect(mgr.remote.view("t1").state).toBe("off");
    expect(mgr.remote.view("t2").state).toBe("off");
    expect(h.children).toHaveLength(0);
  });

  it("a request that stays unanswered fails on the manager's sweep", async () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.state.clock += 31_000;
    await mgr.sweepIdle();
    expect(mgr.remote.view("t1")).toMatchObject({ state: "failed", detail: "Claude Code did not answer." });
  });

  it("asking for the state of a task without a chat creates no entry and starts no process", () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    mgr.remote.noteSetting(true); // what the wiring does at every read of the settings
    expect(mgr.remote.view("t1").state).toBe("waiting");
    mgr.remote.set("t1", false);
    expect(mgr.sessionOf("t1")).toBeUndefined();
    expect(h.children).toHaveLength(0);
  });
});

describe("a turn started from another device is work (R-9)", () => {
  async function started(limit = 8) {
    const { h, mgr } = setup(false, limit);
    const session = mgr.attach("t1", () => undefined).session;
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const child = h.children[0]!;
    child.line(initLine());
    child.line(resultLine());
    await tick();
    return { h, mgr, session, child };
  }
  const phoneTurn = (child: { line: (o: unknown) => void }, text = "From the phone") => {
    child.line({ type: "command_lifecycle", command_uuid: "u-phone", state: "queued" });
    child.line({ type: "command_lifecycle", command_uuid: "u-phone", state: "started" });
    child.line(initLine());
    child.line({ type: "user", message: { role: "user", content: [{ text, type: "text" }] }, parent_tool_use_id: null, uuid: "u-phone", isReplay: true, origin: { kind: "human" } });
  };

  it("the start line sets running, the limit and the taken-check leave it alone, the result returns it to idle", async () => { // @covers FR-01.86
    const { h, mgr, session, child } = await started(1);
    expect(session.meta().status).toBe("idle");
    phoneTurn(child);
    await tick();
    expect(session.meta().status).toBe("running");
    expect(session.items.some((i) => i.kind === "user" && i.remote === true && i.text === "From the phone")).toBe(true);
    // another task cannot make room by ending the working chat
    const refused = await sendAs(mgr, "t2", { type: "send", text: "x" });
    expect(refused?.code).toBe("too_many_chats");
    h.tasks.get("t1")!.claimToken = "tok";
    await mgr.sweepIdle();
    expect(child.killed).toBe(false);
    child.line(resultLine());
    child.line({ type: "command_lifecycle", command_uuid: "u-phone", state: "completed" });
    await tick();
    expect(session.meta().status).toBe("idle");
  });

  it("a CLI line resets the idle clock, so a turn driven from the phone keeps an unattended chat alive", async () => { // @covers FR-01.86
    const { h, mgr, child } = await started();
    h.state.clock += 59_000; // idleMs is 60 s
    phoneTurn(child);
    await tick();
    h.state.clock += 30_000;
    await mgr.sweepIdle();
    expect(child.killed).toBe(false);
    expect(mgr.sessionOf("t1")?.isEnded).toBe(false);
  });
});
