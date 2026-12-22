/*
 * chat-remote-start.test.ts — a chat's process started WITHOUT a message, for Remote Control (FR-01.86 unit 3a, R-1..R-6).
 * The manager, the real remote store and the in-memory fake child; the HTTP route is exercised in the last block.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { initLine } from "./chat-fake-child.js";
import { createChatGuard } from "./chat-guard.js";
import { ChatManager } from "./chat-manager.js";
import { mountRemoteRoutes } from "./chat-remote-routes.js";
import { SETTLE_FALLBACK_MS } from "./chat-remote-start.js";
import { harness, makeTask, sendAs, type Harness } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
afterEach(() => vi.useRealTimers());

/** A task with an earlier conversation: a session file found, last written an hour ago. */
function withConversation(over: Parameters<typeof harness>[0] = {}) {
  const h = harness(over);
  h.state.sessionMtime = h.state.clock - 3_600_000;
  const mgr = new ChatManager(h.deps);
  return { h, mgr };
}
const lines = (h: Harness, i = 0) => h.children[i]!.sentAll;
const sub = (m: Record<string, unknown>) => (m.request as { subtype?: string } | undefined)?.subtype;
const answerInit = (h: Harness, i = 0) => {
  const req = lines(h, i).find((m) => sub(m) === "initialize")!;
  h.children[i]!.line({ type: "control_response", response: { subtype: "success", request_id: req.request_id, response: { commands: [] } } });
};
const status = (mgr: ChatManager) => mgr.sessionOf("t1")!.meta().status;

