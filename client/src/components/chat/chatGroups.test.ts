import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { buildFeed, pendingPermission } from "./chatGroups";

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, ts: 0 });
const text = (id: string, t = "hi", done = true): ChatItem => ({ kind: "assistant_text", id, text: t, done });
const tool = (id: string): ChatItem => ({ kind: "tool", id, name: "Read", input: {}, status: "done" });
const think = (id: string, t = "", done = true): ChatItem => ({ kind: "thinking", id, text: t, done });
const perm = (id: string, state: "pending" | "allowed" | "denied"): ChatItem => ({ kind: "permission", id, toolName: "Write", input: {}, state });
const ask = (id: string, state: "pending" | "answered"): ChatItem => ({ kind: "question", id, questions: [], state });

describe("buildFeed", () => {
  // @covers FR-01.86
  it("consecutive activity is one group, text and user items stand alone", () => {
    const rows = buildFeed([user("u"), think("t"), tool("a"), tool("b"), text("x"), tool("c")]);
    expect(rows.map((r) => r.type)).toEqual(["user", "activity", "text", "activity"]);
    expect((rows[1] as { items: ChatItem[] }).items).toHaveLength(3);
  });

  // @covers FR-01.86
  it("a decided request joins the group, a pending permission is not in the feed", () => {
    const rows = buildFeed([tool("a"), perm("p1", "allowed"), perm("p2", "pending")]);
    expect(rows).toHaveLength(1);
    expect((rows[0] as { items: ChatItem[] }).items.map((i) => i.id)).toEqual(["a", "p1"]);
    expect(pendingPermission([perm("p2", "pending"), perm("p3", "pending")])?.id).toBe("p2");
  });

  // @covers FR-01.86
  it("a pending question is an inline card that breaks the group; once answered it is a muted line", () => {
    expect(buildFeed([tool("a"), ask("q", "pending"), tool("b")]).map((r) => r.type)).toEqual(["activity", "question", "activity"]);
    expect(buildFeed([tool("a"), ask("q", "answered")]).map((r) => r.type)).toEqual(["activity"]);
  });

  // @covers FR-01.86
  it("a thinking step that carries text is a normal answer and splits the activity around it", () => {
    const rows = buildFeed([user("u"), think("t0"), tool("a"), think("t1", "Noted, I continue with the tests."), tool("b"), text("x")]);
    expect(rows.map((r) => r.type)).toEqual(["user", "activity", "text", "activity", "text"]);
    expect((rows[1] as { items: ChatItem[] }).items.map((i) => i.id)).toEqual(["t0", "a"]);
    expect((rows[2] as { item: { text: string } }).item.text).toBe("Noted, I continue with the tests.");
  });

  // @covers FR-01.86
  it("thinking text that is still streaming already shows as an answer; a thinking step without text stays grouped", () => {
    expect(buildFeed([think("t", "Not", false)]).map((r) => r.type)).toEqual(["text"]);
    expect(buildFeed([think("t", "", false)]).map((r) => r.type)).toEqual(["activity"]);
  });

  // @covers FR-01.86
  it("an empty text block that has not started is left out", () => {
    expect(buildFeed([text("x", "", false)])).toEqual([]);
  });
});

describe("a 2.0 group of tool steps", () => {
  it("keeps its key when its first step left the kept window", () => {
    const step = (n: number, first: boolean): ChatItem => ({ ...tool(`sw-turn-${n}`), ...(first && { groupKey: "sw-turn-group-1" }) });
    const keys = (from: number) => buildFeed([step(from, true), step(from + 1, false)]).map((r) => r.key);
    expect(keys(5)).toEqual(["sw-turn-group-1"]);
    expect(keys(6)).toEqual(keys(5));
  });
});
