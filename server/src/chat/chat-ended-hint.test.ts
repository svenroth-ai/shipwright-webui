/*
 * chat-ended-hint.test.ts - the reason of an end from outside stays on the page (FR-01.86, unit 4c, AC-2): a chat ended to make
 * room or for being idle shows ONE info notice at the end of what its next entry seeds, until a process is spawned for the task.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TailRead } from "../core/session-jsonl-io.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { HISTORY_RETRY_DELAYS_MS } from "./chat-history-retry.js";
import { ENDED_HINT_ID } from "./chat-ended-hint.js";
import { ChatManager } from "./chat-manager.js";
import { harness, makeTask } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

const MADE_ROOM = "This chat was stopped to make room for another one. Send a message to continue.";
const FILE = [
  { type: "user", message: { role: "user", content: "an earlier question" } },
  { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "an earlier answer" }] } },
].map((o) => JSON.stringify(o)).join("\n") + "\n";
const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
afterEach(() => { vi.useRealTimers(); });

function setup(over: { fail?: boolean; noFile?: boolean } = {}) {
  const h = harness();
  (h.deps as { maxProcesses: number }).maxProcesses = 1;
  h.tasks.set("t2", makeTask({ taskId: "t2" }, h.cwd));
  let fail = over.fail ?? false;
  const readTail = vi.fn(async (): Promise<TailRead> => {
    if (fail) throw Object.assign(new Error("denied"), { code: "EISDIR" });
    const bytes = Buffer.from(FILE);
    return { bytes, size: bytes.length };
  });
  if (!over.noFile) h.deps.findSession = async () => ({ mtimeMs: 5, sizeBytes: FILE.length, path: "/x/s.jsonl" });
  h.deps.readTail = readTail;
  return { h, mgr: new ChatManager(h.deps), heal: () => { fail = false; } };
}

/** The chat of `id`, started and resting; its page is gone afterwards unless `keep`. */
async function rest(h: ReturnType<typeof setup>["h"], mgr: ChatManager, id: string, keep = false) {
  const att = await mgr.attachWhenReady(id, () => undefined);
  await mgr.handle(id, { type: "send", text: "hi" }, att.session);
  const child = h.children[h.children.length - 1]!;
  child.line(initLine());
  child.line(resultLine());
  await tick();
  if (!keep) att();
  return child;
}
async function firstSnapshot(mgr: ChatManager, id: string): Promise<{ items: ChatItem[]; detach: () => void }> {
  const frames: ChatServerFrame[] = [];
  const att = await mgr.attachWhenReady(id, (f) => frames.push(f));
  return { items: (frames.find((f) => f.type === "snapshot") as { items: ChatItem[] }).items, detach: att };
}
const kinds = (items: ChatItem[]) => items.map((i) => (i.kind === "notice" ? i.id : i.kind));

// @covers FR-01.86
describe("the notice after an end from outside", () => {
  it("made_room: a page that attaches later gets the earlier conversation and, last, the made-room notice", async () => {
    const { h, mgr } = setup();
    await rest(h, mgr, "t1");
    await rest(h, mgr, "t2"); // makes room: t1 ends
    const snap = await firstSnapshot(mgr, "t1");
    expect(kinds(snap.items)).toEqual(["user", "assistant_text", ENDED_HINT_ID]);
    expect(snap.items.at(-1)).toMatchObject({ kind: "notice", level: "info", text: MADE_ROOM });
    snap.detach();
  });

  it("idle_timeout: the same, with the idle text and the hint to send a message", async () => {
    const { h, mgr } = setup();
    await rest(h, mgr, "t1");
    h.state.clock += 61_000;
    await mgr.sweepIdle();
    const snap = await firstSnapshot(mgr, "t1");
    expect(kinds(snap.items)).toEqual(["user", "assistant_text", ENDED_HINT_ID]);
    expect((snap.items.at(-1) as { text: string }).text).toMatch(/idle for too long.*Send a message to continue/);
    snap.detach();
  });

  it("with no session file the notice is the only item, and an entry holding only it is dropped when its last page leaves", async () => {
    const { mgr } = setup({ noFile: true });
    mgr.endTask("t1", "idle_timeout");
    const snap = await firstSnapshot(mgr, "t1");
    expect(kinds(snap.items)).toEqual([ENDED_HINT_ID]);
    expect(mgr.sessionOf("t1")!.isEmpty).toBe(true); // seeded, never a live item
    snap.detach();
    expect(mgr.sessionOf("t1")).toBeUndefined();
  });

  it("other reasons keep nothing, and a later end for another reason forgets the notice", async () => {
    const { mgr } = setup({ noFile: true });
    for (const reason of ["stopped", "task_closed", "view_switched", "task_taken", "server_shutdown"] as const) {
      mgr.endTask("t1", reason);
      const snap = await firstSnapshot(mgr, "t1");
      expect(kinds(snap.items)).toEqual([]);
      snap.detach();
    }
    mgr.endTask("t1", "made_room");
    mgr.endTask("t1", "stopped");
    const snap = await firstSnapshot(mgr, "t1");
    expect(kinds(snap.items)).toEqual([]);
    snap.detach();
  });

  it("after the next spawn a new entry has no such notice", async () => {
    const { h, mgr } = setup();
    await rest(h, mgr, "t1");
    await rest(h, mgr, "t2"); // t1 made room
    const again = await rest(h, mgr, "t1"); // the conversation continues: a process is spawned for t1 (and t2 makes room in turn)
    again.emitExit(0); // the process just ends: no end reason is noted, so only a kept hint could still show
    await tick();
    const snap = await firstSnapshot(mgr, "t1");
    expect(kinds(snap.items)).not.toContain(ENDED_HINT_ID);
    snap.detach();
  });

  it("a retry that replaces the seed keeps the notice at the end", async () => {
    vi.useFakeTimers();
    const { mgr, heal } = setup({ fail: true });
    mgr.endTask("t1", "made_room");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    const first = frames.find((f) => f.type === "snapshot") as { items: ChatItem[] };
    expect(kinds(first.items)).toEqual(["h-failed", ENDED_HINT_ID]);
    heal();
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]! + 100);
    const snaps = frames.filter((f) => f.type === "snapshot") as { items: ChatItem[] }[];
    expect(kinds(snaps.at(-1)!.items)).toEqual(["user", "assistant_text", ENDED_HINT_ID]);
  });
});
