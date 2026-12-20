/*
 * chat-history-retry.test.ts — a failed or empty read of the earlier conversation is tried again (FR-01.86, AC-5, AC-6, E-4, E-7, E-8, E-11).
 * Fake timers: no real waiting.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TailRead } from "../core/session-jsonl-io.js";
import { HISTORY_FAILED_TEXT } from "./chat-history-load.js";
import { HISTORY_RETRY_DELAYS_MS, HISTORY_RETRY_LIMIT_MS } from "./chat-history-retry.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

const FILE = `${JSON.stringify({ type: "user", message: { role: "user", content: "an earlier question" } })}\n${JSON.stringify({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "an earlier answer" }] } })}\n`;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** `mode` decides what the next read does: `fail` throws, `ok` reads FILE, `absent` finds no file, `hang` never answers. */
function setup(mode: "fail" | "ok" | "absent" | "hang" = "fail") {
  const h = harness();
  const ctl = { mode, reads: 0, finds: 0, lateMs: 0 };
  h.deps.findSession = async () => (++ctl.finds && ctl.mode === "absent" ? null : { mtimeMs: 1, sizeBytes: FILE.length, path: "/x/s.jsonl" });
  h.deps.readTail = async (): Promise<TailRead> => {
    ctl.reads++;
    if (ctl.mode === "fail") throw Object.assign(new Error("denied"), { code: "EISDIR" });
    if (ctl.mode === "hang") return new Promise<TailRead>(() => undefined);
    if (ctl.lateMs > 0) await new Promise((r) => setTimeout(r, ctl.lateMs));
    const bytes = Buffer.from(FILE);
    return { bytes, size: bytes.length };
  };
  return { h, mgr: new ChatManager(h.deps), ctl };
}
const lastSnapshot = (frames: ChatServerFrame[]): ChatItem[] => (frames.filter((f) => f.type === "snapshot").at(-1) as { items: ChatItem[] }).items;
const snapshots = (frames: ChatServerFrame[]) => frames.filter((f) => f.type === "snapshot").length;
const texts = (items: ChatItem[]) => items.map((i) => ("text" in i ? i.text : i.kind));
const WARNING = [HISTORY_FAILED_TEXT];
const total = HISTORY_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);

describe("a failed read is tried again by itself", () => {
  // @covers FR-01.86
  it("a retry that succeeds replaces the warning and sends a fresh snapshot to an attached page", async () => {
    const { mgr, ctl } = setup("fail");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(texts(lastSnapshot(frames))).toEqual(WARNING);
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]!);
    expect(snapshots(frames)).toBe(2);
    expect(texts(lastSnapshot(frames))).toEqual(["an earlier question", "an earlier answer"]);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual(["an earlier question", "an earlier answer"]);
  });

  // @covers FR-01.86
  it("a retry gets a longer limit than the first read", async () => {
    const { mgr, ctl } = setup("hang");
    const frames: ChatServerFrame[] = [];
    const attached = mgr.attachWhenReady("t1", (f) => frames.push(f));
    await vi.advanceTimersByTimeAsync(3000);
    await attached;
    expect(texts(lastSnapshot(frames))).toEqual(WARNING);
    ctl.mode = "ok";
    ctl.lateMs = 5000; // longer than the first limit, within the retry's
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]! + 5000);
    expect(texts(lastSnapshot(frames))).toEqual(["an earlier question", "an earlier answer"]);
    expect(HISTORY_RETRY_LIMIT_MS).toBeGreaterThan(3000);
  });

  // @covers FR-01.86
  it("a retry after the session got a live item replaces nothing, and reads nothing", async () => {
    const { mgr, ctl } = setup("fail");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    mgr.sessionOf("t1")!.addNotice("something live");
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(total + 1000);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual([...WARNING, "something live"]);
    expect(snapshots(frames)).toBe(1);
    expect(ctl.reads).toBe(1);
  });

  // @covers FR-01.86
  it("the retries stop after the bound and leave the warning, with no further snapshot", async () => {
    const { mgr, ctl } = setup("fail");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    await vi.advanceTimersByTimeAsync(total + 60_000);
    expect(ctl.reads).toBe(1 + HISTORY_RETRY_DELAYS_MS.length);
    expect(snapshots(frames)).toBe(1);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual(WARNING);
  });

  // @covers FR-01.86
  it("the timer of a discarded entry does nothing", async () => {
    const { mgr, ctl } = setup("fail");
    const off = await mgr.attachWhenReady("t1", () => undefined);
    off(); // only the warning is in it: the entry is forgotten (E-4)
    expect(mgr.sessionOf("t1")).toBeUndefined();
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(total + 1000);
    expect(ctl.reads).toBe(1);
    expect(mgr.sessionOf("t1")).toBeUndefined();
  });

  // @covers FR-01.86
  it("once a child was spawned nothing seeds any more and no page reads again", async () => {
    const { h, mgr, ctl } = setup("fail");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    expect(h.children).toHaveLength(1);
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(total + 1000);
    await mgr.attachWhenReady("t1", () => undefined);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual([...WARNING, "hi"]);
    expect(ctl.reads).toBe(1);
  });

  // @covers FR-01.86
  it("a start does not wait for a scheduled retry", async () => {
    const { h, mgr } = setup("fail");
    await mgr.attachWhenReady("t1", () => undefined); // the failure scheduled a retry in 2 s; no timer has advanced
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.children).toHaveLength(1);
  });
});

