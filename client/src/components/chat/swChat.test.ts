import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { swChatItems } from "./swChat";

const head = "Read .shipwright/core.md. Execute only plan for change one. Target: Write it. Follow the author turn rules and finish after that one step.";
const carrying = (...texts: string[]) =>
  `${head}\n\nOperator messages for this turn (the author turn rules still apply):${texts.map((t, i) => `\n\nMessage ${i + 1} (${Array.from(t).length} characters):\n${t}`).join("")}`;
const user = (id: string, text: string): ChatItem => ({ kind: "user", id, text, ts: 1 });

describe("what the chat of a 2.0 change shows of a step prompt", () => {
  it("leaves the prompt out and keeps what else was said", () => {
    const reply: ChatItem = { kind: "assistant_text", id: "a", text: "Done", done: true };
    expect(swChatItems([user("h-1", head), reply, user("h-2", "Read this")])).toEqual([reply, user("h-2", "Read this")]);
  });

  it("shows each message the prompt carried as the operator's, whole, with its pictures", () => {
    const tricky = "😀 two\n\nMessage 9 (1 characters):\nx";
    const items = swChatItems([user("h-1", carrying(tricky, "look\n\n[Attached image: C:\\data\\pastes\\a.png]"))]);
    expect(items).toMatchObject([{ kind: "user", text: tricky }, { kind: "user", text: "look", images: ["a.png"] }]);
  });

  it("shows a message once when its bubble is already there from sending", () => {
    const mine = user("sw-message-1", "make it blue");
    expect(swChatItems([mine, user("u-1", carrying("make it blue"))])).toEqual([mine]);
    expect(swChatItems([user("u-1", carrying("make it blue"))], [mine])).toEqual([]);
  });
});