describe("the start without a message", () => {
  // @covers FR-01.86
  it("a switch-off that lands while the connection is being checked spawns nothing", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    const started = mgr.startForRemote("t1"); // awaits canConnect
    mgr.remote.set("t1", false);
    expect(await started).toBe(false);
    expect(h.children).toHaveLength(0);
  });

  // @covers FR-01.86
  describe("the global setting switched off", () => {
    const run = async (own: boolean, message: boolean) => {
      const { h, mgr } = withConversation();
      if (own) mgr.remote.set("t1", true);
      else mgr.remote.settingSaved(true);
      await mgr.startForRemote("t1");
      answerInit(h);
      await tick();
      if (message) await sendAs(mgr, "t1", { type: "send", text: "hello" });
      mgr.settingSavedForRemote(false);
      return h.children[0]!.killed;
    };
    it("ends a process only a start without a message made, for a chat that follows the setting", async () => { expect(await run(false, false)).toBe(true); });
    it("leaves a chat alone whose own choice is on", async () => { expect(await run(true, false)).toBe(false); });
    it("leaves a chat alone that has had a user message since", async () => { expect(await run(false, true)).toBe(false); });
  });

  // @covers FR-01.86
  it("a message whose start is in flight is not turned into a Remote Control start: no idle on the early answer, no kill on switch-off, one user line", async () => {
    const { h, mgr } = withConversation();
    const sent = sendAs(mgr, "t1", { type: "send", text: "hello" });
    mgr.remote.set("t1", true);
    expect(await mgr.startForRemote("t1")).toBe(true); // joins the start that is already under way
    await sent;
    answerInit(h);
    await tick();
    expect(status(mgr)).not.toBe("idle");
    mgr.remote.set("t1", false);
    expect(mgr.endRemoteOnlyStart("t1")).toBe(false);
    expect(h.children[0]!.killed).toBe(false);
    expect(h.children).toHaveLength(1);
    expect(lines(h).filter((m) => m.type === "user")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("a message that joins a start without a message keeps it: switching off writes only the off request, the message is delivered", async () => {
    const { h, mgr } = withConversation();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = h.deps.findSession;
    let calls = 0;
    (h.deps as { findSession: unknown }).findSession = async (...a: Parameters<typeof real>) => { if (++calls > 3) await gate; return real(...a); }; // the start's own check is held
    mgr.remote.set("t1", true);
    const started = mgr.startForRemote("t1"); // in flight, no message yet
    await tick();
    expect(mgr.sessionOf("t1")).toBeDefined();
    const sent = sendAs(mgr, "t1", { type: "send", text: "hello" }); // joins it, still pending in ensureProcess
    mgr.remote.set("t1", false);
    expect(mgr.endRemoteOnlyStart("t1")).toBe(false); // the user is using it
    release();
    expect(await started).toBe(true);
    expect(await sent).toBeNull();
    expect(h.children[0]!.killed).toBe(false);
    expect(lines(h).filter((m) => m.type === "user")).toHaveLength(1);
    expect(mgr.remote.view("t1").on).toBe(false); // Remote Control is off
  });

  // @covers FR-01.86
  it("a message that joins a start begun for Remote Control is not refused for a missing conversation: it starts on its own terms once", async () => {
    const h = harness(); // no session file: the Remote Control start is refused with no_conversation
    const mgr = new ChatManager(h.deps);
    const e = (mgr as unknown as { entry(id: string): unknown }).entry("t1");
    const ensure = (mgr as unknown as { ensureProcess(e: unknown, o: object): Promise<void> }).ensureProcess.bind(mgr, e);
    const first = ensure({ evict: false, needsConversation: true });
    const joined = ensure({});
    await expect(first).rejects.toMatchObject({ code: "no_conversation" });
    await expect(joined).resolves.toBeUndefined();
    expect(h.children).toHaveLength(1);
    expect(h.calls[0]!.argv).not.toContain("--resume");
  });

  // @covers FR-01.86
  it("resumes the earlier conversation, writes exactly one initialize and one remote_control line, and no user line", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    expect(await mgr.startForRemote("t1")).toBe(true);
    expect(h.children).toHaveLength(1);
    expect(h.calls[0]!.argv).toContain("--resume");
    const sent = lines(h);
    expect(sent.filter((m) => sub(m) === "initialize")).toHaveLength(1);
    expect(sent.filter((m) => sub(m) === "remote_control")).toHaveLength(1);
    expect(sent.some((m) => m.type === "user")).toBe(false);
    expect(h.launched).toEqual(["t1"]);
  });

  // @covers FR-01.86
  it("the chat is idle once the initialize answer arrives, resting, and the composer can send", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    await mgr.startForRemote("t1");
    expect(status(mgr)).toBe("starting");
    answerInit(h);
    await tick();
    expect(status(mgr)).toBe("idle");
    const err = await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" } as never); // accepted before the first message
    expect(err).toBeNull();
  });

  // @covers FR-01.86
  it("without an answer the chat counts as resting after the 10 s fallback", async () => {
    vi.useFakeTimers();
    const { mgr } = withConversation();
    mgr.remote.set("t1", true);
    await mgr.startForRemote("t1");
    expect(status(mgr)).toBe("starting");
    vi.advanceTimersByTime(SETTLE_FALLBACK_MS + 10);
    expect(status(mgr)).toBe("idle");
  });

  // @covers FR-01.86
  it("a chat started this way is stopped to make room for a later send, and its row goes back to waiting", async () => {
    const { h, mgr } = withConversation();
    h.tasks.set("t2", makeTask({ taskId: "t2" }, h.cwd));
    (h.deps as { maxProcesses: number }).maxProcesses = 1;
    mgr.remote.set("t1", true);
    await mgr.startForRemote("t1");
    answerInit(h);
    await tick();
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    expect(h.children[0]!.killed).toBe(true);
    expect(mgr.remote.view("t1").state).toBe("waiting");
  });

  // @covers FR-01.86
  it("a send that arrives while the start is in flight is written once, after the start, and starts no second process", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    const started = mgr.startForRemote("t1");
    const sent = sendAs(mgr, "t1", { type: "send", text: "hello" });
    await Promise.all([started, sent]);
    expect(h.children).toHaveLength(1);
    expect(lines(h).filter((m) => m.type === "user")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("two starts at once share one process", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    const [a, b] = await Promise.all([mgr.startForRemote("t1"), mgr.startForRemote("t1")]);
    expect([a, b]).toEqual([true, true]);
    expect(h.children).toHaveLength(1);
    expect(lines(h).filter((m) => sub(m) === "remote_control")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("a switch-off before the process exists means no on request is written", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    const started = mgr.startForRemote("t1");
    mgr.remote.set("t1", false);
    await started;
    expect(h.children).toHaveLength(0); // nothing was spawned, so no on request can have been written
  });

  // @covers FR-01.86
  it("a failed start frees its slot and a retry works", async () => {
    const { h, mgr } = withConversation();
    const real = h.deps.spawn;
    let fail = true;
    h.deps.spawn = ((...a: Parameters<typeof real>) => { if (fail) { fail = false; throw new Error("boom"); } return real(...a); }) as typeof real;
    mgr.remote.set("t1", true);
    expect(await mgr.startForRemote("t1")).toBe(false);
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
    expect(await mgr.startForRemote("t1")).toBe(true);
    expect(h.children).toHaveLength(1);
  });
});

describe("every refusal leaves the row at 'Connects with your next message' (no error frame, no notice, no process)", () => {
  const refused = async (h: Harness, mgr: ChatManager) => {
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => frames.push(f));
    mgr.remote.set("t1", true);
    expect(await mgr.startForRemote("t1")).toBe(false);
    expect(h.children).toHaveLength(0);
    expect(frames.filter((f) => f.type === "error" || (f.type === "item_added" && f.item.kind === "notice"))).toEqual([]);
    expect(mgr.remote.view("t1").state).toBe("waiting");
    expect(status(mgr)).toBe("idle");
  };

  // @covers FR-01.86
  it("no earlier conversation", async () => {
    const h = harness();
    await refused(h, new ChatManager(h.deps));
  });

  // @covers FR-01.86
  it("a terminal is live for the task", async () => {
    const { h, mgr } = withConversation();
    h.pty.has.add("t1");
    await refused(h, mgr);
  });

  // @covers FR-01.86
  it("an assistant's task, a claimed task, and a Codex task", async () => {
    for (const over of [{ claimToken: "x" }, { runtime: "codex" as const }]) {
      const { h, mgr } = withConversation(over);
      await refused(h, mgr);
    }
    const { h, mgr } = withConversation();
    h.state.verdict = "assistant";
    await refused(h, mgr);
  });

  // @covers FR-01.86
  it("the task is shown as a terminal, and the setting is not chat", async () => {
    const a = withConversation({ view: "terminal" });
    await refused(a.h, a.mgr);
    const b = withConversation();
    b.h.state.taskView = "terminal";
    await refused(b.h, b.mgr);
  });

  // @covers FR-01.86
  it("no free place: it never ends another chat to make room", async () => {
    const { h, mgr } = withConversation();
    h.tasks.set("t2", makeTask({ taskId: "t2" }, h.cwd));
    (h.deps as { maxProcesses: number }).maxProcesses = 1;
    await sendAs(mgr, "t2", { type: "send", text: "hi" }); // t2 runs, and a resting chat WOULD be ended by an ordinary start
    h.children[0]!.line(initLine());
    h.children[0]!.line({ type: "result", subtype: "success", is_error: false, duration_ms: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } });
    await tick();
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => frames.push(f));
    mgr.remote.set("t1", true);
    expect(await mgr.startForRemote("t1")).toBe(false);
    expect(h.children).toHaveLength(1);
    expect(h.children[0]!.killed).toBe(false);
    expect(mgr.sessionOf("t2")!.meta().status).not.toBe("ended");
  });
});

