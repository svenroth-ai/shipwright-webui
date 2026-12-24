/*
 * chat-continue-refusal.test.ts — a continue that does not reach Claude (FR-01.86): no row is ever published for a write that
 * fails or a process that ends before the CLI confirmed; a refused start, clicked or automatic, was the one attempt; and a chat
 * that cannot be started reads as interrupted until the user's own message resumes it.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { initLine, type FakeChatChild } from "./chat-fake-child.js";
import { after, answerInitialize, captureLog, finishStarted as finish, onDisk, pause, server, world } from "./chat-reconnect-test-deps.js";
import { sendAs, type Harness } from "./chat-test-deps.js";

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });

/** The server before the restart: every listed chat had a turn that is still running. */
async function cutOff(h: Harness, at: string, ids: string[], setting = false) {
  const s = server(h, at, setting);
  let i = 0;
  for (const id of ids) {
    await s.say(id);
    h.children[i++]!.line(initLine({ session_id: h.tasks.get(id)!.sessionUuid }));
    await pause();
  }
  await s.stop();
  return h.children.length;
}

const sentTexts = (h: Harness, from: number) => h.children.slice(from).flatMap((c) => c.sent.filter((m) => m.type === "user").map((m) => JSON.stringify(m)));
const continuesFrom = (h: Harness, from: number) => sentTexts(h, from).filter((t) => t.includes(CONTINUE_TEXT.slice(0, 40)));
const shownLines = (session: { items: readonly { kind: string }[] }) => session.items.filter((i) => i.kind === "user" && (i as { continued?: true }).continued && (i as { takenBack?: string }).takenBack !== "hidden");

/** The session log ends in a tool call without a result. */
function cutLog(h: Harness) {
  const lines = [{ type: "user", message: { role: "user", content: "q" } }, { type: "assistant", message: { id: "m", stop_reason: "tool_use", content: [{ type: "tool_use", id: "x", name: "Bash", input: {} }] } }];
  const bytes = Buffer.from(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  h.deps.findSession = async () => ({ mtimeMs: h.state.sessionMtime!, sizeBytes: bytes.length, path: "session.jsonl" });
  h.deps.readTail = async (_p, from) => ({ bytes: bytes.subarray(from), size: bytes.length });
}

/** Restarts with a child whose stdin does `onUser` with the user line instead of writing it. */
async function continueWith(onUser: (child: FakeChatChild, done: (err?: Error) => void) => void) {
  const { h, at } = world("t1");
  const n = await cutOff(h, at, ["t1"]);
  const real = h.deps.spawn;
  h.deps.spawn = (file, argv, opts) => {
    const child = real(file, argv, opts);
    const fake = h.children.at(-1)!;
    const write = fake.stdin.write.bind(fake.stdin) as (...a: unknown[]) => boolean;
    fake.stdin.write = ((chunk: unknown, done: (err?: Error) => void) => {
      if (!String(chunk).includes('"type":"user"')) return write(chunk, done);
      write(chunk);
      onUser(fake, done);
      return true;
    }) as never;
    return child;
  };
  const s = after(h, at);
  const published: unknown[] = []; // every continue row that ever reached the feed
  const session = s.mgr.attach("t1", (f) => { if (f.type === "item_added" && f.item.kind === "user" && f.item.continued) published.push(f.item); }).session;
  const run = s.run();
  for (let i = 0; i < 100 && h.children.length === n; i++) await pause(10);
  return { h, n, s, session, run, published };
}

describe("a continue message the CLI never confirmed", () => {
  it.each([
    ["the write fails later", (_c: FakeChatChild, done: (err?: Error) => void) => void setTimeout(() => done(new Error("EPIPE")), 20)],
    ["the pipe breaks later", (c: FakeChatChild) => void setTimeout(() => c.stdin.emit("error", new Error("EPIPE")), 20)],
    ["the process ends first", (c: FakeChatChild) => void setTimeout(() => c.emitExit(1), 20)],
  ])("shows no line when %s", async (_n, onUser) => { // @covers FR-01.86
    const { session, run, published } = await continueWith(onUser);
    await run;
    await pause();
    expect(session.isEnded).toBe(true);
    expect(published).toEqual([]);
    expect(shownLines(session)).toEqual([]);
    expect(log.of("chat not continued after restart")).not.toEqual([]);
    expect(JSON.stringify(log.of("chat not continued after restart"))).not.toContain("EPIPE"); // codes only
  });

  it("logs write_failed for a pipe that breaks", async () => { // @covers FR-01.86
    const { run } = await continueWith((c) => void setTimeout(() => c.stdin.emit("error", new Error("EPIPE")), 20));
    await run;
    expect(log.of("chat not continued after restart")).toEqual([{ level: "info", message: "chat not continued after restart", taskId: "t1", reason: "write_failed" }]);
  });

  it("keeps the line once the CLI has replayed the message", async () => { // @covers FR-01.86
    const { h, n, session, run, published } = await continueWith((_c, done) => done());
    const child = h.children[n]!;
    const sent = child.sent.find((m) => m.type === "user") as { uuid: string };
    child.line(initLine({ session_id: h.tasks.get("t1")!.sessionUuid }));
    await pause();
    expect(published).toEqual([]); // written, not yet confirmed: no row
    child.line({ type: "user", message: { role: "user", content: CONTINUE_TEXT }, uuid: sent.uuid, isReplay: true });
    await run;
    await pause();
    child.emitExit(1);
    await pause();
    expect(published).toHaveLength(1);
    expect(shownLines(session)).toHaveLength(1);
  });
});

/** The reconnect waits for a quiet session file while the test clicks "Connect now". */
async function clickWhileWaiting(refuse: (h: Harness) => () => void) {
  const { h, at } = world("t1");
  const n = await cutOff(h, at, ["t1"], true);
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  h.state.sessionMtime = h.state.clock;
  const s = after(h, at, true, { sleep: async () => { await gate; h.state.clock += 60_000; } });
  const run = s.run();
  await pause(50);
  h.state.sessionMtime = h.state.clock - 3_600_000;
  const restore = refuse(h);
  expect(await s.mgr.startForRemote("t1")).toBe(false);
  restore();
  await s.record.flush();
  const afterClick = onDisk(at).chats.t1!;
  open();
  await finish(h, n, run);
  await s.record.flush();
  return { h, at, n, afterClick };
}

describe("a refused Connect now was the one attempt", () => {
  it("refused by a gate: the automatic round sends nothing and nothing is counted", async () => { // @covers FR-01.86
    const { h, at, n, afterClick } = await clickWhileWaiting((h) => { h.pty.has.add("t1"); return () => h.pty.has.delete("t1"); });
    expect(afterClick.turn ?? false).toBe(false);
    expect(h.children).toHaveLength(n + 1); // Remote Control on: it still comes back, at rest
    expect(sentTexts(h, n)).toEqual([]);
    expect(onDisk(at).chats.t1!.continuedAt ?? []).toHaveLength(0);
  });

  it("refused after the continue was counted: the automatic round sends nothing and the count stays 1", async () => { // @covers FR-01.86
    const { h, at, n, afterClick } = await clickWhileWaiting((h) => {
      const real = h.deps.taskView;
      let asked = 0;
      h.deps.taskView = async () => (++asked === 3 ? "terminal" : real()); // the read after the count, directly before the spawn
      return () => { h.deps.taskView = real; };
    });
    expect(afterClick.continuedAt).toHaveLength(1);
    expect(sentTexts(h, n)).toEqual([]);
    expect(onDisk(at).chats.t1!.continuedAt).toHaveLength(1);
  });

  it("sends nothing on a later Connect now after the automatic start was refused", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at, ["t1"], true);
    const s = after(h, at, true);
    const real = h.deps.taskView;
    let asked = 0;
    h.deps.taskView = async () => (++asked === 3 ? "terminal" : real());
    await finish(h, n, s.run());
    await s.mgr.startForRemote("t1");
    answerInitialize(h, n);
    expect(continuesFrom(h, n)).toEqual([]);
  });
});

