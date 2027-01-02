/*
 * A status line this version does not know (FR-01.86): noted in a 1.0 chat; in the chat of a 2.0 change only the kinds
 * named as silent are dropped. Every other one, and a damaged line, shows as it does in 1.0.
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import type { ChatItem } from "./chat-types.js";

const notices = (id: string, ...lines: string[]) => {
  const session = new ChatSession(id);
  for (const line of lines) session.feed(parseCliLine(line));
  return session.items.filter((i): i is Extract<ChatItem, { kind: "notice" }> => i.kind === "notice").map((n) => [n.level, n.text]);
};
const unknown = JSON.stringify({ type: "system", subtype: "permission_denied" });

describe("a status line of an unknown kind", () => {
  // @covers FR-01.86
  it("stays as it was in a 1.0 chat", () => {
    expect(notices("t1", unknown)).toEqual([["info", "Claude Code sent a status line this version does not know (unknown system subtype permission_denied)."]]);
  });

  // @covers FR-01.86
  it("is not shown in the chat of a 2.0 change", () => {
    expect(notices("sw:p1:a-button", unknown)).toEqual([]);
  });

  // @covers FR-01.86
  it("shows any other unknown kind in a 2.0 chat as in 1.0", () => {
    const other = JSON.stringify({ type: "system", subtype: "permission_denied_later" });
    expect(notices("sw:p1:a-button", other)).toEqual(notices("t1", other));
    expect(notices("sw:p1:a-button", other)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("leaves a warning about a damaged line in both", () => {
    expect(notices("sw:p1:a-button", "{not json")).toEqual(notices("t1", "{not json"));
    expect(notices("sw:p1:a-button", "{not json")[0]?.[0]).toBe("warn");
  });
});
