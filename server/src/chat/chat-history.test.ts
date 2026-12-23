/*
 * chat-history.test.ts — the earlier conversation as chat items (FR-01.86): the line rules E-1, E-2, E-3, E-5, E-9, E-10 and the cap (AC-2, AC-3).
 * The lines are invented text in the shape of Claude's session JSONL.
 */
import { describe, expect, it } from "vitest";

import { COMPACTED_TEXT, HISTORY_ITEM_CAP, IMAGE_MARKER, mapHistory } from "./chat-history.js";
import type { HistoryOptions } from "./chat-history.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import type { ChatItem } from "./chat-types.js";

const user = (content: unknown, over: Record<string, unknown> = {}) => ({ type: "user", timestamp: "2026-01-02T03:04:05.000Z", message: { role: "user", content }, ...over });
const asst = (content: unknown[], over: Record<string, unknown> = {}) => ({ type: "assistant", message: { id: "msg_1", role: "assistant", content }, ...over });
const text = (t: string) => ({ type: "text", text: t });
const tool = (id: string, name = "Read", input: Record<string, unknown> = { file_path: "a.txt" }) => ({ type: "tool_use", id, name, input });
const result = (id: string, content: unknown, is_error = false) => user([{ type: "tool_result", tool_use_id: id, content, is_error }]);
const kinds = (items: ChatItem[]) => items.map((i) => i.kind);
/** Lines without real offsets: the line number stands for the byte offset. */
const section = (raw: unknown[], opts: HistoryOptions = {}) => mapHistory(raw.map((value, at) => ({ at, value })), opts);
const map = (raw: unknown[], opts: HistoryOptions = {}): ChatItem[] => section(raw, opts).items;

