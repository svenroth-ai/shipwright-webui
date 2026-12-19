/*
 * chatReducer.test — the frame fold, replayed against frames recorded from the real server session
 * (FR-01.86, E-5, AC-9). The fixture is written by server/src/chat/chat-frames-record.test.ts.
 */
import { describe, expect, it } from "vitest";

import type { ChatItem, ChatMeta, ChatServerFrame } from "../../types/chatWire";
import fixture from "./__fixtures__/chat-frames.json";
import { applyFrame, applyFrames, INITIAL_CHAT_STATE, socketOpened } from "./chatReducer";

const frames = fixture.frames as unknown as ChatServerFrame[];
const meta = (over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const user = (id: string): ChatItem => ({ kind: "user", id, text: id, ts: 0 });

describe("round trip with the server's recorded frames", () => {
  // @covers FR-01.86
  it("every frame applied in order ends in the server's own snapshot", () => {
    const final = frames.at(-1) as Extract<ChatServerFrame, { type: "snapshot" }>;
    const state = applyFrames(INITIAL_CHAT_STATE, frames.slice(0, -1));
    expect(state.items).toEqual(final.items);
    expect(state.meta).toEqual(final.meta);
    expect(state.seq).toBe(final.seq);
    expect(state.turnsEnded).toBe(4);
  });

  // @covers FR-01.86
  it("the recording covers text, tool, permission, question and plan items", () => {
    const kinds = new Set((frames.at(-1) as Extract<ChatServerFrame, { type: "snapshot" }>).items.map((i) => i.kind));
    for (const k of ["user", "assistant_text", "tool", "permission", "question", "plan"]) expect(kinds.has(k as ChatItem["kind"])).toBe(true);
  });
});

describe("sequence handling (E-5)", () => {
  // @covers FR-01.86
  it("frames before the first snapshot are ignored and nothing is ready", () => {
    const s = applyFrame(INITIAL_CHAT_STATE, { type: "item_added", seq: 1, item: user("a") });
    expect(s.items).toEqual([]);
    expect(s.ready).toBe(false);
  });

  // @covers FR-01.86
  it("a duplicate or older seq is dropped", () => {
    let s = applyFrame(INITIAL_CHAT_STATE, { type: "snapshot", seq: 5, meta: meta(), items: [] });
    s = applyFrame(s, { type: "item_added", seq: 6, item: user("a") });
    s = applyFrame(s, { type: "item_added", seq: 6, item: user("b") });
    s = applyFrame(s, { type: "item_added", seq: 4, item: user("c") });
    expect(s.items.map((i) => i.id)).toEqual(["a"]);
  });

  // @covers FR-01.86
  it("state at 40, a reconnect's snapshot at 0, then an item at 1: both are applied", () => {
    let s = applyFrame(INITIAL_CHAT_STATE, { type: "snapshot", seq: 40, meta: meta(), items: [user("old")] });
    s = socketOpened(s);
    expect(s.ready).toBe(false);
    s = applyFrame(s, { type: "snapshot", seq: 0, meta: meta(), items: [user("fresh")] });
    expect(s.ready).toBe(true);
    s = applyFrame(s, { type: "item_added", seq: 1, item: user("next") });
    expect(s.items.map((i) => i.id)).toEqual(["fresh", "next"]);
  });

  // @covers FR-01.86
  it("a pong changes nothing and an error is kept with a fresh nonce", () => {
    const s0 = applyFrame(INITIAL_CHAT_STATE, { type: "snapshot", seq: 0, meta: meta(), items: [] });
    expect(applyFrame(s0, { type: "pong" })).toBe(s0);
    const s1 = applyFrame(applyFrame(s0, { type: "error", code: "already_decided", message: "x" }), { type: "error", code: "already_decided", message: "x" });
    expect(s1.lastError?.nonce).toBe(2);
  });
});