describe("a chat with a running turn that cannot be started", () => {
  it("is sent nothing when no place is free for it", async () => { // @covers FR-01.86
    const { h, at } = world("t1", "t2");
    const n = await cutOff(h, at, ["t1", "t2"]);
    h.deps.maxProcesses = 1;
    const s = after(h, at);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n + 1);
    expect(continuesFrom(h, n)).toHaveLength(1);
    expect(log.of("chat not reconnected after restart")).toEqual([expect.objectContaining({ reason: "too_many_chats" })]);
    expect(await s.stored()).toHaveLength(1);
  });

  it("is sent nothing after three own ends in a row", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const n = await cutOff(h, at, ["t1"]);
    const state = onDisk(at);
    state.chats.t1!.exits = 3;
    writeFileSync(at, JSON.stringify(state));
    const s = after(h, at);
    await finish(h, n, s.run());
    expect(h.children).toHaveLength(n);
    expect(log.of("chat not reconnected after restart")).toEqual([expect.objectContaining({ reason: "ended_repeatedly" })]);
    expect(await s.stored()).toEqual([]);
  });

  const refused = async () => {
    const { h, at } = world("t1");
    const n = await cutOff(h, at, ["t1"]);
    cutLog(h);
    const s = after(h, at, false, { sessionHolder: async () => ({ pid: 1 }) as never, sleep: async () => undefined });
    await s.run();
    expect(h.children).toHaveLength(n);
    return { h, n, s };
  };

  it("shows its turn as interrupted", async () => { // @covers FR-01.86
    const { s } = await refused();
    const { session } = await s.mgr.attachWhenReady("t1", () => undefined);
    expect(session.meta().interrupted).toBe(true);
    expect(shownLines(session)).toEqual([]);
  });

  it("is resumed by the user's next message without the continue text", async () => { // @covers FR-01.86
    const { h, n, s } = await refused();
    await sendAs(s.mgr, "t1", { type: "send", text: "next" });
    expect(h.calls[n]!.argv).toContain("--resume");
    expect(sentTexts(h, n)).toHaveLength(1);
    expect(sentTexts(h, n)[0]).toContain("next");
    expect(continuesFrom(h, n)).toEqual([]);
  });
});