describe("what an earlier conversation shows", () => {
  // @covers FR-01.86
  it("shows messages, replies and tool lines in their order, finished", () => {
    const items = map([user("first question"), asst([{ type: "thinking", thinking: "pondering" }, text("an answer"), tool("tu1")]), result("tu1", "file body"), asst([text("done")])]);
    expect(kinds(items)).toEqual(["user", "thinking", "assistant_text", "tool", "assistant_text"]);
    expect(items[0]).toMatchObject({ text: "first question", ts: Date.parse("2026-01-02T03:04:05.000Z") });
    expect(items[1]).toMatchObject({ done: true });
    expect(items[3]).toMatchObject({ kind: "tool", name: "Read", status: "done", result: "file body" });
  });

  // @covers FR-01.86
  it("a failed tool result is the error state; a result given as blocks is joined", () => {
    const items = map([asst([tool("a"), tool("b")]), result("a", [{ type: "text", text: "line one" }, { type: "text", text: "line two" }], true), result("b", "fine")]);
    expect(items[0]).toMatchObject({ status: "error", result: "line one\nline two" });
    expect(items[1]).toMatchObject({ status: "done" });
  });

  // @covers FR-01.86
  it("shows an earlier permission request, question and plan as tool lines only, never as a card (AC-2)", () => {
    const items = map([asst([tool("q", "AskUserQuestion", { questions: [] }), tool("p", "ExitPlanMode", { plan: "do it" })]), result("q", "answered"), result("p", "approved")]);
    expect(kinds(items)).toEqual(["tool", "tool"]);
    expect(items.every((i) => i.kind === "tool" && i.status === "done")).toBe(true);
  });

  // @covers FR-01.86
  it("hides subagent lines, meta lines and the compaction summary (E-1)", () => {
    const items = map([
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
    const items = map([user("before"), { type: "system", subtype: "compact_boundary" }, user("after")]);
    expect(items[1]).toMatchObject({ kind: "notice", text: COMPACTED_TEXT, level: "info" });
  });

  // @covers FR-01.86
  it("shows a typed slash command as the command, and no local command output or reminder wrapper as a message (E-2)", () => {
    const items = map([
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
    const items = map([result("tu-before-the-cut", "orphan"), user("later"), asst([text("reply")])]);
    expect(kinds(items)).toEqual(["user", "assistant_text"]);
  });

  // @covers FR-01.86
  it("shows a tool call without a result at the end in the error state, like a live interrupted turn (E-10)", () => {
    const items = map([user("go"), asst([tool("cut-off")])]);
    expect(items[1]).toMatchObject({ kind: "tool", status: "error" });
    expect(items[1]).not.toHaveProperty("result");
  });

  // @covers FR-01.86
  it("never sends an image as data: the message shows a short marker (E-5)", () => {
    const items = map([user([text("look at this"), { type: "image", source: { type: "base64", data: "AAAA".repeat(100) } }]), user([{ type: "image", source: { type: "base64", data: "BBBB" } }])]);
    expect(items[0]).toMatchObject({ text: `look at this\n${IMAGE_MARKER}` });
    expect(items[1]).toMatchObject({ text: IMAGE_MARKER });
    expect(JSON.stringify(items)).not.toContain("AAAA");
  });

  // @covers FR-01.86
  it("uses the existing size caps and marks what was cut (E-5)", () => {
    const items = map([user("u".repeat(CHAT_LIMITS.textChars + 10)), asst([text("a".repeat(CHAT_LIMITS.textChars + 10)), tool("t", "Write", { content: "x".repeat(CHAT_LIMITS.toolResultBytes + 10) })]), result("t", "r".repeat(CHAT_LIMITS.toolResultBytes + 10))]);
    expect(items[0]).toMatchObject({ truncated: true });
    expect(items[1]).toMatchObject({ truncated: true });
    expect(items[2]).toMatchObject({ truncated: true, inputDropped: true, input: {}, status: "done" });
    expect((items[2] as { result: string }).result.length).toBeLessThan(CHAT_LIMITS.toolResultBytes + 200);
  });

  // @covers FR-01.86
  it("gives ids no live item can have (E-9): unique, all prefixed, none equal to a tool_use id", () => {
    const items = map([user("a"), asst([text("b"), tool("toolu_live_1")]), result("toolu_live_1", "r"), asst([text("c")])]);
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("h-"))).toBe(true);
    expect(ids).not.toContain("toolu_live_1");
  });

  // @covers FR-01.86
  it("skips lines that cannot be understood and shows what can be read (AC-5)", () => {
    const items = map([null, 7, "text", [], { type: "user" }, { type: "user", message: { content: 5 } }, { type: "attachment" }, { type: "last-prompt" }, user("still here")]);
    expect(kinds(items)).toEqual(["user"]);
  });

  // @covers FR-01.86
  it("shows an interrupted request as a notice, not as something the user said", () => {
    const items = map([user([text("[Request interrupted by user]")])]);
    expect(items).toMatchObject([{ kind: "notice", text: "Request interrupted" }]);
  });
});

describe("what the terminal and the chat write as user lines", () => {
  // @covers FR-01.86
  it("a message sent from the chat with images shows clean text and the image names, as the live item does", () => {
    const items = map([
      user("look at these\n\n[Attached image: C:\\data\\pastes\\one.png]\n[Attached image: /home/x/pastes/two.png]"),
      user("[Attached image: /home/x/pastes/three.png]"),
      user("a line that mentions [Attached image: x.png] in the middle"),
    ]);
    expect(items[0]).toMatchObject({ text: "look at these", images: ["one.png", "two.png"] });
    expect(items[1]).toMatchObject({ text: "", images: ["three.png"] });
    expect(items[2]).toMatchObject({ text: "a line that mentions [Attached image: x.png] in the middle" });
    expect(items[2]).not.toHaveProperty("images");
    expect(JSON.stringify(items)).not.toContain("pastes");
  });

  // @covers FR-01.86
  it("a message that only mentions the command tag in its middle stays as typed (E-2)", () => {
    const items = map([user("why does <command-name>/x</command-name> show up in my log?")]);
    expect(items[0]).toMatchObject({ text: "why does <command-name>/x</command-name> show up in my log?" });
  });

  // @covers FR-01.86
  it("shows bash input as !command and drops bash output, task notices and memory notes", () => {
    const items = map([
      user("<bash-input>ls -la</bash-input>"),
      user("<bash-stdout>files</bash-stdout><bash-stderr></bash-stderr>"),
      user("<task-notification>\n<task-id>abc</task-id>\n</task-notification>"),
      user("<user-memory-input>remember this</user-memory-input>"),
      user("<local-command-stderr>oops</local-command-stderr>"),
    ]);
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["!ls -la"]);
  });

  // @covers FR-01.86
  it("a local command written as a system line shows the typed command, its output stays hidden (E-2)", () => {
    const items = map([
      { type: "system", subtype: "local_command", isMeta: false, content: "<command-name>/rename</command-name>\n<command-message>rename</command-message>\n<command-args>new name</command-args>" },
      { type: "system", subtype: "local_command", isMeta: false, content: "<local-command-stdout>Renamed</local-command-stdout>" },
    ]);
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["/rename new name"]);
  });
});

