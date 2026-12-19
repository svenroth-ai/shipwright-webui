/*
 * chat-session.test.ts — the reducer on recorded CLI streams (FR-01.86):
 * stable item ids and incremental updates (AC-3), snapshot == replay of the
 * frames (AC-6), unknown lines (AC-12), caps (E-13), end of the session.
 */
import { describe, expect, it } from "vitest";

import { applyFrame } from "./chat-frame-apply.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import { fixtureEvents } from "./chat-test-fixtures.js";
import { ChatRefusal, type ChatItem, type ChatServerFrame } from "./chat-types.js";

function run(name: string, session = new ChatSession("t1")) {
  const frames: ChatServerFrame[] = [];
  session.subscribe((f) => frames.push(f));
  for (const ev of fixtureEvents(name)) session.feed(ev);
  return { session, frames };
}

describe("chat-session: a text turn (AC-3)", () => {
  it("builds ONE assistant item with a stable id from incremental updates and ends with turn_end carrying usage", () => { // @covers FR-01.86
    const { session, frames } = run("turn-text");
    const added = frames.filter((f) => f.type === "item_added" && f.item.kind === "assistant_text");
    expect(added).toHaveLength(1);
    const id = added[0]?.type === "item_added" ? added[0].item.id : "";
    const updates = frames.filter((f) => f.type === "item_updated" && f.id === id);
    expect(updates.some((f) => f.type === "item_updated" && f.appendText !== undefined), "text arrives as appendText updates").toBe(true);
    expect(session.items.filter((i) => i.kind === "assistant_text")).toHaveLength(1);
    expect(session.getItem(id)).toMatchObject({ kind: "assistant_text", text: "ok", done: true });
    const end = frames.find((f) => f.type === "turn_end");
    expect(end).toMatchObject({ type: "turn_end", ok: true, subtype: "success" });
    expect(end?.type === "turn_end" && end.usage.outputTokens).toBeGreaterThan(0);
  });

  it("is running from init until the result, then idle", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const statuses: string[] = [];
    session.subscribe((f) => f.type === "status" && statuses.push(f.meta.status));
    expect(session.meta().status).toBe("starting");
    for (const ev of fixtureEvents("turn-text")) session.feed(ev);
    expect(statuses).toContain("running");
    expect(session.meta()).toMatchObject({ status: "idle", mode: "default", unknownLines: 0 });
    expect(session.meta().model).toMatch(/haiku/);
  });

  it("pairs a tool use with its result by id and truncates an oversize result with a marker", () => { // @covers FR-01.86
    const { session } = run("permission-allow");
    const tool = session.items.find((i): i is Extract<ChatItem, { kind: "tool" }> => i.kind === "tool");
    expect(tool).toMatchObject({ name: "Write", status: "done" });
    expect(Object.keys(tool?.input ?? {})).toContain("file_path");
    session.add({ kind: "tool", id: "big", name: "Read", input: {}, status: "running" });
    session.setToolResult("big", "é".repeat(100_000), false);
    const big = session.getItem("big");
    expect(big?.kind === "tool" && big.truncated).toBe(true);
    expect(big?.kind === "tool" && Buffer.byteLength(big.result ?? "", "utf8")).toBeLessThan(64 * 1024 + 200);
    expect(big?.kind === "tool" && big.result).toContain("[truncated");
  });

  it("turns the oldest tool bodies into stubs when the session budget is exceeded", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    for (let i = 0; i < 140; i++) {
      session.add({ kind: "tool", id: `t${i}`, name: "Read", input: {}, status: "running" });
      session.setToolResult(`t${i}`, "x".repeat(60 * 1024), false);
    }
    const first = session.getItem("t0");
    const last = session.getItem("t139");
    expect(first?.kind === "tool" && first.result).toContain("[result dropped");
    expect(last?.kind === "tool" && last.result?.length).toBe(60 * 1024);
  });
});

