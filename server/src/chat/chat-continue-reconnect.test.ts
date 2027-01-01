/*
 * chat-continue-reconnect.test.ts — after a restart a chat whose turn was running continues by itself, once, with one fixed
 * message (FR-01.86, continue after a restart): the decision table of Remote Control, the gates, the per-chat bound and the
 * user's own message.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { after, answerInitialize, captureLog, finishStarted as finish, onDisk, pause, server, uuidOf, world } from "./chat-reconnect-test-deps.js";
import { sendAs, type Harness } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

/** The server before the restart: each chat had a turn that is still running (`true`) or has finished (`false`). */
async function before(h: Harness, at: string, chats: Record<string, boolean>, opts: { setting?: boolean; choice?: boolean } = {}) {
  const s = server(h, at, opts.setting ?? false);
  let i = 0;
  for (const [id, runs] of Object.entries(chats)) {
    await s.say(id);
    const child = h.children[i++]!;
    const uuid = h.tasks.get(id)!.sessionUuid;
    child.line(initLine({ session_id: uuid }));
    if (!runs) child.line(resultLine());
    if (opts.choice !== undefined) s.mgr.remote.set(id, opts.choice);
    await pause();
  }
  await s.stop();
  return h.children.length;
}

const texts = (h: Harness, i: number) => h.children[i]!.sent.flatMap((m) => (m.type === "user" ? [JSON.stringify(m)] : []));
const continues = (h: Harness, i: number) => texts(h, i).filter((t) => t.includes(CONTINUE_TEXT.slice(0, 40)));
const itemsOf = (s: ReturnType<typeof after>, id: string) => s.mgr.sessionOf(id)!.items.filter((i) => i.kind === "user");

