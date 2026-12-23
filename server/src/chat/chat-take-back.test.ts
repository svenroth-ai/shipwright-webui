/*
 * chat-take-back.test.ts — taking back a message that waits behind a running turn (FR-01.86, T-1..T-13).
 * Through the real frame handler, session and reducer; the CLI lines are invented in the shapes probed on 2.1.357.
 */
import { describe, expect, it } from "vitest";

import { initLine, resultLine, TASK_UUID } from "./chat-fake-child.js";
import { parseClientFrame } from "./chat-frame-parse.js";
import { handleClientFrame, type FrameContext } from "./chat-frames.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import type { ChatClientFrame, ChatItem, ChatServerFrame } from "./chat-types.js";

type Reply = Extract<ChatServerFrame, { type: "take_back" }>;
type User = Extract<ChatItem, { kind: "user" }>;
const life = (uuid: string, state: string) => ({ type: "command_lifecycle", command_uuid: uuid, state });
const replayOf = (uuid: string, text: string) => ({ type: "user", message: { role: "user", content: text }, uuid, isReplay: true });

function setup(over: Partial<FrameContext> = {}) {
  const s = new ChatSession("t1");
  s.boundSessionId = TASK_UUID;
  const written: Record<string, unknown>[] = [];
  const replies: Reply[] = [];
  const ctx: FrameContext = {
    session: s, ensureProcess: async () => undefined, write: (l) => { written.push(JSON.parse(l) as Record<string, unknown>); },
    reply: (f) => replies.push(f), imageOk: () => true, hasProcess: () => true, end: () => undefined, ...over,
  };
  const feed = (...lines: unknown[]) => { for (const l of lines) s.feed(parseCliLine(JSON.stringify(l))); };
  const act = (frame: ChatClientFrame) => handleClientFrame(ctx, frame);
  const users = () => s.items.filter((i): i is User => i.kind === "user");
  /** A message sent behind a running turn: its item and the uuid written with it. */
  const queue = async (text: string, extra: { images?: string[]; clientId?: string } = {}) => {
    if (!s.isRunning) feed(initLine());
    await act({ type: "send", text, ...extra });
    const uuid = written.at(-1)!.uuid as string;
    feed(life(uuid, "queued"));
    return { id: users().at(-1)!.id, uuid };
  };
  const lastRequest = () => written.filter((w) => w.type === "control_request").at(-1) as { request_id: string; request: { subtype: string; message_uuid: string } } | undefined;
  const answer = (response: Record<string, unknown>, subtype = "success", requestId = lastRequest()!.request_id) =>
    feed({ type: "control_response", response: subtype === "success" ? { subtype, request_id: requestId, response } : { subtype, request_id: requestId, ...response } });
  return { s, ctx, written, replies, feed, act, users, queue, lastRequest, answer };
}

describe("the written line and our own uuids (T-1)", () => {
  // @covers FR-01.86
  it("writes a uuid with every user line, and the session id beside it", async () => {
    const t = setup();
    await t.act({ type: "send", text: "hi" });
    expect(t.written[0]).toMatchObject({ type: "user", session_id: TASK_UUID, message: { content: "hi" } });
    expect(t.written[0]!.uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(t.users())).not.toContain(t.written[0]!.uuid as string); // never sent to a page
  });

  // @covers FR-01.86
  it("an own uuid announced and then replayed adds no second item and no remote mark", async () => {
    const t = setup();
    const { uuid } = await t.queue("mine");
    t.feed(life(uuid, "started"), replayOf(uuid, "mine"), resultLine(), life(uuid, "completed"));
    expect(t.users()).toHaveLength(1);
    expect(t.users()[0]).not.toHaveProperty("remote");
    expect(t.users()[0]!.queued).toBe(false);
    expect(t.s.hasUnconfirmedSend()).toBe(false);
  });

  // @covers FR-01.86
  it("`started` ends the waiting state before any replay; a replay with another uuid and the same text confirms nothing", async () => {
    const t = setup();
    const a = await t.queue("same words");
    t.feed(replayOf("foreign-uuid", "same words"));
    expect(t.users()[0]!.queued).toBe(true);
    t.feed(life(a.uuid, "started"));
    expect(t.users()[0]!.queued).toBe(false);
  });
});