describe("chat-session: snapshot and replay (AC-6)", () => {
  it("a client that connects late gets one snapshot equal to the replay of every frame, naming its sequence", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    let early: ChatItem[] = [];
    session.subscribe((f) => (early = applyFrame(early, f)));
    for (const ev of fixtureEvents("permission-allow")) session.feed(ev);
    const late: ChatServerFrame[] = [];
    session.subscribe((f) => late.push(f));
    expect(late).toHaveLength(1);
    const snap = late[0];
    expect(snap?.type === "snapshot" && snap.seq).toBe(session.currentSeq);
    expect(snap?.type === "snapshot" && snap.items).toEqual(early);
    expect(early.some((i) => i.kind === "permission")).toBe(true);
  });

  it("a snapshot taken while a permission is pending still carries it, and later frames continue the sequence", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const events = fixtureEvents("permission-allow");
    const cut = events.findIndex((e) => e.kind === "permission_request") + 1;
    for (const ev of events.slice(0, cut)) session.feed(ev);
    const frames: ChatServerFrame[] = [];
    session.subscribe((f) => frames.push(f));
    const snap = frames[0];
    expect(snap?.type === "snapshot" && snap.items.some((i) => i.kind === "permission" && i.state === "pending")).toBe(true);
    const seqAtSnap = snap?.type === "snapshot" ? snap.seq : -1;
    for (const ev of events.slice(cut)) session.feed(ev);
    const live = frames.slice(1).filter((f): f is Exclude<ChatServerFrame, { type: "error" }> => f.type !== "error");
    expect(live.length).toBeGreaterThan(0);
    expect(live[0]?.seq).toBe(seqAtSnap + 1);
  });
});

describe("chat-session: unknown input never breaks the stream (AC-12)", () => {
  it("counts unknown lines, keeps a bounded number of diagnostic items and continues", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    for (let i = 0; i < 60; i++) session.feed(parseCliLine(`garbage ${i}`));
    session.feed(parseCliLine('{"type":"from_the_future"}'));
    expect(session.meta().unknownLines).toBe(61);
    expect(session.items.filter((i) => i.kind === "notice")).toHaveLength(20);
    for (const ev of fixtureEvents("turn-text")) session.feed(ev);
    expect(session.meta().status).toBe("idle");
    expect(session.items.some((i) => i.kind === "assistant_text" && i.text === "ok")).toBe(true);
  });
});

describe("chat-session: a message sent mid-turn, interrupt and the end", () => {
  it("marks a message sent while running as queued until the CLI replays it", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    session.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });
    const line = session.addUserMessage("  second  ");
    expect(JSON.parse(line)).toMatchObject({ type: "user", message: { role: "user", content: "second" } });
    expect(session.items.find((i) => i.kind === "user")).toMatchObject({ text: "second", queued: true });
    session.feed({ kind: "user_replay", text: "second", toolResults: [] });
    expect(session.items.find((i) => i.kind === "user")).toMatchObject({ queued: false });
  });

  it("an interrupted turn (error_during_execution) ends the turn, the status is idle and the session is still usable", () => { // @covers FR-01.86
    const { session, frames } = run("interrupt");
    expect(frames.find((f) => f.type === "turn_end")).toMatchObject({ ok: false, subtype: "error_during_execution" });
    expect(session.meta().status).toBe("idle");
    expect(() => session.addUserMessage("again")).not.toThrow();
  });

  it("end() expires what is pending, finishes open items and refuses further input", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const events = fixtureEvents("permission-allow");
    for (const ev of events.slice(0, events.findIndex((e) => e.kind === "permission_request") + 1)) session.feed(ev);
    session.end("process_ended", "The Claude process ended.");
    expect(session.items.find((i) => i.kind === "permission")).toMatchObject({ state: "expired" });
    expect(session.meta()).toMatchObject({ status: "ended", endedReason: "process_ended" });
    expect(() => session.addUserMessage("x")).toThrow(ChatRefusal);
    expect(() => session.interrupt()).toThrow(/session_ended/);
  });

  it("attaches pasted images as [Attached image: path] lines and shows only the file names", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const line = session.addUserMessage("look", ["/pastes/img-1.png"]);
    expect(JSON.parse(line).message.content).toBe("look\n\n[Attached image: /pastes/img-1.png]");
    expect(session.items[0]).toMatchObject({ images: ["img-1.png"] });
  });
});
