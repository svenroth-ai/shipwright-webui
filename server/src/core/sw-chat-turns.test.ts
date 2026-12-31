import { describe, expect, it } from "vitest";

import { swChatMessages } from "./sw-chat.js";
import { swTurnItems } from "./sw-chat-turns.js";

const shown = (items: ReturnType<typeof swTurnItems>) => items.map((i) => (i.kind === "tool" ? `tool ${i.name} ${i.target ?? "-"}` : i.text));

describe("the author's entries in the chat frame", () => {
  it("lists them in their own order, each group under its step, without the other ones", () => {
    const items = swTurnItems({ error: null, entries: [
      { number: 1, step: "plan", kind: "message", text: "Plan written" },
      { number: 2, step: "plan", kind: "other" },
      { number: 3, step: "implement", kind: "tool", tool: "Read", target: "chat.css" },
      { number: 4, step: "implement", kind: "tool", tool: "Bash" },
      { number: 5, step: "plan", kind: "message", text: "Planned again" },
    ] }, "Earlier gone");
    expect(shown(items)).toEqual(["Plan:", "Plan written", "Implement:", "tool Read chat.css", "tool Bash -", "Plan:", "Planned again"]);
    expect(items[3]).toMatchObject({ status: "done", resultMissing: true, input: {} });
  });

  it("shows nothing for the operator's message: no step row, no heading", () => {
    const items = swTurnItems({ entries: [{ number: 1, step: "plan", kind: "operator_message", text: "mine" }], error: null }, "earlier");
    expect(items).toEqual([]);
  });

  it("says where entries are missing, and why the last read failed", () => {
    const items = swTurnItems({ error: "boom", entries: [
      { number: 7, step: "test", kind: "message", text: "a" },
      { number: 9, step: "test", kind: "message", text: "b" },
    ] }, "Earlier gone");
    expect(shown(items)).toEqual(["Earlier gone", "Test:", "a", "Earlier gone", "b", "Author output could not be read: boom"]);
  });

  it("keeps the ids of what stays as the window moves on", () => {
    const tool = (number: number) => ({ number, step: "plan", kind: "tool" as const, tool: "Read", group: 1 });
    const ids = (from: number) => swTurnItems({ error: null, entries: [tool(from), tool(from + 1), tool(from + 2)] }, "Earlier gone").map((i) => i.id);
    expect(ids(5)).toEqual(["sw-turn-earlier", "sw-turn-step-first", "sw-turn-5", "sw-turn-6", "sw-turn-7"]);
    const groups = (from: number) => swTurnItems({ error: null, entries: [tool(from), tool(from + 1)] }, "Earlier gone").map((i) => (i.kind === "tool" ? i.groupKey : undefined));
    expect(groups(5)).toEqual([undefined, undefined, "sw-turn-group-1", undefined]);
    expect(groups(6)).toEqual(groups(5));
    expect(ids(6)).toEqual(["sw-turn-earlier", "sw-turn-step-first", "sw-turn-6", "sw-turn-7", "sw-turn-8"]);
  });
});

describe("the operator's messages of the chat frame", () => {
  it("names the answer of the same turn where sw recorded the message after it, never the next turn's", () => {
    expect(swChatMessages([
      { number: 1, step: "plan", kind: "message", text: "Mine." },
      { number: 2, step: "plan", kind: "operator_message", text: "go" },
      { number: 3, step: "plan", kind: "other" },
      { number: 4, step: "plan", kind: "message", text: "Next turn." },
    ])).toEqual([{ number: 2, text: "go", reply: "Mine." }]);
  });

  it("are each listed once by identifier, with what the author answered in that step", () => {
    const mine = { step: "plan", kind: "operator_message" as const, messageId: "a".repeat(32) };
    expect(swChatMessages([
      { number: 1, ...mine, text: "go" },
      { number: 2, step: "plan", kind: "message", text: "Going." },
      { number: 3, ...mine, text: "go" },
      { number: 4, step: "build", kind: "operator_message" },
      { number: 5, step: "review", kind: "message", text: "Not that step." },
    ])).toEqual([{ number: 1, messageId: "a".repeat(32), text: "go", reply: "Going." }, { number: 4 }]);
  });
});
