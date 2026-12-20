/*
 * chat-commands.review.test.ts — the review round of unit 3b (FR-01.86): a start line without a session id,
 * the window of the `initialize` answer, a failed write, the folder key, and a sibling chat that has no list
 * of its own yet (E-1, E-6, E-7).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { initLine, TASK_UUID, type FakeChatChild } from "./chat-fake-child.js";
import { commandKey } from "./chat-command-memory.js";
import { readCommands, readTerminalNames } from "./chat-commands.js";
import { INITIALIZE_WINDOW_MS } from "./chat-command-state.js";
import { ChatManager } from "./chat-manager.js";
import { ChatProcess } from "./chat-process.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import { harness, makeTask, sendAs } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
const COMMANDS = [{ name: "context", description: "Show context", builtin: true }, { name: "my-skill", description: "A skill" }];
const initId = (child: FakeChatChild): string =>
  child.sentAll.find((m) => m.type === "control_request" && (m.request as { subtype: string }).subtype === "initialize")?.request_id as string;
const answer = (child: FakeChatChild): void => child.line({ type: "control_response", response: { subtype: "success", request_id: initId(child), response: { commands: COMMANDS } } });
const framesOf = (frames: ChatServerFrame[]) => frames.filter((f) => f.type === "commands");

afterEach(() => vi.restoreAllMocks());

describe("a start line and the bound session id (E-7)", () => {
  const bound = () => { const s = new ChatSession("t1"); s.boundSessionId = TASK_UUID; return s; };

  // @covers FR-01.86
  it("a start line WITHOUT a session id stays chat_cli_incompatible, as before the unit", () => {
    expect(bound().feed(parseCliLine(JSON.stringify(initLine({ session_id: null }))))).toMatchObject({ fatal: "chat_cli_incompatible" });
  });

  // @covers FR-01.86
  it("a start line with a DIFFERENT session id is session_switched, the bound one passes", () => {
    expect(bound().feed(parseCliLine(JSON.stringify(initLine({ session_id: "99999999-2222-4333-8444-555555555555" }))))).toMatchObject({ fatal: "session_switched" });
    expect(bound().feed(parseCliLine(JSON.stringify(initLine())))).toBeNull();
  });
});

describe("the window of the initialize answer", () => {
  // @covers FR-01.86
  it("an answer inside the window counts", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => frames.push(f));
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.state.clock += INITIALIZE_WINDOW_MS - 1;
    answer(h.children[0]!);
    await tick();
    expect(framesOf(frames)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("an answer after the window is ignored: no frame, no list in the snapshot, nothing remembered for a sibling", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const frames: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => frames.push(f));
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.state.clock += INITIALIZE_WINDOW_MS + 1;
    answer(h.children[0]!);
    await tick();
    expect(framesOf(frames)).toHaveLength(0);
    expect(mgr.sessionOf("t1")?.snapshot().commands).toBeUndefined();
    h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
    expect(mgr.attach("t2", () => undefined).session.snapshot().commands).toBeUndefined();
  });
});

describe("a failed write of the request", () => {
  // @covers FR-01.86
  it("leaves nothing pending: the request id is not accepted as an answer", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    const ids: string[] = [];
    const real = ChatSession.prototype.requestCommands;
    vi.spyOn(ChatSession.prototype, "requestCommands").mockImplementation(function (this: ChatSession) {
      const line = real.call(this);
      ids.push((JSON.parse(line) as { request_id: string }).request_id);
      return line;
    });
    vi.spyOn(ChatProcess.prototype, "write").mockImplementationOnce(() => { throw new Error("pipe closed"); });
    await sendAs(mgr, "t1", { type: "send", text: "hello" }).catch(() => undefined);
    expect(ids).toHaveLength(1);
    expect(mgr.sessionOf("t1")?.cmds.take(ids[0]!)).toBe("none");
  });
});

describe("the folder key", () => {
  // @covers FR-01.86
  it("keeps the working directory apart from the plugin folders: cwd /a + plugin /b is not cwd /b + plugin /a", () => {
    const a = commandKey({ cwd: "/a", pluginDirs: ["/b"] });
    const b = commandKey({ cwd: "/b", pluginDirs: ["/a"] });
    expect(a).not.toBe(b);
    expect(commandKey({ cwd: "/a", pluginDirs: ["/c", "/b"] })).toBe(commandKey({ cwd: "/a", pluginDirs: ["/b", "/c"] }));
  });
});

describe("a chat without a list of its own and the folder memory (E-6)", () => {
  // @covers FR-01.86
  it("two siblings attached before either has sent: the first learns the list, the second gets it on its next snapshot", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
    const second = mgr.attach("t2", () => undefined).session;
    mgr.attach("t1", () => undefined);
    const snap = (): ChatServerFrame | undefined => { let first: ChatServerFrame | undefined; second.subscribe((f) => { first ??= f; })(); return first; };
    expect(snap()).not.toHaveProperty("commands");
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!);
    await tick();
    expect((snap() as { commands?: { name: string }[] }).commands?.map((c) => c.name)).toEqual(["context", "my-skill"]);
  });

  // @covers FR-01.86
  it("two tabs on one task get one commands frame when the folder learns a list, a third tab's snapshot carries it, and a read of the snapshot changes nothing", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
    const a: ChatServerFrame[] = [];
    const b: ChatServerFrame[] = [];
    const c: ChatServerFrame[] = [];
    const session = mgr.attach("t2", (f) => a.push(f)).session;
    mgr.attach("t2", (f) => b.push(f));
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!);
    await tick();
    expect(session.snapshot()).not.toHaveProperty("commands"); // a read has no side effect
    mgr.attach("t2", (f) => c.push(f));
    expect(framesOf(a)).toHaveLength(1);
    expect(framesOf(b)).toHaveLength(1);
    expect(framesOf(c)).toHaveLength(0);
    expect((c[0] as { commands?: unknown[] }).commands).toHaveLength(2);
  });

  // @covers FR-01.86
  it("a chat with its own valid list, an empty one included, keeps it", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
    const second = mgr.attach("t2", () => undefined).session;
    mgr.attach("t1", () => undefined);
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    const own = h.children[0]!;
    own.line({ type: "control_response", response: { subtype: "success", request_id: initId(own), response: { commands: [] } } });
    await tick();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[1]!);
    await tick();
    let first: ChatServerFrame | undefined;
    second.subscribe((f) => { first ??= f; })();
    expect(first).not.toHaveProperty("commands");
  });
});

describe("the start line's terminal-only names (AC-5)", () => {
  const TERMINAL = ["color", "focus", "reload-plugins", "logout", "login", "exit"];
  const answerSet = () => readCommands({ commands: [...TERMINAL.map((n) => ({ name: n, description: "x" })), { name: "keep-me", description: "y" }] })!;
  const startLine = initLine({ terminal_slash_commands: [...TERMINAL, "has space", 7, "x".repeat(200)] });

  // @covers FR-01.86
  it("names the start line lists as terminal-only are dropped, whichever of the answer and the start line comes first", () => {
    const sess = () => { const s = new ChatSession("t1"); s.boundSessionId = TASK_UUID; return s; };
    const frames: ChatServerFrame[] = [];
    const a = sess();
    a.subscribe((f) => frames.push(f));
    a.cmds.set(answerSet(), true);
    expect(a.snapshot()).toHaveProperty("commands");
    expect(((a.snapshot() as { commands: { name: string }[] }).commands).map((c) => c.name)).toContain("logout"); // without the start line nothing says they are terminal-only
    a.feed(parseCliLine(JSON.stringify(startLine)));
    expect(((a.snapshot() as { commands: { name: string }[] }).commands).map((c) => c.name)).toEqual(["keep-me"]);
    expect(framesOf(frames)).toHaveLength(2); // the list, then the same list without them
    const b = sess();
    b.feed(parseCliLine(JSON.stringify(startLine)));
    b.cmds.set(answerSet(), true);
    expect(((b.snapshot() as { commands: { name: string }[] }).commands).map((c) => c.name)).toEqual(["keep-me"]);
  });

  // @covers FR-01.86
  it("reads at most 100 well-formed names", () => {
    const many = Array.from({ length: 150 }, (_, i) => `cmd${i}`);
    expect(readTerminalNames([...many, "bad name", 3])).toHaveLength(100);
    expect(readTerminalNames("x")).toEqual([]);
  });
});

describe("the folder memory and terminal-only names (AC-5)", () => {
  // @covers FR-01.86
  it("a sibling that adopts the folder's list does not offer a name the first chat dropped as terminal-only, whichever came first", async () => {
    for (const startLineFirst of [false, true]) {
      const h = harness();
      const mgr = new ChatManager(h.deps);
      const first = mgr.attach("t1", () => undefined).session;
      await sendAs(mgr, "t1", { type: "send", text: "hello" });
      const child = h.children[0]!;
      const start = () => child.line(initLine({ terminal_slash_commands: ["color"] }));
      const respond = () => child.line({ type: "control_response", response: { subtype: "success", request_id: initId(child), response: { commands: [...COMMANDS, { name: "color", description: "terminal only" }] } } });
      if (startLineFirst) { start(); respond(); } else { respond(); start(); }
      await tick();
      expect((first.snapshot() as { commands?: { name: string }[] }).commands?.map((c) => c.name)).not.toContain("color");
      h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
      let snap: ChatServerFrame | undefined;
      mgr.attach("t2", (f) => { snap ??= f; });
      const names = (snap as { commands?: { name: string }[] } | undefined)?.commands?.map((c) => c.name);
      expect(names).toEqual(["context", "my-skill"]);
    }
  });
});
