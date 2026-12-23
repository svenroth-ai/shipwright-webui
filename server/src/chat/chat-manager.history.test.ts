/*
 * chat-manager.history.test.ts — the earlier conversation in the session (FR-01.86): the first snapshot holds it
 * (AC-1), a start waits for the read (AC-6), nothing twice (AC-4), a failed read opens the chat (AC-5, E-11),
 * and the rules of E-4, E-6, E-7, E-8 for the manager and the socket.
 */
import { describe, expect, it, vi } from "vitest";

import type { TailRead } from "../core/session-jsonl-io.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { HISTORY_FAILED_TEXT } from "./chat-history-load.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs, type Harness } from "./chat-test-deps.js";
import { chatWsEvents, MAX_FRAMES_IN_FLIGHT } from "./chat-ws.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const FILE = [
  { type: "user", message: { role: "user", content: "an earlier question" } },
  { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "an earlier answer" }, { type: "tool_use", id: "tu1", name: "Read", input: { file_path: "a.txt" } }] } },
  { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "body", is_error: false }] } },
].map((o) => JSON.stringify(o)).join("\n") + "\n";

/** A harness whose session file exists; `gate` holds the tail read until it opens. */
function withFile(over: { gate?: Promise<void>; timeoutMs?: number; fail?: boolean; file?: () => string } = {}) {
  const h = harness();
  const readTail = vi.fn(async (): Promise<TailRead> => {
    if (over.gate) await over.gate;
    if (over.fail) throw Object.assign(new Error("denied"), { code: "EISDIR" });
    const bytes = Buffer.from(over.file ? over.file() : FILE);
    return { bytes, size: bytes.length };
  });
  h.deps.findSession = async () => ({ mtimeMs: 5, sizeBytes: FILE.length, path: "/x/s.jsonl" });
  h.deps.readTail = readTail;
  if (over.timeoutMs) h.deps.historyTimeoutMs = over.timeoutMs;
  return { h, mgr: new ChatManager(h.deps), readTail };
}

const snapshotItems = (frames: ChatServerFrame[]): ChatItem[] => (frames.find((f) => f.type === "snapshot") as { items: ChatItem[] }).items;
const texts = (items: ChatItem[]) => items.map((i) => ("text" in i ? i.text : i.kind));

