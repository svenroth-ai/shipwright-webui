/*
 * chat-history.test.ts — the earlier conversation as chat items (FR-01.86): the line rules E-1, E-2, E-3, E-5, E-9, E-10 and the cap (AC-2, AC-3).
 * The lines are invented text in the shape of Claude's session JSONL.
 */
import { describe, expect, it } from "vitest";

import { COMPACTED_TEXT, HISTORY_ITEM_CAP, IMAGE_MARKER, OLDER_NOT_SHOWN, mapHistory } from "./chat-history.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import type { ChatItem } from "./chat-types.js";

const user = (content: unknown, over: Record<string, unknown> = {}) => ({ type: "user", timestamp: "2026-01-02T03:04:05.000Z", message: { role: "user", content }, ...over });
const asst = (content: unknown[], over: Record<string, unknown> = {}) => ({ type: "assistant", message: { id: "msg_1", role: "assistant", content }, ...over });
const text = (t: string) => ({ type: "text", text: t });
const tool = (id: string, name = "Read", input: Record<string, unknown> = { file_path: "a.txt" }) => ({ type: "tool_use", id, name, input });
const result = (id: string, content: unknown, is_error = false) => user([{ type: "tool_result", tool_use_id: id, content, is_error }]);
const kinds = (items: ChatItem[]) => items.map((i) => i.kind);

