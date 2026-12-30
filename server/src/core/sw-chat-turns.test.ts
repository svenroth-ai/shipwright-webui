import { describe, expect, it } from "vitest";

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
    expect(shown(items)).toEqual(["Plan", "Plan written", "Implement", "tool Read chat.css", "tool Bash -", "Plan", "Planned again"]);
    expect(items[3]).toMatchObject({ status: "done", resultMissing: true, input: {} });
  });

  it("says where entries are missing, and why the last read failed", () => {
    const items = swTurnItems({ error: "boom", entries: [
      { number: 7, step: "test", kind: "message", text: "a" },
      { number: 9, step: "test", kind: "message", text: "b" },
    ] }, "Earlier gone");
    expect(shown(items)).toEqual(["Earlier gone", "Test", "a", "Earlier gone", "b", "Author output could not be read: boom"]);
  });
});
