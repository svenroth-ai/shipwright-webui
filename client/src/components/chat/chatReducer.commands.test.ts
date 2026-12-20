/*
 * chatReducer, the command list (FR-01.86, unit 3b, E-5).
 */
import { describe, expect, it } from "vitest";

import type { ChatCommand, ChatMeta, ChatServerFrame } from "../../types/chatWire";
import fixture from "./__fixtures__/chat-frames.json";
import { applyFrame, applyFrames, INITIAL_CHAT_STATE } from "./chatReducer";

const meta: ChatMeta = { taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0 };
const cmd = (name: string): ChatCommand => ({ name, description: "", argumentHint: "", kind: "skill" });
const snapshot = (seq: number, commands?: ChatCommand[]): ChatServerFrame => ({ type: "snapshot", seq, meta, items: [], ...(commands ? { commands } : {}) });

describe("the command list in the state", () => {
  // @covers FR-01.86
  it("starts empty, a commands frame replaces it, and an older frame is ignored", () => {
    expect(INITIAL_CHAT_STATE.commands).toEqual([]);
    let s = applyFrame(INITIAL_CHAT_STATE, snapshot(5));
    s = applyFrame(s, { type: "commands", seq: 6, commands: [cmd("a"), cmd("b")] });
    expect(s.commands.map((c) => c.name)).toEqual(["a", "b"]);
    s = applyFrame(s, { type: "commands", seq: 6, commands: [cmd("late")] });
    expect(s.commands.map((c) => c.name)).toEqual(["a", "b"]);
    s = applyFrame(s, { type: "commands", seq: 7, commands: [] });
    expect(s.commands).toEqual([]);
  });

  // @covers FR-01.86
  it("every snapshot replaces the list, and a snapshot without one means an empty list", () => {
    let s = applyFrame(INITIAL_CHAT_STATE, snapshot(1, [cmd("a")]));
    expect(s.commands.map((c) => c.name)).toEqual(["a"]);
    s = applyFrame(s, snapshot(1));
    expect(s.commands).toEqual([]);
  });

  // @covers FR-01.86
  it("a commands frame before the first snapshot of a socket is ignored", () => {
    expect(applyFrame(INITIAL_CHAT_STATE, { type: "commands", seq: 1, commands: [cmd("a")] }).commands).toEqual([]);
  });

  // @covers FR-01.86
  it("the server's recorded frames, which now contain a commands frame, end in the server's own list", () => {
    const frames = fixture.frames as unknown as ChatServerFrame[];
    const final = frames.at(-1) as Extract<ChatServerFrame, { type: "snapshot" }>;
    expect(frames.some((f) => f.type === "commands")).toBe(true);
    expect(applyFrames(INITIAL_CHAT_STATE, frames.slice(0, -1)).commands).toEqual(final.commands ?? []);
  });
});