describe("the first snapshot holds the earlier conversation (AC-1)", () => {
  // @covers FR-01.86
  it("a page that attaches gets the earlier messages, replies and tool lines in its first frame, and no item_added for them", async () => {
    const { mgr } = withFile();
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(frames[0]?.type).toBe("snapshot");
    expect(snapshotItems(frames).map((i) => i.kind)).toEqual(["user", "assistant_text", "tool"]);
    expect(snapshotItems(frames)[2]).toMatchObject({ status: "done", result: "body" });
    expect(frames.filter((f) => f.type === "item_added")).toHaveLength(0);
  });

  // @covers FR-01.86
  it("the socket serves no snapshot while the file is still being read, and the first one has the history", async () => {
    let open!: () => void;
    const { mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }) });
    const sent: { type: string; items?: unknown[] }[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (t: string) => sent.push(JSON.parse(t)), close: () => undefined };
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws as never);
    await tick();
    expect(sent).toHaveLength(0);
    open();
    await tick();
    expect(sent[0]?.type).toBe("snapshot");
    expect(sent[0]?.items).toHaveLength(3);
    events.onClose?.({} as never, ws as never);
  });

  // @covers FR-01.86
  it("a frame of the client that arrives during the read is handled afterwards, in order", async () => {
    let open!: () => void;
    const { h, mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }) });
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: () => undefined, close: () => undefined };
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws as never);
    events.onMessage?.({ data: JSON.stringify({ type: "send", text: "hi" }) } as never, ws as never);
    await tick();
    expect(h.children).toHaveLength(0);
    open();
    await tick(40);
    expect(h.children).toHaveLength(1);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual(["an earlier question", "an earlier answer", "tool", "hi"]);
    events.onClose?.({} as never, ws as never);
  });

  // @covers FR-01.86
  it("an end that arrives while the file is read is not crowded out by a full queue of sends and acts once the read is over", async () => {
    let open!: () => void;
    const { h, mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }) });
    const sent: { type: string; code?: string }[] = [];
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: (t: string) => sent.push(JSON.parse(t)), close: () => undefined };
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws as never);
    for (let i = 0; i < MAX_FRAMES_IN_FLIGHT; i++) events.onMessage?.({ data: JSON.stringify({ type: "send", text: `m${i}` }) } as never, ws as never);
    events.onMessage?.({ data: JSON.stringify({ type: "end" }) } as never, ws as never);
    await tick();
    expect(sent).toHaveLength(0);
    open();
    await tick(60);
    expect(sent.some((f) => f.type === "error" && f.code === "too_many_frames")).toBe(false);
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
    expect(sent.some((f) => f.type === "status")).toBe(true);
    events.onClose?.({} as never, ws as never);
  });

  // @covers FR-01.86
  it("a socket that closes while the file is read leaves nothing attached, and the unused entry is forgotten", async () => {
    let open!: () => void;
    const { mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }) });
    const ws = { raw: { readyState: 1, bufferedAmount: 0 }, send: () => undefined, close: () => undefined };
    const events = chatWsEvents(mgr, "t1");
    events.onOpen?.({} as never, ws as never);
    events.onClose?.({} as never, ws as never);
    open();
    await tick();
    expect(mgr.sessionOf("t1")).toBeUndefined();
  });
});

describe("what an entry holding only the earlier conversation is (E-4, E-6)", () => {
  // @covers FR-01.86
  it("is forgotten when the last page leaves and no process runs (E-4)", async () => {
    const { mgr } = withFile();
    const off = await mgr.attachWhenReady("t1", () => undefined);
    expect(mgr.sessionOf("t1")?.isEmpty).toBe(true);
    off();
    expect(mgr.sessionOf("t1")).toBeUndefined();
  });

  // @covers FR-01.86
  it("is not new: it has a user message, so the start text of a brand-new conversation does not go in (E-6)", async () => {
    const { mgr } = withFile();
    await mgr.attachWhenReady("t1", () => undefined);
    expect(mgr.sessionOf("t1")?.hasUserMessage).toBe(true);
  });

  // @covers FR-01.86
  it("a session with an earlier conversation that then gets a live item is no longer empty", async () => {
    const { mgr } = withFile();
    const off = await mgr.attachWhenReady("t1", () => undefined);
    mgr.sessionOf("t1")!.addNotice("live");
    expect(mgr.sessionOf("t1")?.isEmpty).toBe(false);
    off();
    expect(mgr.sessionOf("t1")).toBeDefined();
  });
});

describe("one read per session (E-7, E-8)", () => {
  // @covers FR-01.86
  it("two pages that attach at the same moment get the same earlier conversation from one read (E-7)", async () => {
    const { mgr, readTail } = withFile();
    const a: ChatServerFrame[] = [];
    const b: ChatServerFrame[] = [];
    await Promise.all([mgr.attachWhenReady("t1", (f) => a.push(f)), mgr.attachWhenReady("t1", (f) => b.push(f))]);
    expect(readTail).toHaveBeenCalledTimes(1);
    expect(snapshotItems(a)).toEqual(snapshotItems(b));
    expect(snapshotItems(a)).toHaveLength(3);
  });

  // @covers FR-01.86
  it("a session in memory is never read again: a reconnect and a restart of the chat add nothing (E-8)", async () => {
    const { h, mgr, readTail } = withFile();
    const keep = await mgr.attachWhenReady("t1", () => undefined);
    const again: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => again.push(f));
    expect(snapshotItems(again)).toHaveLength(3);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    h.children[0]!.line(initLine());
    h.children[0]!.line({ type: "user", message: { role: "user", content: "hi" }, parent_tool_use_id: null, isReplay: true });
    h.children[0]!.line(resultLine());
    await tick();
    mgr.endTask("t1", "stopped");
    keep();
    expect(readTail).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a new entry after the chat was stopped reads the file again and shows what the first chat wrote", async () => {
    let written = "";
    const { mgr, readTail } = withFile({ file: () => FILE + written });
    const off = await mgr.attachWhenReady("t1", () => undefined);
    written = `${JSON.stringify({ type: "user", message: { role: "user", content: "written by the first chat" } })}\n`;
    mgr.endTask("t1", "stopped");
    off();
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(readTail).toHaveBeenCalledTimes(2);
    expect(texts(snapshotItems(frames))).toEqual(["an earlier question", "an earlier answer", "tool", "written by the first chat"]);
  });
});

