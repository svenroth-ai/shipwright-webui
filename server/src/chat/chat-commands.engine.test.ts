/*
 * chat-commands.engine.test.ts — the command list through the manager and session: request, answer,
 * frames, folder memory, the clear refusal, the session-id check (FR-01.86, unit 3b, E-1, E-4..E-8).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { initLine, resultLine, type FakeChatChild } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, makeTask, sendAs } from "./chat-test-deps.js";
import { ChatRefusal, type ChatServerFrame } from "./chat-types.js";

const tick = () => new Promise((r) => setTimeout(r, 15));
const SECRET = { email: "operator@example.invalid", home: "C:\\Users\\operator\\.claude", pid: 424242, org: "Secret Org" };
const COMMANDS = [
  { name: "compact", description: "Summarise", argumentHint: "[focus]", builtin: true },
  { name: "context", description: "Show context", builtin: true },
  { name: "clear", description: "Clear", builtin: true, aliases: ["reset", "new"] },
  { name: "config", description: "Settings", builtin: true },
  { name: "my-skill", description: "A skill", argumentHint: "<what>" },
  { name: "plug:cmd", description: "A plugin command" },
  { name: "local", description: "Project", source: "project" },
];

function initRequestId(child: FakeChatChild): string {
  const req = child.sentAll.find((m) => m.type === "control_request" && (m.request as { subtype: string }).subtype === "initialize");
  return req?.request_id as string;
}
const answer = (child: FakeChatChild, response: unknown, subtype = "success"): void =>
  child.line({ type: "control_response", response: { subtype, request_id: initRequestId(child), response } });

function setup() {
  const h = harness();
  const mgr = new ChatManager(h.deps);
  const frames: ChatServerFrame[] = [];
  mgr.attach("t1", (f) => frames.push(f));
  return { h, mgr, frames };
}
/** t1 has answered with COMMANDS; t2 is a second task in the same folder, not yet attached. */
async function withLearnedList() {
  const { h, mgr } = setup();
  await sendAs(mgr, "t1", { type: "send", text: "hello" });
  answer(h.children[0]!, { commands: COMMANDS });
  await tick();
  h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
  return { h, mgr };
}
const commandFrames = (frames: ChatServerFrame[]) => frames.filter((f): f is Extract<ChatServerFrame, { type: "commands" }> => f.type === "commands");
const namesOf = (f: { commands: { name: string }[] } | undefined): string[] => f?.commands.map((c) => c.name) ?? [];

afterEach(() => vi.restoreAllMocks());

