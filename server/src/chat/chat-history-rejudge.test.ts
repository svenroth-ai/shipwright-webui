/*
 * chat-history-rejudge.test.ts - a cut off turn whose file was written a moment ago (after a server restart) is judged
 * once more when the busy window is over (FR-01.86). The clock and the timer are the test's own.
 */
import { describe, expect, it } from "vitest";

import { SESSION_BUSY_MS } from "./chat-live-elsewhere.js";
import { HistorySeeder } from "./chat-history-retry.js";
import { MAX_LOOKS } from "./chat-history-rejudge.js";
import { sessionHeldProbe, type HolderProbes } from "./chat-session-holder.js";
import { ChatSession } from "./chat-session.js";
import type { ChatServerFrame } from "./chat-types.js";

const START = 1_000_000;
const body = `${JSON.stringify({ type: "user", message: { content: "still going" } })}\n`;
const settle = () => new Promise<void>((r) => setImmediate(r));

/** `ownPid`: this chat's own child; `probe`: replaces the yes/no `held` with the real holder probe over a fake registry. */
function setup(opts: { ownPid?: number; probe?: HolderProbes; windowBytes?: number; text?: string; hasChild?: () => boolean } = {}) {
  const clock = { now: START };
  const file = { mtimeMs: START - 5_000, sizeBytes: body.length, path: "/x/s.jsonl" };
  const due = new Map<number, { at: number; fn: () => void }>();
  let ids = 0;
  const timers = {
    set: (fn: () => void, ms: number) => { due.set(++ids, { at: clock.now + ms, fn }); return ids; },
    clear: (handle: unknown) => void due.delete(handle as number),
  };
  const held: { value: boolean; onAsk?: () => void } = { value: false };
  const disk = { text: opts.text ?? body };
  file.sizeBytes = disk.text.length;
  const found = { next: async () => ({ ...file }) };
  let failing = 0;
  const failRead = (nth: number) => { failing = nth; };
  const pty = { has: () => false, stoppingSince: () => null, preflight: async () => undefined };
  const sessionHeld = opts.probe ? sessionHeldProbe(pty, opts.probe) : async () => { held.onAsk?.(); return held.value; };
  const deps = { now: () => clock.now, findSession: () => found.next(), sessionHeld, readTail: async (_path: string, from: number) => {
      if (failing > 0 && --failing === 0) throw new Error("read failed");
      return { bytes: Buffer.from(disk.text).subarray(from), size: disk.text.length };
    },
    ...(opts.windowBytes ? { historyWindowBytes: opts.windowBytes } : {}) };
  /** Another line at the end of the file, written just now. */
  const append = (o: unknown) => { disk.text += `${JSON.stringify(o)}\n`; file.sizeBytes = disk.text.length; file.mtimeMs = clock.now; };
  const session = new ChatSession("t1", deps.now);
  const frames: ChatServerFrame[] = [];
  session.subscribe((f) => frames.push(f));
  const seeder = new HistorySeeder(deps, session, "u", () => false, () => null, undefined, timers, () => opts.ownPid, opts.hasChild ?? (() => false));
  const advance = async (to: number) => {
    clock.now = to;
    for (const [id, t] of due) if (t.at <= to) { due.delete(id); t.fn(); }
    await settle();
  };
  const read = async () => { seeder.start(); await seeder.pending; };
  /** Past one more window, so that whatever is armed now is due. */
  const next = () => advance(clock.now + SESSION_BUSY_MS + 1_000);
  return { failRead, file, held, found, append, due, session, frames, seeder, advance, next, read };
}

const AFTER = START - 5_000 + SESSION_BUSY_MS + 1_000; // past the window counted from the file's write
const saidInterrupted = (frames: ChatServerFrame[]) => frames.filter((f) => f.type === "status" && f.meta.interrupted === true);

