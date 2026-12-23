/*
 * Edit and Remove on a message that waits behind a running turn (FR-01.86): what the page shows by state, where a
 * handed-back text goes, and the quiet lines.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { applyFrames, INITIAL_CHAT_STATE, type ChatTakeBackReply } from "./chatReducer";
import { down, input, meta, rerenderPane, resetPane, sent, setSock, sock, state, type, up, view } from "./chatPaneWaiting.harness";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

type User = Extract<ChatItem, { kind: "user" }>;
const msg = (over: Partial<User> = {}): User => ({ kind: "user", id: "u1", text: "second thought", ts: 0, queued: true, ...over });
const running = meta("running");
const reply = (over: Partial<ChatTakeBackReply> = {}): ChatTakeBackReply => ({ id: "u1", result: "taken", nonce: 1, ...over });
const hand = (text: string, images: string[] = [], missingImages = 0) => ({ text, images, missingImages });
const show = (items: ChatItem[], takeBacks: ChatTakeBackReply[] = [], m = running) => up(items, m, { takeBacks });
const update = (items: ChatItem[], takeBacks: ChatTakeBackReply[] = [], m = running) => { show(items, takeBacks, m); rerenderPane(); };
const open = (items: ChatItem[], m = running) => { show(items, [], m); view(); };
const frames = () => sent.filter((f) => f.type === "take_back" || f.type === "take_back_done");
const q = (id: string) => screen.queryByTestId(id);

beforeEach(resetPane);
afterEach(() => vi.useRealTimers());

describe("which actions a message offers", () => {
  // @covers FR-01.86
  it("offers Edit and Remove on the own waiting message and sends the request", () => {
    open([msg()]);
    fireEvent.click(screen.getByTestId("chat-edit-waiting"));
    update([msg()], [reply({ result: "busy" })]); // both are off until the reply is in
    fireEvent.click(screen.getByTestId("chat-remove-waiting"));
    expect(frames()).toEqual([{ type: "take_back", id: "u1", action: "edit" }, { type: "take_back", id: "u1", action: "remove" }]);
    expect(screen.getByTestId("chat-edit-waiting")).toHaveClass("chat-msg-btn");
  });

  // @covers FR-01.86
  it("offers none on a message from the phone, when Claude Code cannot take messages back, or once it stopped waiting", () => {
    open([msg({ remote: true })]);
    expect(q("chat-edit-waiting")).toBeNull();
    expect(screen.getByTestId("chat-queued")).toBeInTheDocument();
    update([msg()], [], meta("running", { takeBackUnavailable: true }));
    expect(q("chat-edit-waiting")).toBeNull();
    expect(q("chat-remove-waiting")).toBeNull();
    update([msg({ queued: false })]);
    expect(q("chat-remove-waiting")).toBeNull();
  });

  // @covers FR-01.86
  it("disables both while it is being taken back and says after ten seconds that there is no answer yet", () => {
    vi.useFakeTimers();
    open([msg({ takingBack: true })]);
    expect(screen.getByTestId("chat-edit-waiting")).toBeDisabled();
    expect(screen.getByTestId("chat-remove-waiting")).toBeDisabled();
    expect(screen.getByTestId("chat-queued")).toHaveTextContent("Taking it back");
    expect(q("chat-take-back-late")).toBeNull();
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(screen.getByTestId("chat-take-back-late")).toHaveTextContent("Claude Code has not answered yet");
  });

  // @covers FR-01.86
  it("shows a kept message as not sent with Restore and Remove, and a hidden one not at all", () => {
    open([msg({ queued: false, takenBack: "kept" })]);
    expect(screen.getByTestId("chat-not-sent")).toHaveTextContent("Not sent");
    fireEvent.click(screen.getByTestId("chat-restore"));
    expect(frames()).toEqual([{ type: "take_back", id: "u1", action: "edit" }]);
    update([msg({ takenBack: "hidden", text: "" })]);
    expect(q("chat-user")).toBeNull();
  });
});

describe("the handed-back text", () => {
  // @covers FR-01.86
  it("goes into an empty field as it is, is acknowledged, and takes the focus", () => {
    open([msg()]);
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("second thought") })]);
    expect(input().value).toBe("second thought");
    expect(frames()).toEqual([{ type: "take_back_done", id: "u1" }]);
    expect(document.activeElement).toBe(input());
  });

  // @covers FR-01.86
  it("goes before an existing draft, two of one batch in their order", () => {
    open([msg(), msg({ id: "u2", text: "third" })]);
    type("my draft");
    update([msg(), msg({ id: "u2" })], [reply({ handback: hand("one") }), reply({ id: "u2", nonce: 2, handback: hand("two") })]);
    expect(input().value).toBe("one\n\ntwo\n\nmy draft");
    expect(frames()).toEqual([{ type: "take_back_done", id: "u1" }, { type: "take_back_done", id: "u2" }]);
  });

  // @covers FR-01.86
  it("attaches the images again without an upload and sends them with the next message", () => {
    open([msg()]);
    update([msg()], [reply({ handback: hand("look", ["C:/p/img-1700000000000-0123abcd.png"]) })]);
    expect(screen.getByTestId("chat-thumbs").querySelectorAll("img")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent.at(-1)).toMatchObject({ type: "send", text: "look", images: ["C:/p/img-1700000000000-0123abcd.png"] });
  });

  // @covers FR-01.86
  it("keeps ten images at most and names how many were left out, a missing file included", () => {
    open([msg()]);
    const images = Array.from({ length: 12 }, (_, i) => `C:/p/img-17000000000${10 + i}-0123abcd.png`);
    update([msg()], [reply({ handback: hand("many", images, 1) })]);
    expect(screen.getByTestId("chat-thumbs").querySelectorAll("img")).toHaveLength(10);
    expect(screen.getByTestId("chat-take-back-images")).toHaveTextContent("3 images were left out.");
  });

  // @covers FR-01.86
  it("waits while a send is pending, and goes in once that send is confirmed", () => {
    open([msg()]);
    type("in flight");
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = (sent.at(-1) as { clientId: string }).clientId;
    update([msg()], [reply({ handback: hand("later") })]);
    expect(input().value).toBe("in flight");
    expect(frames()).toEqual([]);
    update([msg(), msg({ id: "u2", text: "in flight", clientId })], [reply({ handback: hand("later") })]);
    expect(input().value).toBe("later");
    expect(frames()).toEqual([{ type: "take_back_done", id: "u1" }]);
  });

  // @covers FR-01.86
  it("waits while a send is armed for the reconnect", () => {
    open([msg()]);
    down();
    rerenderPane();
    type("armed one");
    fireEvent.click(screen.getByTestId("chat-send"));
    setSock({ send: () => false, state: state([msg()], running, { takeBacks: [reply({ handback: hand("later") })] }) });
    rerenderPane();
    expect(input().value).toBe("armed one");
    expect(frames()).toEqual([]);
  });

  // @covers FR-01.86
  it("leaves the field alone after Remove", () => {
    open([msg()]);
    type("keep me");
    update([msg({ takenBack: "hidden", text: "" })], [reply()]);
    expect(input().value).toBe("keep me");
    expect(frames()).toEqual([]);
  });
});

describe("the quiet note", () => {
  // @covers FR-01.86
  it("says already started under a waiting bubble and goes when it stops waiting", () => {
    open([msg()]);
    update([msg()], [reply({ result: "already_started" })]);
    expect(screen.getByTestId("chat-take-back-note")).toHaveTextContent("Claude has already started on this message");
    update([msg({ queued: false })], [reply({ result: "already_started" })]);
    expect(q("chat-take-back-note")).toBeNull();
  });

  // @covers FR-01.86
  it("stays until the turn ends when the message had already started as the answer came", () => {
    open([msg()]);
    update([msg({ queued: false })], [reply({ result: "already_started" })]);
    expect(screen.getByTestId("chat-take-back-note")).toBeInTheDocument();
    up([msg({ queued: false })], meta("idle"), { takeBacks: [reply({ result: "already_started" })], turnsEnded: 1 });
    rerenderPane();
    expect(q("chat-take-back-note")).toBeNull();
  });
});

describe("the reply frame", () => {
  // @covers FR-01.86
  it("is queued beside errors, before the sequence check, and survives a new snapshot", () => {
    const snapshot = { type: "snapshot" as const, seq: 5, meta: running, items: [] as ChatItem[] };
    const s = applyFrames(INITIAL_CHAT_STATE, [{ type: "take_back", id: "u1", result: "busy" }, snapshot, { type: "take_back", id: "u2", result: "taken", handback: hand("x") }, snapshot]);
    expect(s.takeBacks.map((r) => [r.id, r.result, r.nonce])).toEqual([["u1", "busy", 1], ["u2", "taken", 2]]);
  });
});

describe("a repeated send of a taken-back message", () => {
  // @covers FR-01.86
  it("says so, keeps the text and uses a new id for the next press", () => {
    open([], meta());
    type("again");
    fireEvent.click(screen.getByTestId("chat-send"));
    const first = (sent.at(-1) as { clientId: string }).clientId;
    up([], meta(), { lastError: { code: "message_taken_back", message: "x", clientId: first, nonce: 1 } });
    rerenderPane();
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("That message was taken back");
    expect(input().value).toBe("again");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect((sent.at(-1) as { clientId: string }).clientId).not.toBe(first);
  });
});

describe("one click, one hand-back", () => {
  // @covers FR-01.86
  it("disables both actions from the click until the reply", () => {
    open([msg()]);
    fireEvent.click(screen.getByTestId("chat-edit-waiting"));
    fireEvent.click(screen.getByTestId("chat-edit-waiting"));
    expect(screen.getByTestId("chat-edit-waiting")).toBeDisabled();
    expect(screen.getByTestId("chat-remove-waiting")).toBeDisabled();
    expect(frames()).toHaveLength(1);
    update([msg()], [reply({ result: "busy" })]);
    expect(screen.getByTestId("chat-edit-waiting")).toBeEnabled();
  });

  // @covers FR-01.86
  it("puts a text into the field once: a second hand-back for the message only acknowledges again", () => {
    open([msg()]);
    update([msg({ takenBack: "kept" })], [reply({ handback: hand("once") })]);
    type("once, edited");
    update([msg({ takenBack: "kept" })], [reply({ nonce: 2, handback: hand("once") })]);
    expect(input().value).toBe("once, edited");
    expect(frames()).toEqual([{ type: "take_back_done", id: "u1" }, { type: "take_back_done", id: "u1" }]);
  });

  // @covers FR-01.86
  it("drops a hand-back it has not applied when the connection goes: the server has released it", () => {
    open([msg()]);
    type("in flight");
    fireEvent.click(screen.getByTestId("chat-send"));
    const clientId = (sent.at(-1) as { clientId: string }).clientId;
    update([msg()], [reply({ handback: hand("later") })]);
    down();
    rerenderPane();
    update([msg(), msg({ id: "u2", text: "in flight", clientId })], [reply({ handback: hand("later") })]);
    expect(input().value).toBe("");
    expect(frames()).toEqual([]);
  });
});

describe("accessibility of the actions", () => {
  // @covers FR-01.86
  it("describes each button by the text of its message", () => {
    open([msg()]);
    for (const id of ["chat-edit-waiting", "chat-remove-waiting"]) expect(screen.getByTestId(id)).toHaveAccessibleDescription("second thought");
  });

  // @covers FR-01.86
  it("moves the focus to the message field after a Remove chosen with the keyboard", () => {
    open([msg()]);
    fireEvent.click(screen.getByTestId("chat-remove-waiting"), { detail: 0 });
    update([msg({ takenBack: "hidden", text: "" })], [reply()]);
    expect(document.activeElement).toBe(input());
  });

  // @covers FR-01.86
  it("leaves the focus alone after a Remove by pointer", () => {
    open([msg()]);
    const before = document.activeElement;
    fireEvent.click(screen.getByTestId("chat-remove-waiting"), { detail: 1 });
    update([msg({ takenBack: "hidden", text: "" })], [reply()]);
    expect(document.activeElement).toBe(before);
  });
});
