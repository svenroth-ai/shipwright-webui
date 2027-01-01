import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { SW_UNAVAILABLE_TEXT, swChatItems } from "./swChatItems";

const prompt = (id: string, text: string): ChatItem => ({ kind: "user", id, text: `Do the step.\n\n${text}`, ts: 1 });
const reply = (id: string, text: string): ChatItem => ({ kind: "assistant_text", id, text, done: true });
const sent = (id: string, text: string, queued = false): ChatItem => ({ kind: "user", id: `sw-message-${id}`, text, ts: 2, queued });
const ids = (list: ChatItem[]) => list.map((i) => i.id);

describe("what the chat of a 2.0 change shows as the operator's", () => {
  it("puts a sent bubble the turn output names at its prompt, once, and leaves a waiting one at the end", () => {
    const items = [sent("a", "blue"), sent("b", "blue", true), prompt("h-1", "blue"), reply("r-1", "ok")];
    const [shown] = swChatItems([items], [{ number: 1, messageId: "a", text: "blue" }]);
    expect(ids(shown!)).toEqual(["sw-message-b", "sw-message-a", "r-1"]);
  });

  it("drops none: else at the end of the step it was answered in, else at the end before what waits", () => {
    const items = [prompt("h-1", "x"), reply("r-1", "Done, blue it is."), prompt("h-2", "y"), reply("r-2", "ok"), sent("w", "later", true)];
    const [shown] = swChatItems([items], [{ number: 1, messageId: "a", reply: "Done, blue it is." }, { number: 2, messageId: "b", text: "nowhere" }]);
    expect(ids(shown!)).toEqual(["r-1", "sw-message-a", "r-2", "sw-message-b", "sw-message-w"]);
    expect(shown![1]).toMatchObject({ text: SW_UNAVAILABLE_TEXT });
  });

  it("keeps the sent bubble's text where the turn output names it without one", () => {
    const [shown] = swChatItems([[sent("a", "what I wrote"), reply("r-1", "ok")]], [{ number: 1, messageId: "a" }]);
    expect(shown!.map((i) => (i.kind === "user" ? i.text : i.id))).toEqual(["r-1", "what I wrote"]);
  });

  it("reads older pages and the current items as one", () => {
    const lists = swChatItems([[prompt("h-1", "old words"), reply("r-1", "ok")], [prompt("h-2", "new words")]], [{ number: 1, text: "old words" }, { number: 2, text: "new words" }]);
    expect(lists.map(ids)).toEqual([["sw-entry-1", "r-1"], ["sw-entry-2"]]);
  });
});

describe("what the core says waits", () => {
  const id = "sw-message-a";
  const userTexts = (list: ChatItem[]) => list.flatMap((i) => (i.kind === "user" ? [i.text] : []));

  it("stands last in the core's order, marked, also with nothing sent from here (after a restart)", () => {
    const [shown] = swChatItems([[reply("r-1", "ok")]], [], [{ messageId: "a", time: 5, text: "first\n" }, { messageId: "b" }]);
    expect(ids(shown!)).toEqual(["r-1", id, "sw-message-b"]);
    expect(shown!.slice(1)).toMatchObject([{ text: "first", queued: true }, { text: SW_UNAVAILABLE_TEXT, queued: true }]);
  });

  it("is one bubble with what was sent here under the same identifier, also when sent again", () => {
    const [shown] = swChatItems([[sent("a", "blue"), reply("r-1", "ok")]], [], [{ messageId: "a", text: "blue" }]);
    expect(ids(shown!)).toEqual(["r-1", id]);
    expect(shown![1]).toMatchObject({ queued: true, text: "blue" });
  });

  it("stops waiting once the turn output names it, even while the list still holds it", () => {
    const [shown] = swChatItems([[sent("a", "blue", true)]], [{ number: 1, messageId: "a", text: "blue" }], [{ messageId: "a", text: "blue" }]);
    expect(userTexts(shown!)).toEqual(["blue"]);
    expect(shown![0]).not.toHaveProperty("queued");
  });

  it("takes the mark off a sent bubble a later read no longer lists, without any turn output", () => {
    const lists = (at?: number) => swChatItems([[sent("a", "blue", true)]], [], [], at)[0]![0];
    expect(lists(2)).toMatchObject({ queued: false });
    expect(lists(1)).toMatchObject({ queued: true }); // read before it was sent: says nothing about it
    expect(swChatItems([[sent("a", "blue", true)]], [], undefined, 2)[0]![0]).toMatchObject({ queued: true });
  });

  it("matches by identifier only: the same words under another identifier are another message", () => {
    const [shown] = swChatItems([[sent("new", "blue", true)]], [], [{ messageId: "a", text: "blue" }]);
    expect(ids(shown!)).toEqual([id, "sw-message-new"]);
  });
});
