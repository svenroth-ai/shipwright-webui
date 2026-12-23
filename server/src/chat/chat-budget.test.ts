/*
 * chat-budget.test.ts — the session budget counts the whole conversation (FR-01.86, E-13).
 */
import { describe, expect, it } from "vitest";

import { SessionBudget, STUB_TEXT } from "./chat-budget.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatSession } from "./chat-session.js";
import type { ChatItem } from "./chat-types.js";

const big = (n: number) => "x".repeat(n);
/** Text whose JSON form is twice its size (every character is a quote or a backslash). */
const escapeHeavy = (n: number) => '"\\'.repeat(n / 2);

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

describe("answered requests and assembly buffers (E-13)", () => {
  it("many approved permissions with large inputs stay at or under the cap, pending ones keep their input", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    for (let i = 0; i < 60; i++) {
      s.add({ kind: "permission", id: `req:p${i}`, toolName: "Write", input: { content: big(256 * 1024) }, state: "pending" });
      s.patch(`req:p${i}`, { state: "allowed" });
    }
    s.add({ kind: "permission", id: "req:last", toolName: "Write", input: { content: "keep" }, state: "pending" });
    expect(s.retainedBytes).toBeLessThanOrEqual(CHAT_LIMITS.sessionBudgetBytes);
    expect(s.getItem("req:p0")).toMatchObject({ truncated: true, input: {} });
    expect(s.getItem("req:last")).toMatchObject({ input: { content: "keep" } });
  });

  it("a result and an end clear (an interrupt does not, the result after it does) the reducer's assembly buffers", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const reducer = (s as unknown as { reducer: { toolJson: Map<string, string>; blockItem: Map<string, string>; streamed: Map<string, unknown> } }).reducer;
    const fill = () => { reducer.toolJson.set("a", "{"); reducer.blockItem.set("k", "a"); reducer.streamed.set("m", []); };
    const empty = () => reducer.toolJson.size + reducer.blockItem.size + reducer.streamed.size === 0;
    s.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });
    fill();
    s.feed({ kind: "result", subtype: "success", isError: false, usage: {} as never, costUsd: 0, durationMs: 1, text: null });
    expect(empty()).toBe(true);
    fill();
    s.interrupt();
    expect(empty()).toBe(false); // the interrupted turn is still being printed: nothing is dropped yet
    s.feed({ kind: "result", subtype: "error_during_execution", isError: true, usage: {} as never, costUsd: 0, durationMs: 1, text: null });
    expect(empty()).toBe(true);
    fill();
    s.end("closed");
    expect(empty()).toBe(true);
  });
});

describe("the client buffer relation (D1)", () => {
  it("clientBufferBytes is at least three times the session budget", () => { // @covers FR-01.86
    expect(CHAT_LIMITS.clientBufferBytes).toBeGreaterThanOrEqual(3 * CHAT_LIMITS.sessionBudgetBytes);
  });

  it("the snapshot of a session at the budget fits under the client buffer cap", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const chunk = 128 * 1024;
    for (let i = 0; i < 80; i++) s.add({ kind: "assistant_text", id: `a${i}`, text: escapeHeavy(chunk), done: true });
    expect(s.retainedBytes).toBeLessThanOrEqual(CHAT_LIMITS.sessionBudgetBytes);
    expect(Buffer.byteLength(JSON.stringify(s.snapshot()), "utf8")).toBeLessThan(CHAT_LIMITS.clientBufferBytes);
  });
});

// @covers FR-01.86
describe("a message of the user that can still be handed back", () => {
  // @covers FR-01.86
  it("is not evicted while it waits or is kept as not sent", () => {
    const b = new SessionBudget();
    const items: ChatItem[] = [
      { kind: "user", id: "a", text: "x".repeat(50), ts: 0, queued: true },
      { kind: "user", id: "b", text: "y".repeat(50), ts: 0, takenBack: "kept" },
      { kind: "user", id: "c", text: "z".repeat(50), ts: 0 },
    ];
    for (const i of items) b.track(i);
    expect(b.evict(items, 10).map((p) => p.id)).toEqual(["c"]);
  });
});
