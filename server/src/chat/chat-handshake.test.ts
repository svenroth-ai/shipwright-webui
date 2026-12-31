/*
 * chat-handshake.test.ts — a client whose `open()` needs an answer first, one that changes its mode without a line,
 * and one that is refused (FR-01.86). The client is a test driver; no second client exists in production.
 */
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatDriver, ChatOpened } from "./chat-driver.js";
import { claudeDriver } from "./chat-driver-claude.js";
import { ChatManager } from "./chat-manager.js";
import { mountOlderRoute } from "./chat-older-route.js";
import { harness, sendAs } from "./chat-test-deps.js";
import { ChatRefusal } from "./chat-types.js";
import { chatWsEvents } from "./chat-ws.js";

const current = vi.hoisted(() => ({ driver: undefined as unknown as () => unknown }));
vi.mock("./chat-drivers.js", () => ({ driverFor: () => current.driver() }));

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

/** A client that says `hello` at once and `ready` once its handshake is answered. */
function fakeClient(over: Partial<ChatDriver> = {}) {
  let answer!: (opened?: ChatOpened) => void;
  let refuse!: (err: Error) => void;
  const driver: ChatDriver = {
    ...claudeDriver,
    client: "codex",
    capabilities: { ...claudeDriver.capabilities, remoteControl: false },
    open: async (_session, write) => {
      write("{\"type\":\"hello\"}\n");
      const opened = await new Promise<ChatOpened | undefined>((resolve, reject) => { answer = resolve; refuse = reject; });
      write("{\"type\":\"ready\"}\n");
      return opened;
    },
    send: (text, m) => `${JSON.stringify({ type: "user", text, sessionId: m.sessionId })}\n`,
    ...over,
  };
  current.driver = () => driver;
  return { driver, answer: (opened?: ChatOpened) => answer(opened), refuse: (err: Error) => refuse(err) };
}

function setup() {
  const h = harness();
  const mgr = new ChatManager(h.deps);
  return { h, mgr };
}

const written = (h: ReturnType<typeof harness>) => h.children[0]!.sentAll.map((m) => (m.type === "user" ? m.text : m.type));
const send = (mgr: ChatManager, text: string) => sendAs(mgr, "t1", { type: "send", text });

beforeEach(() => { current.driver = () => claudeDriver; });