describe("what an earlier conversation shows", () => {
  // @covers FR-01.86
  it("shows messages, replies and tool lines in their order, finished", () => {
    const items = mapHistory([user("first question"), asst([{ type: "thinking", thinking: "pondering" }, text("an answer"), tool("tu1")]), result("tu1", "file body"), asst([text("done")])]);
    expect(kinds(items)).toEqual(["user", "thinking", "assistant_text", "tool", "assistant_text"]);
    expect(items[0]).toMatchObject({ text: "first question", ts: Date.parse("2026-01-02T03:04:05.000Z") });
    expect(items[1]).toMatchObject({ done: true });
    expect(items[3]).toMatchObject({ kind: "tool", name: "Read", status: "done", result: "file body" });
  });

  // @covers FR-01.86
  it("a failed tool result is the error state; a result given as blocks is joined", () => {
    const items = mapHistory([asst([tool("a"), tool("b")]), result("a", [{ type: "text", text: "line one" }, { type: "text", text: "line two" }], true), result("b", "fine")]);
    expect(items[0]).toMatchObject({ status: "error", result: "line one\nline two" });
    expect(items[1]).toMatchObject({ status: "done" });
  });

  // @covers FR-01.86
  it("shows an earlier permission request, question and plan as tool lines only, never as a card (AC-2)", () => {
    const items = mapHistory([asst([tool("q", "AskUserQuestion", { questions: [] }), tool("p", "ExitPlanMode", { plan: "do it" })]), result("q", "answered"), result("p", "approved")]);
    expect(kinds(items)).toEqual(["tool", "tool"]);
    expect(items.every((i) => i.kind === "tool" && i.status === "done")).toBe(true);
  });

  // @covers FR-01.86
  it("hides subagent lines, meta lines and the compaction summary (E-1)", () => {
    const items = mapHistory([
      user("hidden by sidechain", { isSidechain: true }),
      asst([text("hidden sidechain reply")], { isSidechain: true }),
      user("hidden meta", { isMeta: true }),
      user("the summary of the old conversation", { isCompactSummary: true }),
      user("visible"),
    ]);
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["visible"]);
  });

  // @covers FR-01.86
  it("turns a compaction boundary into the existing notice (E-1)", () => {
    const items = mapHistory([user("before"), { type: "system", subtype: "compact_boundary" }, user("after")]);
    expect(items[1]).toMatchObject({ kind: "notice", text: COMPACTED_TEXT, level: "info" });
  });

  // @covers FR-01.86
  it("shows a typed slash command as the command, and no local command output or reminder wrapper as a message (E-2)", () => {
    const items = mapHistory([
      user("<command-message>my-skill</command-message>\n<command-name>/my-skill</command-name>\n<command-args>the topic</command-args>"),
      user("<command-name>/context</command-name>"),
      user("<local-command-stdout>Context usage: 6%</local-command-stdout>"),
      user("<local-command-caveat>Caveat: not for the model</local-command-caveat>"),
      user("<system-reminder>remember this</system-reminder>"),
      user([text("<system-reminder>and this</system-reminder>\nreal words")]),
    ]);
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["/my-skill the topic", "/context", "real words"]);
  });

  // @covers FR-01.86
  it("drops a tool result whose call fell before the cut instead of showing an orphan (E-3)", () => {
    const items = mapHistory([result("tu-before-the-cut", "orphan"), user("later"), asst([text("reply")])]);
    expect(kinds(items)).toEqual(["user", "assistant_text"]);
  });

  // @covers FR-01.86
  it("shows a tool call without a result at the end in the error state, like a live interrupted turn (E-10)", () => {
    const items = mapHistory([user("go"), asst([tool("cut-off")])]);
    expect(items[1]).toMatchObject({ kind: "tool", status: "error" });
    expect(items[1]).not.toHaveProperty("result");
  });

  // @covers FR-01.86
  it("never sends an image as data: the message shows a short marker (E-5)", () => {
    const items = mapHistory([user([text("look at this"), { type: "image", source: { type: "base64", data: "AAAA".repeat(100) } }]), user([{ type: "image", source: { type: "base64", data: "BBBB" } }])]);
    expect(items[0]).toMatchObject({ text: `look at this\n${IMAGE_MARKER}` });
    expect(items[1]).toMatchObject({ text: IMAGE_MARKER });
    expect(JSON.stringify(items)).not.toContain("AAAA");
  });

  // @covers FR-01.86
  it("uses the existing size caps and marks what was cut (E-5)", () => {
    const items = mapHistory([user("u".repeat(CHAT_LIMITS.textChars + 10)), asst([text("a".repeat(CHAT_LIMITS.textChars + 10)), tool("t", "Write", { content: "x".repeat(CHAT_LIMITS.toolResultBytes + 10) })]), result("t", "r".repeat(CHAT_LIMITS.toolResultBytes + 10))]);
    expect(items[0]).toMatchObject({ truncated: true });
    expect(items[1]).toMatchObject({ truncated: true });
    expect(items[2]).toMatchObject({ truncated: true, input: {}, status: "done" });
    expect((items[2] as { result: string }).result.length).toBeLessThan(CHAT_LIMITS.toolResultBytes + 200);
  });

  // @covers FR-01.86
  it("gives ids no live item can have (E-9): unique, all prefixed, none equal to a tool_use id", () => {
    const items = mapHistory([user("a"), asst([text("b"), tool("toolu_live_1")]), result("toolu_live_1", "r"), asst([text("c")])]);
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("h-"))).toBe(true);
    expect(ids).not.toContain("toolu_live_1");
  });

  // @covers FR-01.86
  it("skips lines that cannot be understood and shows what can be read (AC-5)", () => {
    const items = mapHistory([null, 7, "text", [], { type: "user" }, { type: "user", message: { content: 5 } }, { type: "attachment" }, { type: "last-prompt" }, user("still here")]);
    expect(kinds(items)).toEqual(["user"]);
  });

  // @covers FR-01.86
  it("shows an interrupted request as a notice, not as something the user said", () => {
    const items = mapHistory([user([text("[Request interrupted by user]")])]);
    expect(items).toMatchObject([{ kind: "notice", text: "Request interrupted" }]);
  });
});

describe("how much of it shows (AC-3)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => user(`message ${i}`));

  // @covers FR-01.86
  it("keeps the most recent items over the cap and says at the top that older messages are not shown", () => {
    const items = mapHistory(many(HISTORY_ITEM_CAP + 5));
    expect(items).toHaveLength(HISTORY_ITEM_CAP + 1);
    expect(items[0]).toMatchObject({ kind: "notice", text: OLDER_NOT_SHOWN });
    expect(items[1]).toMatchObject({ text: "message 5" });
    expect(items.at(-1)).toMatchObject({ text: `message ${HISTORY_ITEM_CAP + 4}` });
  });

  // @covers FR-01.86
  it("says the same when the file read began inside the file", () => {
    const items = mapHistory(many(3), { olderCut: true });
    expect(items[0]).toMatchObject({ kind: "notice", text: OLDER_NOT_SHOWN });
    expect(items).toHaveLength(4);
  });

  // @covers FR-01.86
  it("shows no notice at all when nothing could be read", () => {
    expect(mapHistory([], { olderCut: true })).toEqual([]);
  });

  // @covers FR-01.86
  it("a conversation within the cap has no notice", () => {
    expect(mapHistory(many(HISTORY_ITEM_CAP)).some((i) => i.kind === "notice")).toBe(false);
  });
});