describe("the idle rule counts only real activity (R-5)", () => {
  // @covers FR-01.86
  it("bridge lines over time with no listener still end in the idle stop", async () => {
    const { h, mgr } = withConversation();
    mgr.remote.set("t1", true);
    await mgr.startForRemote("t1");
    answerInit(h);
    await tick();
    h.state.clock += 40_000;
    h.children[0]!.line({ type: "system", subtype: "bridge_state", state: "connected", bridge_epoch: 1 });
    await tick();
    h.state.clock += 40_000; // 80 s after the start, 40 s after the last bridge line; the limit is 60 s
    await mgr.sweepIdle();
    expect(h.children[0]!.killed).toBe(true);
  });
});

describe("the Remote Control route", () => {
  const ORIGIN = "http://127.0.0.1:5555";
  const HEAD = { origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json" };
  function boot() {
    const { h, mgr } = withConversation();
    const policy: TrustedOriginPolicy = { mode: "loopback", isAllowed: (o) => o?.startsWith("http://127.0.0.1") ?? false, isOwnOrigin: (o) => o.startsWith("http://127.0.0.1"), describe: () => "t" };
    const app = new Hono();
    app.use("/api/chat/*", createChatGuard({ policy, audit: () => {}, taskView: async () => "chat" }));
    mountRemoteRoutes(app, { remote: mgr.remote, deps: h.deps, start: (id) => mgr.startForRemote(id), canConnect: (id) => mgr.canConnect(id), stopStarted: (id) => { mgr.endRemoteOnlyStart(id); } });
    const get = () => app.request("/api/chat/t1/remote", { headers: HEAD });
    const post = (enabled: boolean) => { const b = JSON.stringify({ enabled }); return app.request("/api/chat/t1/remote", { method: "POST", headers: { ...HEAD, "content-length": String(b.length) }, body: b }); };
    const postBody = (o: unknown) => { const b = JSON.stringify(o); return app.request("/api/chat/t1/remote", { method: "POST", headers: { ...HEAD, "content-length": String(b.length) }, body: b }); };
    return { h, mgr, get, post, postBody };
  }

  // @covers FR-01.86
  it("switching on a resting chat starts it and answers connecting; the answer says nothing can be connected now", async () => {
    const { h, post } = boot();
    const body = (await (await post(true)).json()) as { state: string; canConnect: boolean };
    expect(h.children).toHaveLength(1);
    expect(body).toMatchObject({ state: "connecting", canConnect: false });
  });

  // @covers FR-01.86
  it("reading the row, saving the setting and opening the chat start nothing; canConnect is true for a wanted, resting chat with a conversation", async () => {
    const { h, mgr, get } = boot();
    mgr.remote.settingSaved(true);
    const body = (await (await get()).json()) as { state: string; canConnect: boolean };
    expect(body).toMatchObject({ state: "waiting", canConnect: true });
    mgr.attach("t1", () => undefined);
    expect(h.children).toHaveLength(0);
  });

  // @covers FR-01.86
  it("'Connect now' ({ connect: true }) starts the chat that already wants Remote Control and does not store the chat's own choice; no conversation: canConnect is false", async () => {
    const a = boot();
    a.mgr.remote.settingSaved(true);
    const res = await a.postBody({ connect: true });
    expect(res.status).toBe(200);
    expect(a.h.children).toHaveLength(1);
    expect(((await res.json()) as { own: boolean }).own).toBe(false);
    expect(a.mgr.remote.view("t1").own).toBe(false); // switching the global setting off later still switches this chat off
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.remote.set("t1", true);
    expect(await mgr.canConnect("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("the body is strict: exactly { enabled: boolean } or { connect: true }", async () => {
    const { h, postBody } = boot();
    for (const bad of [{}, [], null, { connect: false }, { connect: "yes" }, { connect: true, enabled: true }, { enabled: "yes" }, { enabled: true, x: 1 }, { other: 1 }]) {
      expect((await postBody(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(h.children).toHaveLength(0);
  });

  // @covers FR-01.86
  it("switching off ends a process that only the start without a message made, as a normal stop", async () => {
    const { h, mgr, post } = boot();
    await post(true);
    expect(h.children).toHaveLength(1);
    await post(false);
    expect(h.children[0]!.killed).toBe(true);
    expect(mgr.sessionOf("t1")?.meta().status ?? "ended").toBe("ended");
  });

  // @covers FR-01.86
  it("switching off leaves a process alone that has had a user message since", async () => {
    const { h, mgr, post } = boot();
    await post(true);
    answerInit(h);
    await tick();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    await post(false);
    expect(h.children[0]!.killed).toBe(false);
  });
});