describe("a cut off turn in a file written a moment ago", () => {
  // @covers FR-01.86
  it("is said to be interrupted once the window is over and nothing was added", async () => {
    const t = setup();
    await t.read();
    expect(t.session.meta().interrupted).toBeUndefined();
    await t.advance(START - 5_000 + SESSION_BUSY_MS - 1); // still inside the window
    expect(t.session.meta().interrupted).toBeUndefined();
    await t.advance(AFTER);
    expect(t.session.meta().interrupted).toBe(true);
    expect(saidInterrupted(t.frames)).toHaveLength(1);
    expect(t.due.size).toBe(0); // judged once
  });

  const texts = (s: ChatSession) => s.items.map((i) => ("text" in i ? i.text : i.kind));
  const reply = (content: unknown[], stop_reason: string | null = null) => ({ type: "assistant", message: { id: "m2", stop_reason, content } });
  const call = reply([{ type: "tool_use", id: "z", name: "Read", input: {} }]);
  const snapshots = (frames: ChatServerFrame[]) => frames.filter((f) => f.type === "snapshot");

  // @covers FR-01.86
  it("shows what was added together with the line, once the grown conversation is quiet", async () => {
    for (const [added, shown] of [[{ type: "user", message: { content: "more" } }, "more"], [call, "tool"]] as const) {
      const t = setup();
      await t.read();
      t.append(added);
      await t.advance(AFTER);
      expect(texts(t.session)).toEqual(["still going", shown]);
      expect(t.session.meta().interrupted).toBeUndefined(); // written a moment ago
      await t.next();
      expect(t.session.meta().interrupted).toBe(true);
      expect(texts(t.session)).toEqual(["still going", shown]);
      expect(t.due.size).toBe(0);
    }
  });

  // @covers FR-01.86
  it("says both in one snapshot when the grown file is already quiet at the look", async () => {
    const t = setup();
    await t.read();
    t.append(call);
    t.file.mtimeMs = START - 4_000; // grown, but long enough ago by the time of the look
    await t.advance(AFTER);
    expect(snapshots(t.frames).at(-1)).toMatchObject({ meta: { interrupted: true }, items: [{ kind: "user" }, { kind: "tool" }] });
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("shows the reply of another Claude that finished the turn, without the line", async () => {
    const t = setup();
    await t.read();
    t.append(reply([{ type: "text", text: "done" }], "end_turn"));
    await t.advance(AFTER);
    expect(texts(t.session)).toEqual(["still going", "done"]);
    expect(saidInterrupted(t.frames)).toHaveLength(0);
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("leaves the seed alone and ends once the chat has a live item or a child", async () => {
    for (const child of [false, true]) {
      const t = setup({ hasChild: () => child });
      await t.read();
      if (!child) t.session.add({ kind: "notice", id: "n-live", text: "a live notice", level: "info" });
      const before = texts(t.session);
      t.append(call);
      await t.advance(AFTER);
      expect(texts(t.session)).toEqual(before);
      expect(saidInterrupted(t.frames)).toHaveLength(0);
      expect(t.due.size).toBe(0);
    }
  });

  // @covers FR-01.86
  it("keeps the shown conversation when reading it again fails, and tries at the next look", async () => {
    const t = setup();
    await t.read();
    t.append(call);
    t.failRead(2); // the look reads, then the history is read again
    await t.advance(AFTER);
    expect(texts(t.session)).toEqual(["still going"]);
    await t.next();
    expect(texts(t.session)).toEqual(["still going", "tool"]);
  });

  // @covers FR-01.86
  it("looks no more than four times at a conversation that keeps growing", async () => {
    const t = setup();
    await t.read();
    t.held.value = true; // a foreign Claude stays on the session: no read of it says anything
    for (let i = 0; i < MAX_LOOKS; i++) {
      expect(t.due.size).toBe(1);
      t.append({ type: "user", message: { content: `more ${i}` } });
      await t.next();
    }
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("is still said when appended notes move the start of a small history window", async () => {
    const early = `${JSON.stringify({ type: "user", message: { content: "an early message" } })}\n`;
    const t = setup({ text: early + body, windowBytes: early.length + body.length + 20 });
    await t.read();
    for (const type of ["mode", "cost-state"]) t.append({ type });
    await t.advance(AFTER);
    expect(t.session.meta().interrupted).toBe(true);
  });

  // @covers FR-01.86
  it("is looked at again while another process holds the session, and said once it is free", async () => {
    for (const heldLooks of [0, 1, 2]) {
      const t = setup();
      t.held.value = true; // a killed server's child is still registered
      await t.read();
      expect(t.due.size).toBe(1);
      for (let i = 0; i < heldLooks; i++) await t.next();
      expect(t.session.meta().interrupted).toBeUndefined();
      t.held.value = false;
      await t.next();
      expect(t.session.meta().interrupted).toBe(true);
      expect(saidInterrupted(t.frames)).toHaveLength(1);
      expect(t.due.size).toBe(0);
    }
  });

  // @covers FR-01.86
  it("arms a look for a quiet file that is held at the read", async () => {
    const t = setup();
    t.file.mtimeMs = START - 2 * SESSION_BUSY_MS;
    t.held.value = true;
    await t.read();
    t.held.value = false;
    await t.next();
    expect(t.session.meta().interrupted).toBe(true);
  });

  // @covers FR-01.86
  it("gives up after the last look and leaves no timer", async () => {
    const t = setup();
    t.held.value = true;
    await t.read();
    for (let i = 0; i < MAX_LOOKS; i++) {
      expect(t.due.size).toBe(1);
      await t.next();
    }
    expect(MAX_LOOKS).toBe(4);
    expect(t.due.size).toBe(0);
    expect(saidInterrupted(t.frames)).toHaveLength(0);
  });

  // @covers FR-01.86
  it("leaves no timer when the entry is dropped in the middle of the series", async () => {
    const t = setup();
    t.held.value = true;
    await t.read();
    await t.next();
    expect(t.due.size).toBe(1);
    t.seeder.stop();
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("asks who holds the session before it reads: a Claude that replies and exits in between is not called interrupted", async () => {
    const t = setup();
    await t.read();
    t.held.onAsk = () => t.append({ type: "assistant", message: { id: "m2", stop_reason: "end_turn", content: [{ type: "text", text: "done" }] } });
    await t.advance(AFTER);
    expect(saidInterrupted(t.frames)).toHaveLength(0);
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("is still said when only the CLI's own notes were added: a resume writes them without a message", async () => {
    const t = setup();
    await t.read();
    for (const type of ["mode", "cost-state", "bridge-session", "api-request-route"]) t.append({ type });
    await t.advance(AFTER);
    expect(t.session.meta().interrupted).toBe(true);
  });

  // @covers FR-01.86
  it("stays unsaid when a turn started before the window was over", async () => {
    for (const start of [(s: ChatSession) => void s.addUserMessage("again"), (s: ChatSession) => { s.setStatus("running"); s.setStatus("idle"); }]) {
      const t = setup();
      await t.read();
      expect(t.due.size).toBe(1);
      start(t.session);
      await t.advance(AFTER);
      expect(t.session.meta().interrupted).toBeUndefined();
      expect(saidInterrupted(t.frames)).toHaveLength(0);
    }
  });

  // @covers FR-01.86
  it("stays silent when a live process holds the session at the second look", async () => {
    const t = setup();
    await t.read();
    t.held.value = true;
    await t.advance(AFTER);
    expect(t.session.meta().interrupted).toBeUndefined();
    expect(saidInterrupted(t.frames)).toHaveLength(0);
  });

  /** A registry that names one live process of pid `pid` on the session. */
  const registered = (pid: () => number | null): HolderProbes => ({
    sessionHolder: async (_uuid, isStale) => { const p = pid(); return p !== null && !(await isStale(p, null)) ? p : null; },
    processStart: async () => null,
    fileStartComparable: false,
  });

  // @covers FR-01.86
  it("is said when the only registered process is this chat's own child", async () => {
    let live: number | null = null;
    const t = setup({ ownPid: 7, probe: registered(() => live) });
    await t.read();
    live = 7; // the reconnect started it after the read
    await t.advance(AFTER);
    expect(t.session.meta().interrupted).toBe(true);
  });

  // @covers FR-01.86
  it("stays silent when another process than the own child holds the session", async () => {
    let live: number | null = null;
    const t = setup({ ownPid: 7, probe: registered(() => live) });
    await t.read();
    live = 8;
    await t.advance(AFTER);
    expect(saidInterrupted(t.frames)).toHaveLength(0);
  });

  // @covers FR-01.86
  it("is said at once for a quiet file when only the own child is registered", async () => {
    const t = setup({ ownPid: 7, probe: registered(() => 7) });
    t.file.mtimeMs = START - 2 * SESSION_BUSY_MS;
    await t.read();
    expect(t.session.meta().interrupted).toBe(true);
    expect(t.due.size).toBe(0);
  });

  // @covers FR-01.86
  it("says nothing when the entry is dropped while the second look is under way", async () => {
    const t = setup();
    await t.read();
    let answer!: () => void;
    t.found.next = () => new Promise((resolve) => { answer = () => resolve({ ...t.file }); });
    await t.advance(AFTER); // the timer fired; the file lookup has not answered
    t.seeder.stop();
    answer();
    await settle();
    expect(saidInterrupted(t.frames)).toHaveLength(0);
  });

  // @covers FR-01.86
  it("leaves no timer behind once the entry is dropped", async () => {
    const t = setup();
    await t.read();
    expect(t.due.size).toBe(1);
    t.seeder.stop();
    expect(t.due.size).toBe(0);
  });
});