describe("a start waits for the read and nothing shows twice (AC-4, AC-6)", () => {
  // @covers FR-01.86
  it("no child exists before the read has finished, and the start goes on after it", async () => {
    let open!: () => void;
    const { h, mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }) });
    const att = mgr.attach("t1", () => undefined);
    const sending = mgr.handle("t1", { type: "send", text: "hi" }, att.session);
    await tick();
    expect(h.children).toHaveLength(0);
    open();
    expect(await sending).toBeNull();
    expect(h.children).toHaveLength(1);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual(["an earlier question", "an earlier answer", "tool", "hi"]); // the read that the start waited for is not dropped
  });

  // @covers FR-01.86
  it("the conversation continues below the earlier one and the new message appears once, the old ones once (AC-4)", async () => {
    const { h, mgr } = withFile();
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    await sendAs(mgr, "t1", { type: "send", text: "a new message" });
    const child = h.children[0]!;
    child.line(initLine());
    child.line({ type: "user", message: { role: "user", content: "a new message" }, parent_tool_use_id: null, isReplay: true });
    child.line({ type: "assistant", message: { id: "m2", role: "assistant", content: [{ type: "text", text: "a new answer" }] } });
    child.line(resultLine());
    await tick();
    const items = mgr.sessionOf("t1")!.items;
    expect(texts(items)).toEqual(["an earlier question", "an earlier answer", "tool", "a new message", "a new answer"]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(items.find((i) => i.kind === "user" && i.text === "a new message")).not.toHaveProperty("queued");
  });
});

describe("a read that fails or is slow does not hold the chat (AC-5, E-11)", () => {
  // @covers FR-01.86
  it("a failed read opens the chat with a warning notice, and sending works", async () => {
    const { h, mgr } = withFile({ fail: true });
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(snapshotItems(frames)).toMatchObject([{ kind: "notice", level: "warn", text: HISTORY_FAILED_TEXT }]);
    expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
    expect(h.children).toHaveLength(1);
  });

  // @covers FR-01.86
  it("a read slower than the limit opens the chat with the same notice", async () => {
    const { mgr } = withFile({ gate: new Promise<void>(() => undefined), timeoutMs: 20 });
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(snapshotItems(frames)).toMatchObject([{ kind: "notice", text: HISTORY_FAILED_TEXT }]);
  });

  // @covers FR-01.86
  it("a result that arrives after the limit never seeds the session", async () => {
    let open!: () => void;
    const { mgr } = withFile({ gate: new Promise<void>((r) => { open = r; }), timeoutMs: 20 });
    await mgr.attachWhenReady("t1", () => undefined);
    open();
    await tick(30);
    expect(texts(mgr.sessionOf("t1")!.items)).toEqual([HISTORY_FAILED_TEXT]);
  });

  // @covers FR-01.86
  it("a task without a session file opens empty, with no notice", async () => {
    const h: Harness = harness();
    const mgr = new ChatManager(h.deps);
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(snapshotItems(frames)).toEqual([]);
  });
});