describe("a handshake before the first message", () => {
  it("holds every message until it is answered, and keeps their order", async () => { // @covers FR-01.86
    const client = fakeClient();
    const { h, mgr } = setup();
    let done = 0;
    const sends = [send(mgr, "one"), send(mgr, "two")].map((p) => p.then((r) => { done++; return r; }));
    await tick();
    expect(written(h)).toEqual(["hello"]);
    expect(done).toBe(0); // the second start does not return as if the chat were ready
    expect(mgr.sessionOf("t1")!.meta().status).toBe("starting");
    client.answer();
    expect(await Promise.all(sends)).toEqual([null, null]);
    expect(written(h)).toEqual(["hello", "ready", "one", "two"]);
    expect(h.children).toHaveLength(1);
  });

  it("holds the continue line after a restart", async () => { // @covers FR-01.86
    const client = fakeClient();
    const { h, mgr } = setup();
    h.state.sessionMtime = 1;
    mgr.lifecycle.continues.offer("t1");
    const started = mgr.startForRemote("t1", { cause: "restart" });
    mgr.remote.set("t1", true);
    await tick();
    expect(written(h)).toEqual(["hello"]);
    client.answer();
    await started;
    expect(written(h).slice(0, 2)).toEqual(["hello", "ready"]);
    expect(h.children[0]!.sentAll.some((m) => m.type === "user")).toBe(true);
  });

  it("a rejected one ends the child, leaves `starting` and refuses with its own code", async () => { // @covers FR-01.86
    const client = fakeClient();
    const { h, mgr } = setup();
    const first = send(mgr, "one");
    await tick();
    client.refuse(new Error("no thread"));
    expect((await first)?.code).toBe("handshake_failed");
    expect(h.children[0]!.killed).toBe(true);
    expect(written(h)).toEqual(["hello"]);
    expect(mgr.sessionOf("t1")?.meta().status ?? "ended").toBe("ended");
  });

  it("keeps the code of a refusal the client gives", async () => { // @covers FR-01.86
    const client = fakeClient();
    const { mgr } = setup();
    const first = send(mgr, "one");
    await tick();
    client.refuse(new ChatRefusal("chat_cli_unsupported"));
    expect((await first)?.code).toBe("chat_cli_unsupported");
  });

  it("a child that exits meanwhile refuses instead of waiting for ever", async () => { // @covers FR-01.86
    fakeClient();
    const { h, mgr } = setup();
    const first = send(mgr, "one");
    await tick();
    h.children[0]!.emitExit(1);
    expect((await first)?.code).toBe("process_ended");
  });

  it("a stop meanwhile cancels the start and writes nothing more", async () => { // @covers FR-01.86
    fakeClient();
    const { h, mgr } = setup();
    const first = send(mgr, "one");
    await tick();
    expect(await sendAs(mgr, "t1", { type: "stop" })).toBeNull();
    expect((await first)?.code).toBe("start_cancelled");
    expect(written(h)).toEqual(["hello"]);
  });

  it("keeps the conversation id it was given, on the task and for the next chat", async () => { // @covers FR-01.86
    const seen: (string | undefined)[] = [];
    const client = fakeClient({ history: (i) => { seen.push(i.sessionId); return claudeDriver.history(i); } });
    const { h, mgr } = setup();
    const first = send(mgr, "one");
    await tick();
    client.answer({ conversationId: "thread-7" });
    await first;
    expect(h.tasks.get("t1")!.threadId).toBe("thread-7");
    expect(h.children[0]!.sentAll.at(-1)).toMatchObject({ text: "one", sessionId: "thread-7" });
    new ChatManager(h.deps).attach("t1", () => undefined);
    expect(seen).toEqual([undefined, "thread-7"]);
  });
});

describe("a change without a line", () => {
  it("is confirmed by the session at once", async () => { // @covers FR-01.86
    fakeClient({ open: () => undefined, setMode: () => null, setModel: () => null });
    const { h, mgr } = setup();
    await send(mgr, "one");
    const session = mgr.sessionOf("t1")!;
    session.setStatus("idle");
    const lines = h.children[0]!.written.length;
    expect(await sendAs(mgr, "t1", { type: "set_mode", mode: "plan" })).toBeNull();
    expect(session.setModel("opus")).toBeNull();
    expect(session.meta()).toMatchObject({ mode: "plan", model: "opus" });
    expect(h.children[0]!.written).toHaveLength(lines);
  });
});

describe("a refusal while the chat's entry is made", () => {
  const refuse = () => { current.driver = () => { throw new ChatRefusal("codex_task", "no driver"); }; };

  it("reaches the page with its own code", async () => { // @covers FR-01.86
    refuse();
    const { mgr } = setup();
    const sent: { code?: string }[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (s: string) => sent.push(JSON.parse(s) as { code?: string }), close: () => undefined } as never;
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws);
    events.onMessage?.({ data: JSON.stringify({ type: "send", text: "one", clientId: "c-1" }) } as never, ws);
    await tick();
    events.onClose?.({} as never, ws);
    expect(sent.map((f) => f.code)).toEqual(["codex_task", "codex_task"]);
  });

  it("answers the older route with the refusal's status", async () => { // @covers FR-01.86
    refuse();
    const { h } = setup();
    const app = new Hono();
    mountOlderRoute(app, h.deps as never);
    const body = JSON.stringify({ before: 10, token: "x" });
    const res = await app.request("/api/chat/t1/older", { method: "POST", body, headers: { "content-length": String(body.length) } });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "codex_task" });
  });
});