describe("a page that attaches after a failed or empty read reads once more", () => {
  // @covers FR-01.86
  it("a file that appeared later shows up on the next attach, and the page already attached gets it too (absent)", async () => {
    const { mgr, ctl } = setup("absent");
    const first: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => first.push(f));
    expect(texts(lastSnapshot(first))).toEqual([]);
    ctl.mode = "ok";
    const second: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => second.push(f));
    expect(texts(lastSnapshot(second))).toEqual(["an earlier question", "an earlier answer"]);
    expect(texts(lastSnapshot(first))).toEqual(["an earlier question", "an earlier answer"]);
  });

  // @covers FR-01.86
  it("a failed read is replaced by the fresh read of the next attach, before its snapshot", async () => {
    const { mgr, ctl } = setup("fail");
    await mgr.attachWhenReady("t1", () => undefined);
    ctl.mode = "ok";
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(frames[0]).toMatchObject({ type: "snapshot" });
    expect(texts(lastSnapshot(frames))).toEqual(["an earlier question", "an earlier answer"]);
  });

  // @covers FR-01.86
  it("two pages that attach at once share one fresh read (E-7), and a loaded session is never read again (E-8)", async () => {
    const { mgr, ctl } = setup("absent");
    await mgr.attachWhenReady("t1", () => undefined);
    ctl.mode = "ok";
    await Promise.all([mgr.attachWhenReady("t1", () => undefined), mgr.attachWhenReady("t1", () => undefined)]);
    expect(ctl.reads).toBe(1);
    await mgr.attachWhenReady("t1", () => undefined);
    expect(ctl.reads).toBe(1);
  });
});

describe("a loaded read is final", () => {
  // @covers FR-01.86
  it("a retry timer armed before a page's fresh read loaded reads nothing, and the history stays", async () => {
    const { mgr, ctl } = setup("fail");
    const first: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => first.push(f));
    ctl.mode = "ok";
    await mgr.attachWhenReady("t1", () => undefined); // the fresh read loads
    expect(texts(lastSnapshot(first))).toEqual(["an earlier question", "an earlier answer"]);
    ctl.mode = "fail"; // a read now would fail and replace the history by the warning
    await vi.advanceTimersByTimeAsync(total + 60_000);
    expect(ctl.reads).toBe(2);
    expect(snapshots(first)).toBe(2);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual(["an earlier question", "an earlier answer"]);
  });
});

describe("a retry in flight holds nobody for long", () => {
  // @covers FR-01.86
  it("a send during a held retry starts the child at once, and the late result seeds nothing", async () => {
    const { h, mgr, ctl } = setup("fail");
    await mgr.attachWhenReady("t1", () => undefined);
    ctl.mode = "ok";
    ctl.lateMs = 5000;
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]! + 500); // the retry is in flight
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.children).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual([...WARNING, "hi"]);
  });

  // @covers FR-01.86
  it("a page that attaches during a held retry waits the normal limit, then gets the history by a second snapshot", async () => {
    const { mgr, ctl } = setup("fail");
    await mgr.attachWhenReady("t1", () => undefined);
    ctl.mode = "ok";
    ctl.lateMs = 8000;
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]! + 100); // the retry is in flight, due about 8 s later
    const frames: ChatServerFrame[] = [];
    const attached = mgr.attachWhenReady("t1", (f) => frames.push(f));
    await vi.advanceTimersByTimeAsync(3000);
    await attached;
    expect(snapshots(frames)).toBe(1);
    expect(texts(lastSnapshot(frames))).toEqual(WARNING);
    await vi.advanceTimersByTimeAsync(6000);
    expect(snapshots(frames)).toBe(2);
    expect(texts(lastSnapshot(frames))).toEqual(["an earlier question", "an earlier answer"]);
  });

  // @covers FR-01.86
  it("one listener that throws during a replace does not starve the others, and nothing rejects", async () => {
    const { mgr, ctl } = setup("fail");
    let armed = false;
    await mgr.attachWhenReady("t1", () => { if (armed) throw new Error("dead socket"); });
    const good: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => good.push(f));
    armed = true;
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]!);
    expect(texts(lastSnapshot(good))).toEqual(["an earlier question", "an earlier answer"]);
  });
});

describe("a read that found no file is tried once more by itself", () => {
  // @covers FR-01.86
  it("the timer's read loads a file that was there after all, and the open page gets the history by snapshot", async () => {
    const { mgr, ctl } = setup("absent");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    ctl.mode = "ok";
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_DELAYS_MS[0]!);
    expect(snapshots(frames)).toBe(2);
    expect(texts(lastSnapshot(frames))).toEqual(["an earlier question", "an earlier answer"]);
  });

  // @covers FR-01.86
  it("absent twice means exactly two reads, no snapshot, and nothing scheduled after", async () => {
    const { mgr, ctl } = setup("absent");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    await vi.advanceTimersByTimeAsync(total + 60_000);
    expect(ctl.finds).toBe(2);
    expect(snapshots(frames)).toBe(1);
  });
});
