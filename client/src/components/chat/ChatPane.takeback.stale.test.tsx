/*
 * A hand-back that must not reach the field any more, and a Restore answered "busy" (FR-01.86). The rest of Edit and
 * Remove is in ChatPane.takeback.test.tsx.
 */
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import type { ChatTakeBackReply } from "./chatReducer";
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
    expect(screen.getByTestId("chat-take-back-note")).toHaveTextContent("This message is being restored on another page");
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
