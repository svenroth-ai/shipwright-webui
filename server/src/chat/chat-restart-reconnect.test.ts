/*
 * chat-restart-reconnect.test.ts — after a restart, the chats that were running with Remote Control on connect again
 * (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-2 to R-4). A restart is modelled as: one manager writes the record and
 * shuts down, a second one with a fresh reader of the same file plans and runs the reconnect.
 */
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_BUSY_MS } from "./chat-checks.js";
import { ChatLiveRecord, liveRecordFile } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { planReconnect } from "./chat-restart-reconnect.js";
import { harness, makeTask, sendAs, type Harness } from "./chat-test-deps.js";

let out: string[] = [];
beforeEach(() => {
  out = [];
  vi.restoreAllMocks();
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(" ")));
});
const skipped = () => out.filter((l) => l.includes("not reconnected")).map((l) => JSON.parse(l) as { taskId: string; reason: string });
const pause = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const uuidOf = (i: number) => `${String(i).padStart(8, "0")}-2222-4333-8444-555555555555`;

/** A harness with `ids` as tasks, each with an earlier conversation that nobody has written to for an hour. */
function world(...ids: string[]) {
  const h = harness();
  h.state.sessionMtime = h.state.clock - 3_600_000;
  h.tasks.clear();
  ids.forEach((id, i) => h.tasks.set(id, makeTask({ taskId: id, sessionUuid: uuidOf(i + 1) }, h.cwd)));
  const at = liveRecordFile(mkdtempSync(path.join(os.tmpdir(), "chat-reconnect-")), 3847);
  return { h, at };
}

/** The server before the restart: every listed chat runs, with Remote Control switched by hand or not at all. */
async function before(h: Harness, at: string, chats: Record<string, boolean | null>, setting = false) {
  const mgr = new ChatManager(h.deps);
  const record = new ChatLiveRecord(at);
  mgr.lifecycle.use(record);
  mgr.remote.noteSetting(setting);
  for (const [id, own] of Object.entries(chats)) {
    await sendAs(mgr, id, { type: "send", text: "hi" });
    if (own !== null) mgr.remote.set(id, own);
  }
  await record.flush();
  mgr.killAll();
  await record.flush();
  return h.children.length;
}

/** The server after it: a new manager, a fresh reader of the record. */
function after(h: Harness, at: string, setting = false) {
  const mgr = new ChatManager(h.deps);
  const record = new ChatLiveRecord(at);
  mgr.lifecycle.use(record);
  const run = planReconnect(mgr, record, h.deps, async () => mgr.remote.noteSetting(setting));
  const stored = async () => { await record.flush(); return [...new ChatLiveRecord(at).readAll().keys()].sort(); };
  return { mgr, run, stored };
}

const answerInitialize = (h: Harness, i: number) => {
  const child = h.children[i]!;
  const req = child.sentAll.find((m) => (m.request as { subtype?: string } | undefined)?.subtype === "initialize")!;
  child.line({ type: "control_response", response: { subtype: "success", request_id: req.request_id, response: { commands: [] } } });
};
/** Answers every new child until the run is done. */
async function finish(h: Harness, from: number, run: Promise<void>) {
  let done = false;
  void run.then(() => { done = true; });
  const answered = new Set<number>();
  while (!done) {
    for (let i = from; i < h.children.length; i++) if (!answered.has(i)) { answered.add(i); answerInitialize(h, i); }
    await pause(20);
  }
}

