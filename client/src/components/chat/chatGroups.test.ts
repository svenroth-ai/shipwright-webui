import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { buildFeed, pendingPermission } from "./chatGroups";

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, ts: 0 });
const text = (id: string, t = "hi", done = true): ChatItem => ({ kind: "assistant_text", id, text: t, done });
const tool = (id: string): ChatItem => ({ kind: "tool", id, name: "Read", input: {}, status: "done" });
const think = (id: string): ChatItem => ({ kind: "thinking", id, text: "", done: true });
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
  it("an empty text block that has not started is left out", () => {
    expect(buildFeed([text("x", "", false)])).toEqual([]);
  });
});
