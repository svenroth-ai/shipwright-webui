/*
 * chat-budget.test.ts — the session budget counts the whole conversation (FR-01.86, E-13).
 */
import { describe, expect, it } from "vitest";

import { STUB_TEXT } from "./chat-budget.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatSession } from "./chat-session.js";

const big = (n: number) => "x".repeat(n);

describe("session budget", () => {
  it("a text-only session crossing the cap stubs the oldest finished text and keeps the newest and pending items", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.add({ kind: "permission", id: "p1", toolName: "Write", input: { a: 1 }, state: "pending" });
    const chunk = 256 * 1024;
    const n = Math.ceil(CHAT_LIMITS.sessionBudgetBytes / chunk) + 6;
    for (let i = 0; i < n; i++) s.add({ kind: "assistant_text", id: `a${i}`, text: big(chunk), done: true });
    expect(s.retainedBytes).toBeLessThanOrEqual(CHAT_LIMITS.sessionBudgetBytes);
    const first = s.getItem("a0");
    expect(first).toMatchObject({ text: STUB_TEXT, truncated: true });
    expect((s.getItem(`a${n - 1}`) as { truncated?: boolean }).truncated).toBeUndefined();
    expect((s.getItem(`a${n - 1}`) as { text: string }).text.length).toBe(chunk);
    expect(s.getItem("p1")).toMatchObject({ state: "pending", input: { a: 1 } });
  });

  it("an item still streaming is never evicted, and tool results go before text", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.add({ kind: "assistant_text", id: "live", text: "", done: false });
    s.add({ kind: "tool", id: "tool1", name: "Read", input: {}, status: "running" });
    s.setToolResult("tool1", big(60 * 1024), false);
    s.add({ kind: "assistant_text", id: "old", text: big(CHAT_LIMITS.sessionBudgetBytes), done: true });
    expect(s.getItem("tool1")).toMatchObject({ truncated: true });
    expect(s.getItem("live")).toMatchObject({ done: false });
    expect(s.retainedBytes).toBeLessThanOrEqual(CHAT_LIMITS.sessionBudgetBytes);
  });

  it("streamed text counts as it grows", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.add({ kind: "assistant_text", id: "a", text: "", done: false });
    s.patch("a", {}, big(1000));
    s.patch("a", {}, big(500));
    expect(s.retainedBytes).toBe(1500);
  });
});