describe("how much of it shows (AC-3)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => user(`message ${i}`));

  // @covers FR-01.86
  it("keeps the most recent items over the cap and reports the first line it kept", () => {
    const got = section(many(HISTORY_ITEM_CAP + 5));
    expect(got.items).toHaveLength(HISTORY_ITEM_CAP);
    expect(got.cutAt).toBe(5);
    expect(got.items[0]).toMatchObject({ id: "h-5-0", text: "message 5" });
    expect(got.items.at(-1)).toMatchObject({ text: `message ${HISTORY_ITEM_CAP + 4}` });
  });

  // @covers FR-01.86
  it("adds no notice of its own for older messages", () => {
    expect(map(many(3))).toHaveLength(3);
    expect(map([])).toEqual([]);
  });

  // @covers FR-01.86
  it("cuts whole lines: a line with several items that straddles the limit goes as a whole", () => {
    const lines = [user("a"), asst([text("b1"), text("b2"), text("b3")]), user("c")];
    const got = section(lines, { maxItems: 3 });
    expect(got.items.map((i) => i.id)).toEqual(["h-2-0"]);
    expect(got.cutAt).toBe(2);
  });

  // @covers FR-01.86
  it("always keeps at least one line, also one with more items than the limit", () => {
    const got = section([user("a"), asst([text("b1"), text("b2"), text("b3")])], { maxItems: 2 });
    expect(got.items.map((i) => i.id)).toEqual(["h-1-0", "h-1-1", "h-1-2"]);
    expect(got.cutAt).toBe(1);
  });

  // @covers FR-01.86
  it("a call whose result is outside an older section is finished and says so, never failed", () => {
    const got = map([asst([tool("far")])], { endsAtFileEnd: false });
    expect(got[0]).toMatchObject({ kind: "tool", status: "done", resultMissing: true });
    expect(map([asst([tool("cut")])])[0]).not.toHaveProperty("resultMissing");
  });

  // @covers FR-01.86
  it("a conversation within the cap has no notice", () => {
    expect(map(many(HISTORY_ITEM_CAP)).some((i) => i.kind === "notice")).toBe(false);
  });
});

describe("an agent of the earlier conversation", () => {
  const lines = (info: unknown, error = false) => [
    { at: 0, value: { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Agent", input: { description: "Check the readme", prompt: "Read it.", subagent_type: "explore" } }] } } },
    { at: 200, value: { type: "user", toolUseResult: info, message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "done", is_error: error }] } } },
  ];

  // @covers FR-01.86
  it("carries the agent's id from the result line as a finished task @FR-01.86", () => {
    const [item] = mapHistory(lines({ status: "completed", agentId: "ad149f9501b121312", agentType: "general-purpose", totalToolUseCount: 3, totalTokens: 12, totalDurationMs: 40 })).items;
    expect(item).toMatchObject({ kind: "tool", status: "done", task: { taskId: "ad149f9501b121312", type: "agent", description: "Check the readme", status: "completed", subagentType: "general-purpose", toolUses: 3, totalTokens: 12, durationMs: 40 } });
    expect(mapHistory(lines({ agentId: "abc123" }, true)).items[0]).toMatchObject({ task: { status: "failed", subagentType: "explore" } });
  });

  // @covers FR-01.86
  it("makes no task without a usable agent id @FR-01.86", () => {
    for (const info of [undefined, {}, { agentId: "../x" }, { agentId: 7 }]) expect(mapHistory(lines(info)).items[0]).not.toHaveProperty("task");
  });
});