describe("the answer of Claude Code (T-2, T-3, T-5)", () => {
  // @covers FR-01.86
  it("Edit: the item is kept, the asker gets text and images, and the acknowledgement hides it and clears its text", async () => {
    const t = setup();
    const { id, uuid } = await t.queue("  change me  ", { images: ["/pastes/img-1.png"] });
    await t.act({ type: "take_back", id, action: "edit" });
    expect(t.lastRequest()).toMatchObject({ request: { subtype: "cancel_async_message", message_uuid: uuid } });
    expect(t.lastRequest()!.request_id).toMatch(/^tb-/);
    expect(t.users()[0]).toMatchObject({ takingBack: true });
    t.feed(life(uuid, "cancelled")); // the CLI announces before it answers
    expect(t.users()[0]!.takenBack).toBeUndefined();
    t.answer({ cancelled: true, message_uuid: uuid });
    expect(t.users()[0]).toMatchObject({ takenBack: "kept", takingBack: false, queued: false, text: "change me" });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "taken", handback: { text: "change me", images: ["/pastes/img-1.png"], missingImages: 0 } }]);
    expect(t.s.hasUnconfirmedSend()).toBe(false); // the ledger forgot it
    await t.act({ type: "take_back_done", id });
    expect(t.users()[0]).toMatchObject({ takenBack: "hidden", text: "", images: [] });
  });

  // @covers FR-01.86
  it("Remove: the item is hidden at once and no text goes back", async () => {
    const t = setup();
    const { id, uuid } = await t.queue("drop me");
    await t.act({ type: "take_back", id, action: "remove" });
    const frames: ChatServerFrame[] = [];
    t.s.subscribe((f) => frames.push(f));
    t.answer({ cancelled: true, message_uuid: uuid });
    expect(frames.flatMap((f) => (f.type === "item_updated" ? [f.patch] : []))).toEqual([expect.objectContaining({ takenBack: "hidden", text: "" })]);
    expect(t.users()[0]).toMatchObject({ takenBack: "hidden", text: "" });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "taken" }]);
  });

  // @covers FR-01.86
  it("cancelled: false changes nothing and says already started", async () => {
    const t = setup();
    const { id } = await t.queue("running by now");
    await t.act({ type: "take_back", id, action: "edit" });
    t.answer({ cancelled: false });
    expect(t.users()[0]).toMatchObject({ text: "running by now", queued: true, takingBack: false });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "already_started" }]);
  });

  // @covers FR-01.86
  it("unsupported_request marks the capability, answers unavailable and writes no second request; a revive resets it", async () => {
    const t = setup();
    const { id } = await t.queue("old cli");
    const frames: ChatServerFrame[] = [];
    t.s.subscribe((f) => frames.push(f));
    await t.act({ type: "take_back", id, action: "remove" });
    t.answer({ error: "Unsupported control request subtype", error_code: "unsupported_request" }, "error");
    expect(t.replies.at(-1)).toMatchObject({ result: "unavailable" });
    expect(t.s.meta().takeBackUnavailable).toBe(true);
    expect(frames.some((f) => f.type === "status" && f.meta.takeBackUnavailable === true)).toBe(true);
    const before = t.written.length;
    await t.act({ type: "take_back", id, action: "remove" });
    expect(t.written).toHaveLength(before);
    expect(t.replies.at(-1)).toMatchObject({ result: "unavailable" });
    t.s.end("process_ended");
    t.s.revive();
    expect(t.s.meta().takeBackUnavailable).toBeUndefined();
  });

  // @covers FR-01.86
  it("any other error is a quiet note only", async () => {
    const t = setup();
    const { id } = await t.queue("x");
    await t.act({ type: "take_back", id, action: "remove" });
    t.answer({ error: "boom" }, "error");
    expect(t.replies).toEqual([{ type: "take_back", id, result: "unavailable" }]);
    expect(t.s.meta().takeBackUnavailable).toBeUndefined();
    expect(t.s.items.filter((i) => i.kind === "notice")).toEqual([]);
  });

  // @covers FR-01.86
  it("a late cancelled: true is honoured (there is no timer)", async () => {
    const t = setup();
    const { id } = await t.queue("slow");
    await t.act({ type: "take_back", id, action: "remove" });
    const requestId = t.lastRequest()!.request_id;
    t.feed(resultLine(), initLine()); // a long while later
    t.answer({ cancelled: true }, "success", requestId);
    expect(t.users()[0]!.takenBack).toBe("hidden");
  });

  // @covers FR-01.86
  it("a confirmation that was only inferred does not beat cancelled: true", async () => {
    const t = setup();
    const first = await t.queue("older");
    const second = await t.queue("newer");
    await t.act({ type: "take_back", id: first.id, action: "remove" });
    t.feed(replayOf(second.uuid, "newer")); // confirms the older one by position
    expect(t.users()[0]!.queued).toBe(false);
    t.answer({ cancelled: true, message_uuid: first.uuid });
    expect(t.users()[0]!.takenBack).toBe("hidden");
  });

  // @covers FR-01.86
  it("a replay or a started line beats a later cancelled: true: a message that runs never vanishes", async () => {
    for (const evidence of [(u: string) => replayOf(u, "runs"), (u: string) => life(u, "started")]) {
      const t = setup();
      const { id, uuid } = await t.queue("runs");
      await t.act({ type: "take_back", id, action: "edit" });
      t.feed(evidence(uuid));
      t.answer({ cancelled: true, message_uuid: uuid });
      expect(t.users()[0]).toMatchObject({ text: "runs", takingBack: false });
      expect(t.users()[0]!.takenBack).toBeUndefined();
      expect(t.replies).toEqual([{ type: "take_back", id, result: "already_started" }]);
    }
  });

  // @covers FR-01.86
  it("a cancel nobody in the chat asked for keeps the message as not sent", async () => {
    const t = setup();
    const { uuid } = await t.queue("cancelled elsewhere");
    t.feed(life(uuid, "cancelled"));
    expect(t.users()[0]).toMatchObject({ takenBack: "kept", queued: false, text: "cancelled elsewhere" });
  });
});