describe("the initialize request (E-1)", () => {
  // @covers FR-01.86
  it("is the first line written to a new process, and the first user message follows without waiting for the answer", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    const all = h.children[0]!.sentAll;
    expect(all[0]).toMatchObject({ type: "control_request", request: { subtype: "initialize" } });
    expect(all[1]).toMatchObject({ type: "user", message: { content: "hello" } });
  });

  // @covers FR-01.86
  it("a valid answer becomes one commands frame with a sequence number; the same answer again sends nothing", async () => {
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    const child = h.children[0]!;
    answer(child, { commands: COMMANDS });
    await tick();
    const [f] = commandFrames(frames);
    expect(commandFrames(frames)).toHaveLength(1);
    expect(namesOf(f)).toEqual(["compact", "context", "local", "my-skill", "plug:cmd"]);
    expect(f?.seq).toBeGreaterThan(0);
    expect(f?.commands.find((c) => c.name === "local")?.kind).toBe("project");
    answer(child, { commands: COMMANDS }); // the request id is spent: a second answer to it is only an echo
    await tick();
    expect(commandFrames(frames)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("the same list again, learned by another chat of the folder, is no change and sends nothing", async () => {
    const { h, mgr } = await withLearnedList();
    const t2: ChatServerFrame[] = [];
    mgr.attach("t2", (f) => t2.push(f));
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    answer(h.children[1]!, { commands: [...COMMANDS].reverse() });
    await tick();
    expect(commandFrames(t2)).toHaveLength(0);
  });

  // @covers FR-01.86
  it("a snapshot carries the current list, a later attach gets it, and a session without one has no field", async () => {
    const { h, mgr, frames } = setup();
    expect(frames[0]).not.toHaveProperty("commands");
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: COMMANDS });
    await tick();
    const second: ChatServerFrame[] = [];
    mgr.attach("t1", (f) => second.push(f));
    expect(namesOf(second[0] as { commands: { name: string }[] })).toContain("my-skill");
  });

  // @covers FR-01.86
  it.each([
    ["an error answer", { commands: COMMANDS }, "error"],
    ["commands that are not an array", { commands: "x" }, "success"],
    ["an answer without commands", {}, "success"],
    ["an answer that is null", null, "success"],
  ])("%s means no list: nothing is sent and a list the session already has stays", async (_label, body, subtype) => {
    const { h, mgr } = await withLearnedList();
    const t2: ChatServerFrame[] = [];
    mgr.attach("t2", (f) => t2.push(f));
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    answer(h.children[1]!, body, subtype);
    await tick();
    expect(commandFrames(t2)).toHaveLength(0);
    expect(namesOf(mgr.sessionOf("t2")!.snapshot() as { commands: { name: string }[] })).toContain("compact");
  });

  // @covers FR-01.86
  it("a fresh session whose answer is bad simply has no list", async () => {
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: "x" });
    await tick();
    expect(commandFrames(frames)).toHaveLength(0);
    expect(mgr.sessionOf("t1")!.snapshot()).not.toHaveProperty("commands");
  });

  // @covers FR-01.86
  it("a valid empty array is authoritative: it replaces the list", async () => {
    const { h, mgr } = await withLearnedList();
    const t2: ChatServerFrame[] = [];
    mgr.attach("t2", (f) => t2.push(f));
    await sendAs(mgr, "t2", { type: "send", text: "hi" });
    answer(h.children[1]!, { commands: [] });
    await tick();
    expect(commandFrames(t2).map((f) => f.commands.length)).toEqual([0]);
    expect(mgr.sessionOf("t2")!.snapshot()).not.toHaveProperty("commands");
  });

  // @covers FR-01.86
  it("nothing else of the answer is stored, forwarded or logged (E-2, E-4)", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: COMMANDS, account: { email: SECRET.email, organization: SECRET.org }, pid: SECRET.pid, home: SECRET.home, models: [{ value: "x" }] });
    await tick();
    const everything = JSON.stringify([frames, mgr.sessionOf("t1")!.snapshot(), mgr.sessionOf("t1")!.meta(), spies.map((s) => s.mock.calls)]);
    for (const s of [SECRET.email, "operator", SECRET.org, "424242", ".claude"]) expect(everything).not.toContain(s);
    expect(spies.flatMap((s) => s.mock.calls).filter((c) => !String(c[0]).includes('"message":"chat process '))).toEqual([]); // the lifecycle line (R-6) is the one thing logged
  });
});

describe("the folder memory (E-6)", () => {
  // @covers FR-01.86
  it("a second task in the same folder has the list before any message, another folder does not", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: COMMANDS });
    await tick();
    h.tasks.set("t2", makeTask({ taskId: "t2", sessionUuid: "22222222-2222-4333-8444-555555555555" }, h.cwd));
    h.tasks.set("t3", makeTask({ taskId: "t3", sessionUuid: "33333333-2222-4333-8444-555555555555" }, `${h.cwd}-other`));
    const same: ChatServerFrame[] = [];
    const other: ChatServerFrame[] = [];
    mgr.attach("t2", (f) => same.push(f));
    mgr.attach("t3", (f) => other.push(f));
    expect(namesOf(same[0] as { commands: { name: string }[] })).toContain("my-skill");
    expect(other[0]).not.toHaveProperty("commands");
    expect(h.children).toHaveLength(1);
  });
});

