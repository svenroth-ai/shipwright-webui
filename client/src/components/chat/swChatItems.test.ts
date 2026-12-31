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