describe("reconnect after a restart", () => {
  it("resumes a chat that ran with Remote Control on, without a message, as resting", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const s = after(h, at, true);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(h.calls[n]!.argv).toContain("--resume");
    expect(h.children[n]!.sent.map((m) => m.type)).toEqual(["control_request"]); // Remote Control only: no user message, no turn
    expect(s.mgr.sessionOf("t1")!.meta().status).toBe("idle");
    expect(s.mgr.sessionOf("t1")!.items.filter((i) => i.kind === "user")).toEqual([]);
    expect(out.some((l) => l.includes('"cause":"restart"'))).toBe(true);
    expect(await s.stored()).toEqual(["t1"]);
  });

  it("does not start a chat whose wish is off, and drops its entry", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: false, t2: null }, false);
    const s = after(h, at, false);
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(await s.stored()).toEqual([]);
    expect(skipped().map((l) => l.reason)).toEqual(["remote_off", "remote_off"]);
  });

  it("keeps the chat's own choice against the setting", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true }, false);
    const s = after(h, at, false);
    expect(s.mgr.remote.view("t1")).toMatchObject({ on: true, own: true }); // restored before any request can arrive
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(s.mgr.remote.view("t1")).toMatchObject({ own: true, on: true });
  });

  it("does not bring back a chat that had ended before the restart", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const mgr = new ChatManager(h.deps);
    const record = new ChatLiveRecord(at);
    mgr.lifecycle.use(record);
    mgr.remote.noteSetting(true);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    mgr.endTask("t1", "stopped");
    mgr.killAll();
    await record.flush();
    const s = after(h, at, true);
    await s.run();
    expect(h.children).toHaveLength(1);
  });

  it("starts at most two at a time and the rest follow", async () => { // @covers FR-01.86
    const ids = ["a", "b", "c", "d", "e"];
    const { h, at } = world(...ids);
    const n = await before(h, at, Object.fromEntries(ids.map((id) => [id, null])), true);
    const s = after(h, at, true);
    const done = s.run();
    await pause(150);
    expect(h.children).toHaveLength(n + 2); // neither has answered: both slots are held
    answerInitialize(h, n);
    await pause(200);
    expect(h.children).toHaveLength(n + 3);
    await finish(h, n + 1, done);
    expect(h.children).toHaveLength(n + 5);
    expect(await s.stored()).toEqual(ids);
  });

  it("leaves a chat that cannot start out, logs why, and does not try again", async () => { // @covers FR-01.86
    const ids = ["gone", "never", "shell", "view"];
    const { h, at } = world(...ids);
    const n = await before(h, at, Object.fromEntries(ids.map((id) => [id, null])), true);
    h.tasks.delete("gone");
    h.tasks.set("view", { ...h.tasks.get("view")!, view: "terminal" } as never);
    h.pty.has.add("shell");
    const find = h.deps.findSession;
    h.deps.findSession = async (uuid) => (uuid === uuidOf(2) ? null : find(uuid));
    const s = after(h, at, true);
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(Object.fromEntries(skipped().map((l) => [l.taskId, l.reason]))).toEqual({ gone: "task_not_found", never: "no_conversation", shell: "terminal_session_running", view: "task_view_terminal" });
    expect(await s.stored()).toEqual([]);
    h.pty.has.clear();
    await after(h, at, true).run();
    expect(h.children).toHaveLength(n);
  });

  it("never stops another chat to make room", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: null }, true);
    h.deps.maxProcesses = 1;
    const s = after(h, at, true);
    await sendAs(s.mgr, "t2", { type: "send", text: "hi" });
    await s.run();
    expect(h.children).toHaveLength(n + 1);
    expect(s.mgr.isLive("t2")).toBe(true);
    expect(skipped()).toMatchObject([{ taskId: "t1", reason: "too_many_chats" }]);
  });

  it("waits until a session file written just before the restart is quiet", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    h.deps.now = () => Date.now();
    h.state.sessionMtime = Date.now() - SESSION_BUSY_MS + 200;
    const s = after(h, at, true);
    const done = s.run();
    await pause(60);
    expect(h.children).toHaveLength(n);
    await finish(h, n, done);
    expect(h.children).toHaveLength(n + 1);
  });

  it("starts the idle clock when the chat came back", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: null }, true);
    const s = after(h, at, true);
    await finish(h, n, s.run());
    h.state.clock += h.deps.idleMs - 1;
    await s.mgr.sweepIdle();
    expect(s.mgr.isLive("t1")).toBe(true);
  });

  it("does not start a chat that was ended while it waited, or once the server is going away", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await before(h, at, { t1: null, t2: null }, true);
    const a = after(h, at, true);
    a.mgr.endTask("t1", "task_closed");
    a.mgr.killAll();
    await a.run();
    expect(h.children).toHaveLength(n);
    expect(await a.stored()).toEqual(["t2"]); // the shutdown kept what it had not got to
  });
});
