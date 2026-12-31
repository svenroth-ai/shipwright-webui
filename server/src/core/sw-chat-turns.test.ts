import { describe, expect, it } from "vitest";

import { SW_MESSAGE_UNAVAILABLE, swTurnItems } from "./sw-chat-turns.js";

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

describe("a message of the operator in the chat frame", () => {
  // @covers FR-01.01
  it("is his own row, or one sentence when its text is not on this machine", () => {
    const items = swTurnItems({ error: null, entries: [
      { number: 1, step: "plan", kind: "operator_message", text: "Make it blue" },
      { number: 2, step: "plan", kind: "operator_message" },
    ] }, "Earlier gone");
    expect(items.slice(1)).toEqual([
      { kind: "user", id: "sw-turn-1", text: "Make it blue", ts: 0 },
      { kind: "notice", id: "sw-turn-2", level: "info", text: SW_MESSAGE_UNAVAILABLE },
    ]);
  });
});