describe("the clear refusal runs first, on both paths (E-8)", () => {
  // @covers FR-01.86
  it("an idle chat without a process: no spawn, no launch mark, the specific code", async () => {
    const { h, mgr } = setup();
    const err = await sendAs(mgr, "t1", { type: "send", text: "/clear" });
    expect(err).toBeInstanceOf(ChatRefusal);
    expect(err?.code).toBe("session_clear_refused");
    expect(h.children).toHaveLength(0);
    expect(h.launched).toEqual([]);
  });

  // @covers FR-01.86
  it("a running chat: nothing is written to stdin and the code is the specific one, not turn_running", async () => {
    const { h, mgr, frames } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.children[0]!.line(initLine());
    await tick();
    const before = h.children[0]!.written.length;
    for (const text of ["/clear", "  /RESET now", "/new"]) expect((await sendAs(mgr, "t1", { type: "send", text }))?.code).toBe("session_clear_refused");
    expect(h.children[0]!.written).toHaveLength(before);
    expect(frames.filter((f) => f.type === "item_added" && f.item.kind === "user")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("an alias Claude reported for clear is refused too", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: [{ name: "clear", builtin: true, aliases: ["wipe"] }] });
    await tick();
    expect((await sendAs(mgr, "t1", { type: "send", text: "/wipe" }))?.code).toBe("session_clear_refused");
  });

  // @covers FR-01.86
  it("the server-side start refuses it before anything starts: task and session stay untouched", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    await expect(mgr.startFromServer("t1", "/clear")).rejects.toMatchObject({ code: "session_clear_refused" });
    expect(h.children).toHaveLength(0);
    expect(h.launched).toEqual([]);
    expect(mgr.sessionOf("t1")?.isEmpty ?? true).toBe(true);
  });

  // @covers FR-01.86
  it("the session itself refuses it once more (second line)", () => {
    const { mgr } = setup();
    expect(() => mgr.sessionOf("t1")!.addUserMessage("/clear")).toThrow(/detach/);
  });
});

describe("the usage-credits refusal runs first, on the same paths (E-6)", () => {
  // @covers FR-01.86
  it("an idle chat: no spawn, no launch mark, its own code; a running chat: nothing written", async () => {
    const { h, mgr } = setup();
    const err = await sendAs(mgr, "t1", { type: "send", text: "/usage-credits" });
    expect(err?.code).toBe("usage_credits_refused");
    expect(h.children).toHaveLength(0);
    expect(h.launched).toEqual([]);
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.children[0]!.line(initLine());
    await tick();
    const before = h.children[0]!.written.length;
    expect((await sendAs(mgr, "t1", { type: "send", text: "/usage-credits" }))?.code).toBe("usage_credits_refused");
    expect(h.children[0]!.written).toHaveLength(before);
  });

  // @covers FR-01.86
  it("an alias Claude reported is refused; the server-side start and the session refuse it too", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    answer(h.children[0]!, { commands: [{ name: "usage-credits", builtin: true, aliases: ["credits"] }] });
    await tick();
    expect((await sendAs(mgr, "t1", { type: "send", text: "/credits" }))?.code).toBe("usage_credits_refused");
    expect(() => mgr.sessionOf("t1")!.addUserMessage("/usage-credits")).toThrow(/browser window/);
    const fresh = new ChatManager(harness().deps);
    await expect(fresh.startFromServer("t1", "/usage-credits")).rejects.toMatchObject({ code: "usage_credits_refused" });
  });
});

describe("the bound session id (E-7)", () => {
  // @covers FR-01.86
  it("a start line with another session id ends the chat with its own reason and stops the child", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.children[0]!.line(initLine());
    h.children[0]!.line(resultLine());
    await tick();
    h.children[0]!.line(initLine({ session_id: "99999999-2222-4333-8444-555555555555" }));
    await tick();
    const meta = mgr.sessionOf("t1")!.meta();
    expect(meta).toMatchObject({ status: "ended", endedReason: "session_switched" });
    expect(JSON.stringify(mgr.sessionOf("t1")!.items)).toContain("The task keeps its history");
    expect(h.children[0]!.killed).toBe(true);
  });

  // @covers FR-01.86
  it("the bound id itself, and a session with no bound id, continue as before", async () => {
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: "hello" });
    h.children[0]!.line(initLine());
    await tick();
    expect(mgr.sessionOf("t1")!.meta().status).toBe("running");
    const { ChatSession } = await import("./chat-session.js");
    const bare = new ChatSession("x");
    bare.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "anything", capabilities: null });
    expect(bare.meta().status).toBe("running");
  });
});
