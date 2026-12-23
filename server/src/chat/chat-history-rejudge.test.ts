/*
 * chat-history-rejudge.test.ts - a cut off turn whose file was written a moment ago (after a server restart) is judged
 * once more when the busy window is over (FR-01.86). The clock and the timer are the test's own.
 */
import { describe, expect, it } from "vitest";

import { SESSION_BUSY_MS } from "./chat-checks.js";
import { HistorySeeder } from "./chat-history-retry.js";
import { ChatSession } from "./chat-session.js";
import type { ChatServerFrame } from "./chat-types.js";

const START = 1_000_000;
const body = `${JSON.stringify({ type: "user", message: { content: "still going" } })}\n`;
const settle = () => new Promise<void>((r) => setImmediate(r));

function setup() {
  const clock = { now: START };
  const file = { mtimeMs: START - 5_000, sizeBytes: body.length, path: "/x/s.jsonl" };
  const due = new Map<number, { at: number; fn: () => void }>();
  let ids = 0;
  const timers = {
    set: (fn: () => void, ms: number) => { due.set(++ids, { at: clock.now + ms, fn }); return ids; },
    clear: (handle: unknown) => void due.delete(handle as number),
  };
  const held = { value: false };
  const found = { next: async () => ({ ...file }) };
  const deps = { now: () => clock.now, findSession: () => found.next(), sessionHeld: async () => held.value, readTail: async () => ({ bytes: Buffer.from(body), size: body.length }) };
  const session = new ChatSession("t1", deps.now);
  const frames: ChatServerFrame[] = [];
  session.subscribe((f) => frames.push(f));
  const seeder = new HistorySeeder(deps, session, "u", () => false, () => null, undefined, timers);
  const advance = async (to: number) => {
    clock.now = to;
    for (const [id, t] of due) if (t.at <= to) { due.delete(id); t.fn(); }
    await settle();
  };
  const read = async () => { seeder.start(); await seeder.pending; };
  return { file, held, found, due, session, frames, seeder, advance, read };
}

const AFTER = START - 5_000 + SESSION_BUSY_MS + 1_000; // past the window counted from the file's write
const saidInterrupted = (frames: ChatServerFrame[]) => frames.filter((f) => f.type === "status" && f.meta.interrupted === true);

describe("a cut off turn in a file written a moment ago", () => {
  // @covers FR-01.86
  it("is said to be interrupted once the window is over and the file is unchanged", async () => {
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

  // @covers FR-01.86
  it("stays unsaid when the file changed: another Claude is writing it", async () => {
    for (const change of [{ sizeBytes: body.length + 10 }, { mtimeMs: START }]) {
      const t = setup();
      await t.read();
      Object.assign(t.file, change);
      await t.advance(AFTER);
      expect(t.session.meta().interrupted).toBeUndefined();
      expect(saidInterrupted(t.frames)).toHaveLength(0);
    }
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