describe("a chat whose turn was running", () => {
  it.each([["off", false], ["on", true]])("continues with exactly one message with Remote Control %s", async (_n, setting) => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true }, { setting });
    const s = after(h, at, setting);
    await finish(h, n, s.run());
    expect(h.calls[n]!.argv).toContain("--resume");
    expect(texts(h, n)).toHaveLength(1);
    expect(continues(h, n)).toHaveLength(1);
    expect(itemsOf(s, "t1").at(-1)).toMatchObject({ text: CONTINUE_TEXT, continued: true });
    expect(log.of("chat continued after restart")).toEqual([expect.objectContaining({ taskId: "t1" })]);
    expect(log.of("chat continued after restart")[0]).not.toHaveProperty("text");
    await s.record.flush();
    expect(onDisk(at).chats.t1).toMatchObject({ continuedAt: [expect.any(Number)] });
    expect(onDisk(at).chats.t1!.turn).toBe(true); // the continued turn is a running turn like any other
  });

  it("does not start a chat with Remote Control off whose turn had finished", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: false });
    await finish(h, n, after(h, at).run());
    expect(h.children).toHaveLength(n);
  });

  it("starts a chat with Remote Control on whose turn had finished, without a message", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: false }, { setting: true });
    await finish(h, n, after(h, at, true).run());
    expect(h.children).toHaveLength(n + 1);
    expect(texts(h, n)).toEqual([]);
  });

  it("does not start a chat without a turn whose Remote Control is switched off while it waits", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: false }, { setting: true });
    let s!: ReturnType<typeof after>;
    s = after(h, at, true, { sleep: async () => { s.mgr.remote.set("t1", false); h.state.clock += 60_000; } });
    h.state.sessionMtime = h.state.clock;
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n);
  });

  it("waits for a live earlier process and continues once it is gone", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    let asked = 0;
    await finish(h, n, after(h, at, false, { sessionHolder: async () => (++asked < 3 ? { pid: 1 } as never : null), sleep: async () => undefined }).run());
    expect(continues(h, n)).toHaveLength(1);
    expect(asked).toBeGreaterThanOrEqual(3);
  });

  it("sends nothing and drops the mark when the session stays held", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const s = after(h, at, false, { sessionHolder: async () => ({ pid: 1 }) as never, sleep: async () => undefined });
    await s.run();
    expect(h.children).toHaveLength(n);
    expect(await s.stored()).toEqual([]);
  });

  it("sends nothing when no place is free, and takes the marked chat first", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    await before(h, at, { t1: false, t2: true }, { setting: true });
    h.deps.maxProcesses = 1;
    const n = h.children.length;
    const s = after(h, at, true);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(h.calls[n]!.argv).toContain(h.tasks.get("t2")!.sessionUuid);
    expect(continues(h, n)).toHaveLength(1);
  });

  it("sends nothing to a chat that was taken to the terminal", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    h.pty.has.add("t1");
    const s = after(h, at);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n);
    expect(await s.stored()).toEqual([]);
  });

  it("sends nothing when the loop guard skips the round, and does not try again at the next start", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true }, { setting: true });
    const state = onDisk(at);
    state.rounds = [h.state.clock - 1000, h.state.clock - 2000, h.state.clock - 3000];
    writeFileSync(at, JSON.stringify(state));
    const s = after(h, at, true);
    await s.run();
    await s.record.flush();
    expect(h.children).toHaveLength(n);
    expect(onDisk(at).chats.t1!.turn ?? false).toBe(false);
  });

  it("is continued at most twice in a row without a finished turn", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    let n = await before(h, at, { t1: true });
    for (const expected of [1, 2]) {
      const s = after(h, at);
      await finish(h, n, s.run());
      expect(continues(h, n)).toHaveLength(1);
      await s.record.flush();
      expect(onDisk(at).chats.t1).toMatchObject({ turn: true });
      expect(onDisk(at).chats.t1!.continuedAt).toHaveLength(expected);
      s.mgr.killAll();
      n = h.children.length;
    }
    const s = after(h, at);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n);
    expect(await s.stored()).toEqual([]);
    expect(log.of("chat not continued after restart").at(-1)).toMatchObject({ reason: "continue_limit" });
  });

  it("keeps the count after a finished turn, also one Claude began by itself", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const s = after(h, at);
    await finish(h, n, s.run());
    h.children[n]!.line(initLine({ session_id: uuidOf(1) }));
    h.children[n]!.line(resultLine());
    await pause();
    await s.record.flush();
    expect(onDisk(at).chats.t1!.continuedAt).toHaveLength(1);
  });

  it("starts the count again with a real message of the user", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const s = after(h, at);
    await finish(h, n, s.run());
    await sendAs(s.mgr, "t1", { type: "send", text: "and this" });
    await s.record.flush();
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toHaveLength(0);
  });

  it("is not continued when the user's message starts the chat first", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const s = after(h, at);
    await sendAs(s.mgr, "t1", { type: "send", text: "me first" });
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(continues(h, n)).toEqual([]);
  });

  it("is not continued when a message joins the start made for the continue", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    let asked = 0;
    const real = h.deps.taskView;
    h.deps.taskView = async () => { if (++asked > 1) await gate; return real(); }; // 1: the look before the start; then inside the start
    const s = after(h, at);
    const run = s.run();
    await vi.waitFor(() => expect(asked).toBeGreaterThan(1), { timeout: 5_000 }); // held inside the start
    expect(s.mgr.isLive("t1")).toBe(true); // the continue's own start is under way, no child yet
    expect(h.children).toHaveLength(n);
    const joining = vi.spyOn(s.mgr as unknown as { ensureProcess: () => Promise<void> }, "ensureProcess");
    const sent = sendAs(s.mgr, "t1", { type: "send", text: "joined" });
    await vi.waitFor(() => expect(joining).toHaveBeenCalled(), { timeout: 5_000 }); // the message waits for that start
    open();
    await sent;
    await finish(h, n, run);
    expect(h.children).toHaveLength(n + 1);
    expect(continues(h, n)).toEqual([]);
    expect(texts(h, n).join()).toContain("joined");
  });

  it("is continued by Connect now, once", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true }, { setting: true });
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    h.state.sessionMtime = h.state.clock;
    const s = after(h, at, true, { sleep: async () => { await gate; h.state.clock += 60_000; } });
    const run = s.run();
    await pause(50);
    h.state.sessionMtime = h.state.clock - 3_600_000;
    await s.mgr.startForRemote("t1");
    expect(continues(h, n)).toHaveLength(1);
    answerInitialize(h, n);
    open();
    await finish(h, n, run);
    expect(h.children).toHaveLength(n + 1);
    expect(continues(h, n)).toHaveLength(1);
  });

  it.each([
    ["the last step ended the turn", [{ type: "user", message: { role: "user", content: "q" } }, { type: "assistant", message: { id: "m", stop_reason: "end_turn", content: [{ type: "text", text: "a" }] } }], 0],
    ["the user stopped it", [{ type: "user", message: { role: "user", content: "q" } }, { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } }], 0],
    ["the user stopped it and Claude still printed", [{ type: "user", message: { role: "user", content: "q" } }, { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } }, { type: "assistant", message: { id: "m", stop_reason: "tool_use", content: [{ type: "tool_use", id: "x", name: "Bash", input: {} }] } }, { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "late" }] } }], 0],
    ["a new turn ran after a stop", [{ type: "user", message: { role: "user", content: "q" } }, { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } }, { type: "user", message: { role: "user", content: "again" } }, { type: "assistant", message: { id: "m", stop_reason: "tool_use", content: [{ type: "tool_use", id: "x", name: "Bash", input: {} }] } }], 1],
    ["a tool call has no result", [{ type: "user", message: { role: "user", content: "q" } }, { type: "assistant", message: { id: "m", stop_reason: "tool_use", content: [{ type: "tool_use", id: "x", name: "Bash", input: {} }] } }], 1],
    ["the message has no answer yet", [{ type: "user", message: { role: "user", content: "q" } }], 1],
  ])("reads the end of the session log first: %s", async (_n, lines, sent) => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const bytes = Buffer.from(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    h.deps.findSession = async () => ({ mtimeMs: h.state.sessionMtime!, sizeBytes: bytes.length, path: "session.jsonl" });
    h.deps.readTail = async (_p, from) => ({ bytes: bytes.subarray(from), size: bytes.length });
    await finish(h, n, after(h, at).run());
    expect(h.children.length - n).toBe(sent);
  });

  it("shows no line when the message cannot be written", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await before(h, at, { t1: true });
    const real = h.deps.spawn;
    h.deps.spawn = (f, a, o) => {
      const child = real(f, a, o);
      const write = child.stdin!.write.bind(child.stdin);
      child.stdin!.write = ((chunk: unknown, ...rest: unknown[]) => { if (String(chunk).includes('"type":"user"')) throw new Error("EPIPE"); return (write as (...x: unknown[]) => boolean)(chunk, ...rest); }) as never;
      return child;
    };
    const s = after(h, at);
    const session = s.mgr.attach("t1", () => undefined).session;
    await finish(h, n, s.run());
    expect(session.items.filter((i) => i.kind === "user" && i.continued && i.takenBack !== "hidden")).toEqual([]);
  });
});