describe("a disconnected asker and two pages (T-3)", () => {
  // @covers FR-01.86
  it("Restore from another page hands the kept text back; Remove hides it", async () => {
    const t = setup({ reply: () => undefined }); // the asker's socket is gone
    const { id } = await t.queue("left behind", { images: ["/pastes/a.png", "/pastes/gone.png"] });
    await t.act({ type: "take_back", id, action: "edit" });
    t.answer({ cancelled: true });
    expect(t.users()[0]).toMatchObject({ takenBack: "kept", text: "left behind" });
    const other: Reply[] = [];
    await handleClientFrame({ ...t.ctx, reply: (f) => other.push(f), imageOk: (p) => !p.endsWith("gone.png") }, { type: "take_back", id, action: "edit" });
    expect(other).toEqual([{ type: "take_back", id, result: "taken", handback: { text: "left behind", images: ["/pastes/a.png"], missingImages: 1 } }]);
    await handleClientFrame({ ...t.ctx, reply: (f) => other.push(f) }, { type: "take_back", id, action: "remove" });
    expect(t.users()[0]!.takenBack).toBe("hidden");
  });

  // @covers FR-01.86
  it("Restore and Remove of a kept message still work after the process ended", async () => {
    const t = setup();
    const { id } = await t.queue("kept over the end");
    await t.act({ type: "take_back", id, action: "edit" });
    t.answer({ cancelled: true });
    t.s.end("process_ended");
    await t.act({ type: "take_back", id, action: "edit" });
    expect(t.replies.at(-1)).toMatchObject({ result: "taken", handback: { text: "kept over the end" } });
  });
});

describe("always one answer (T-10)", () => {
  // @covers FR-01.86
  it("refuses a message that does not wait, one from the phone and an unknown id, writing nothing", async () => {
    const t = setup();
    await t.act({ type: "send", text: "idle send" });
    t.feed(initLine(), life("phone", "queued"), replayOf("phone", "from the phone"));
    const before = t.written.length;
    for (const id of [t.users()[0]!.id, t.users()[1]!.id, "u-unknown"]) await t.act({ type: "take_back", id, action: "edit" });
    expect(t.replies.map((r) => r.result)).toEqual(["already_started", "unavailable", "unavailable"]);
    expect(t.written).toHaveLength(before);
  });

  // @covers FR-01.86
  it("one open request per message: a second is answered busy", async () => {
    const t = setup();
    const { id } = await t.queue("once");
    await t.act({ type: "take_back", id, action: "edit" });
    const before = t.written.length;
    await t.act({ type: "take_back", id, action: "remove" });
    expect(t.written).toHaveLength(before);
    expect(t.replies).toEqual([{ type: "take_back", id, result: "busy" }]);
  });

  // @covers FR-01.86
  it("a line that cannot be written drops the request and tells the asker", async () => {
    let broken = false;
    const t = setup({ write: () => { if (broken) throw new Error("gone"); } });
    t.feed(initLine());
    await t.act({ type: "send", text: "x" });
    broken = true;
    const id = t.users()[0]!.id;
    await t.act({ type: "take_back", id, action: "remove" });
    expect(t.replies).toEqual([{ type: "take_back", id, result: "unavailable" }]);
    expect(t.users()[0]).toMatchObject({ takingBack: false, queued: true });
  });

  // @covers FR-01.86
  it("the process ending first answers the asker and leaves the message", async () => {
    const t = setup();
    const { id } = await t.queue("still here");
    await t.act({ type: "take_back", id, action: "edit" });
    t.s.end("process_ended");
    expect(t.replies).toEqual([{ type: "take_back", id, result: "unavailable" }]);
    expect(t.users()[0]).toMatchObject({ text: "still here", takingBack: false, queued: false });
    expect(t.users()[0]!.takenBack).toBeUndefined();
  });
});

describe("a repeated send of a message that was taken back (T-11)", () => {
  // @covers FR-01.86
  it("is refused with its own code instead of being dropped silently", async () => {
    const t = setup();
    const { id } = await t.queue("again", { clientId: "c-1" });
    await t.act({ type: "take_back", id, action: "remove" });
    t.answer({ cancelled: true });
    await expect(t.act({ type: "send", text: "again", clientId: "c-1" })).rejects.toMatchObject({ code: "message_taken_back" });
    expect(t.users()).toHaveLength(1);
  });
});

describe("the frames", () => {
  // @covers FR-01.86
  it("parses take_back and take_back_done and refuses another shape", () => {
    expect(parseClientFrame('{"type":"take_back","id":"u-1","action":"edit"}')).toEqual({ type: "take_back", id: "u-1", action: "edit" });
    expect(parseClientFrame('{"type":"take_back_done","id":"u-1"}')).toEqual({ type: "take_back_done", id: "u-1" });
    for (const bad of ['{"type":"take_back","id":"u-1","action":"x"}', '{"type":"take_back","action":"edit"}', '{"type":"take_back_done"}']) expect(() => parseClientFrame(bad)).toThrow();
  });
});
