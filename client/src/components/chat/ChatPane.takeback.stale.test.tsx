/*
 * A hand-back that must not reach the field any more, and a Restore answered "busy" (FR-01.86). The rest of Edit and
 * Remove is in ChatPane.takeback.test.tsx.
 */
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { applyFrames, INITIAL_CHAT_STATE, type ChatTakeBackReply } from "./chatReducer";
import { input, meta, rerenderPane, resetPane, sent, setSock, sock, state, type, up, view } from "./chatPaneWaiting.harness";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

type User = Extract<ChatItem, { kind: "user" }>;
const msg = (over: Partial<User> = {}): User => ({ kind: "user", id: "u1", text: "second thought", ts: 0, queued: true, ...over });
const running = meta("running");
const reply = (over: Partial<ChatTakeBackReply> = {}): ChatTakeBackReply => ({ id: "u1", result: "taken", nonce: 1, ...over });
const hand = (text: string) => ({ text, images: [], missingImages: 0 });
const show = (items: ChatItem[], takeBacks: ChatTakeBackReply[] = [], m = running) => up(items, m, { takeBacks });
const update = (items: ChatItem[], takeBacks: ChatTakeBackReply[] = [], m = running) => { show(items, takeBacks, m); rerenderPane(); };
const open = (items: ChatItem[], m = running) => { show(items, [], m); view(); };
const frames = () => sent.filter((f) => f.type === "take_back_done");
const q = (id: string) => screen.queryByTestId(id);

beforeEach(resetPane);

describe("a held hand-back that is no longer wanted", () => {
  /** A hand-back held back by a pending send; returns what confirms that send. */
  const held = () => {
    open([msg()]);
    type("in flight");
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = (sent.at(-1) as { clientId: string }).clientId;
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("later") })]);
    return msg({ id: "u2", text: "in flight", clientId });
  };

  // @covers FR-01.86
  it("is dropped when this page removes the message meanwhile", () => {
    const confirmed = held();
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("later") }), reply({ nonce: 2 })]);
    update([msg({ takenBack: "kept" }), confirmed], [reply({ handback: hand("later") }), reply({ nonce: 2 })]);
    expect(input().value).toBe("");
    expect(frames()).toEqual([]);
  });

  // @covers FR-01.86
  it("is dropped when another page removes the message meanwhile", () => {
    const confirmed = held();
    update([msg({ takenBack: "hidden", text: "" })], [reply({ handback: hand("later") })]);
    update([msg({ takenBack: "hidden", text: "" }), confirmed], [reply({ handback: hand("later") })]);
    expect(input().value).toBe("");
    expect(frames()).toEqual([]);
  });

  // @covers FR-01.86
  it("is not stored when its reply arrives together with the closed connection", () => {
    open([msg()]);
    setSock({ connection: "disconnected", state: state([msg({ takenBack: "kept" })], running, { ready: false, takeBacks: [reply({ handback: hand("later") })] }) });
    rerenderPane();
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("later") })]);
    expect(input().value).toBe("");
    expect(frames()).toEqual([]);
  });
});

describe("Restore answered busy", () => {
  // @covers FR-01.86
  it("says under the bubble that another page is restoring it, until the turn ends", () => {
    open([msg({ queued: false, takenBack: "kept" })]);
    fireEvent.click(screen.getByTestId("chat-restore"));
    update([msg({ queued: false, takenBack: "kept" })], [reply({ result: "busy" })]);
    expect(screen.getByTestId("chat-take-back-note")).toHaveTextContent("This message is being restored");
    up([msg({ queued: false, takenBack: "kept" })], meta("idle"), { takeBacks: [reply({ result: "busy" })], turnsEnded: 1 });
    rerenderPane();
    expect(q("chat-take-back-note")).toBeNull();
  });

  // @covers FR-01.86
  it("says nothing of the kind under a message that still waits", () => {
    open([msg()]);
    update([msg()], [reply({ result: "busy" })]);
    expect(q("chat-take-back-note")).toBeNull();
  });
});

describe("the message turns out to have run after all", () => {
  // @covers FR-01.86
  it("leaves the field alone and says Claude has already started on it", () => {
    open([msg()]);
    update([msg({ queued: false, takenBack: "kept" })], [reply({ handback: hand("second thought") })]);
    update([msg({ queued: false })], [reply({ handback: hand("second thought") }), reply({ nonce: 2, result: "already_started" })]);
    expect(input().value).toBe("second thought");
    expect(screen.getByTestId("chat-take-back-note")).toHaveTextContent("Claude has already started on this message");
    expect(q("chat-not-sent")).toBeNull();
  });

  // @covers FR-01.86
  it("drops a hand-back still held behind a pending send", () => {
    open([msg()]);
    type("in flight");
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = (sent.at(-1) as { clientId: string }).clientId;
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("later") })]);
    const both = [reply({ handback: hand("later") }), reply({ nonce: 2, result: "already_started" })];
    update([msg({ queued: false })], both);
    update([msg({ queued: false }), msg({ id: "u2", text: "in flight", clientId })], both);
    expect(input().value).toBe("");
    expect(frames()).toEqual([]);
  });

  // @covers FR-01.86
  it("turns the item back into an ordinary one: \"none\" removes the mark", () => {
    const items = [msg({ queued: false, takenBack: "kept" })];
    const s = applyFrames(INITIAL_CHAT_STATE, [{ type: "snapshot", seq: 1, meta: running, items }, { type: "item_updated", seq: 2, id: "u1", kind: "user", patch: { takenBack: "none" } }]);
    expect(s.items[0]).not.toHaveProperty("takenBack");
  });
});
