import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { groupInfo, liveToolLine, toolCategory, toolLine } from "./chatToolSummary";

const tool = (name: string, input: Record<string, unknown>, status: "running" | "done" | "error" = "done"): ChatItem => ({ kind: "tool", id: `${name}-${status}`, name, input, status });

describe("toolLine", () => {
  // @covers FR-01.86
  it.each([
    ["Read", { file_path: "C:\\a\\b\\app.ts" }, "done", "Read app.ts"],
    ["Read", { file_path: "/x/y/app.ts" }, "running", "Reading app.ts"],
    ["Write", { file_path: "hello.txt" }, "done", "Wrote hello.txt"],
    ["Edit", { file_path: "a/b.ts" }, "running", "Editing b.ts"],
    ["Bash", { command: "npm   test" }, "done", "Ran npm test"],
    ["Grep", { pattern: "foo" }, "running", "Searching for foo"],
    ["WebFetch", { url: "https://example.com" }, "done", "Fetched https://example.com"],
    ["WebSearch", {}, "running", "Searching the web"],
    ["WebFetch", {}, "running", "Reading source"],
    ["WebSearch", {}, "done", "Searched the web"],
    ["WebFetch", {}, "done", "Read source"],
    ["TodoWrite", {}, "done", "Updated the task list"],
    ["Mystery", {}, "running", "Using Mystery"],
    ["Mystery", {}, "done", "Used Mystery"],
    ["Read", {}, "done", "Read"],
  ] as const)("%s %j %s", (name, input, status, want) => {
    expect(toolLine({ name, input: input as Record<string, unknown>, status })).toBe(want);
  });

  // @covers FR-01.86
  it("a long command is cut", () => {
    expect(toolLine({ name: "Bash", input: { command: "x".repeat(200) }, status: "done" }).length).toBeLessThan(80);
  });

  // @covers FR-01.86
  it("unknown tools are 'other'", () => {
    expect(toolCategory("Nope")).toBe("other");
    expect(toolCategory("Bash")).toBe("run");
  });
});

describe("groupInfo", () => {
  // @covers FR-01.86
  it("does not name the running step while the turn runs: the status line does (R-7); it counts what is done", () => {
    const g = groupInfo([tool("Read", { file_path: "a.ts" }), tool("Bash", { command: "ls" }, "running")], true);
    expect(g).toEqual({ headline: "Read 1 file...", running: true, failed: false });
    expect(groupInfo([tool("Bash", { command: "ls" }, "running")], true).headline).toBe("Working...");
  });

  // @covers FR-01.86
  it("no running thing is named by the headline while the turn runs: not an agent, not a background shell", () => {
    const agent = { ...tool("Agent", { description: "Check the readme" }, "running"), task: { taskId: "k", type: "agent", description: "Check the readme", status: "running" } } as ChatItem;
    expect(groupInfo([agent], true).headline).toBe("Working...");
    expect(groupInfo([tool("Read", { file_path: "a.ts" }), agent], true).headline).toBe("Read 1 file...");
    expect(groupInfo([tool("Bash", { command: "npm start", run_in_background: true }, "running")], true).headline).toBe("Working...");
  });

  // @covers FR-01.86
  it("the live and the finished headline count the same way: a finished task-list update is kept in a live turn", () => {
    const g = groupInfo([tool("TodoWrite", { todos: [] }), tool("Bash", { command: "ls" }, "running")], true);
    expect(g.headline).toBe("Updated the task list...");
    expect(groupInfo([tool("TodoWrite", { todos: [] })], false).headline).toMatch(/task list/i);
  });

  // @covers FR-01.86
  it("summarises when done and marks a failed step", () => {
    const items = [tool("Read", { file_path: "a" }), tool("Read", { file_path: "b" }), tool("Bash", { command: "x" }, "error")];
    const g = groupInfo(items, false);
    expect(g.headline).toBe("Read 2 files, ran 1 command (a step failed)");
    expect(g.failed).toBe(true);
  });

  // @covers FR-01.86
  it("a decided request counts as a decision, thinking alone reads as thought", () => {
    expect(groupInfo([{ kind: "permission", id: "p", toolName: "Write", input: { file_path: "hello.txt" }, state: "allowed" }, tool("Read", { file_path: "a" })], false).headline).toBe("Read 1 file \u00b7 Allowed: Wrote hello.txt");
    expect(groupInfo([{ kind: "thinking", id: "t", text: "", done: true }], false).headline).toBe("Thought it through");
    expect(groupInfo([{ kind: "thinking", id: "t", text: "", done: false }], true).headline).toBe("Working..."); // the status line says Thinking
  });

  // @covers FR-01.86
  it("a running tool of a finished turn no longer claims to run", () => {
    expect(groupInfo([tool("Bash", { command: "ls" }, "running")], false).running).toBe(false);
  });
});

describe("liveToolLine: the status line's words", () => {
  // @covers FR-01.86
  it.each([
    [{ name: "Bash", input: { command: "npm test" } }, "Run npm test"],
    [{ name: "Read", input: { file_path: "C:\\a\\chat.css" } }, "Read chat.css"],
    [{ name: "Edit", input: { file_path: "/x/ChatFeed.tsx" } }, "Edit ChatFeed.tsx"],
    [{ name: "Grep", input: { pattern: "foo" } }, "Search for foo"],
    [{ name: "Bash", input: {} }, "Run"],
    [{ name: "Mystery", input: {} }, "Use Mystery"],
  ])("%j is %s", (t, want) => {
    expect(liveToolLine(t as never)).toBe(want);
  });
});

// @covers FR-01.86
describe("groupInfo with exactly one item states that item", () => {
  const q = (answers: Record<string, string>): ChatItem => ({ kind: "question", id: "q", questions: [], state: "answered", answers });
  it.each<[string, ChatItem, string]>([
    ["answered question", q({ "Which colour?": "Green" }), "Answered: Which colour? Green"],
    ["allowed permission", { kind: "permission", id: "p", toolName: "Write", input: { file_path: "hello.txt" }, state: "allowed" }, "Allowed: Wrote hello.txt"],
    ["denied permission", { kind: "permission", id: "p", toolName: "Write", input: { file_path: "hello.txt" }, state: "denied" }, "Denied: Wrote hello.txt"],
    ["approved plan", { kind: "plan", id: "p", plan: "x", input: {}, state: "approved" }, "Plan approved"],
    ["a read", tool("Read", { file_path: "/x/package.json" }), "Read package.json"],
    ["a failed command", tool("Bash", { command: "npm test" }, "error"), "Ran npm test (failed)"],
  ])("%s", (_n, item, want) => {
    expect(groupInfo([item], false).headline).toBe(want);
  });

  // @covers FR-01.86
  it("two items keep the summary", () => {
    expect(groupInfo([tool("Read", { file_path: "a" }), tool("Read", { file_path: "b" })], false).headline).toBe("Read 2 files");
  });
});

// @covers FR-01.86
describe("a group with several items names its decisions (R-9)", () => {
  const perm = (state: "allowed" | "denied", file: string): ChatItem => ({ kind: "permission", id: `p-${file}`, toolName: "Write", input: { file_path: file }, state });
  const ask: ChatItem = { kind: "question", id: "q", questions: [], state: "answered", answers: { "Which colour?": "Green" } };
  it.each<[string, ChatItem[], string]>([
    ["one edit and one allowed permission", [tool("Edit", { file_path: "a.ts" }), perm("allowed", "hello.txt")], "Edited 1 file \u00b7 Allowed: Wrote hello.txt"],
    ["an answered question after reads", [tool("Read", { file_path: "a" }), tool("Read", { file_path: "b" }), ask], "Read 2 files \u00b7 Answered: Which colour? Green"],
    ["two decisions and no tool", [perm("allowed", "a.txt"), perm("denied", "b.txt")], "Allowed: Wrote a.txt \u00b7 Denied: Wrote b.txt"],
    ["a plan decision with a failed command", [tool("Bash", { command: "x" }, "error"), { kind: "plan", id: "pl", plan: "x", input: {}, state: "approved" }], "Ran 1 command \u00b7 Plan approved (a step failed)"],
    ["a still pending request is left out", [tool("Read", { file_path: "a" }), { kind: "permission", id: "pp", toolName: "Write", input: {}, state: "pending" }], "Read 1 file"],
  ])("%s", (_n, items, want) => {
    expect(groupInfo(items, false).headline).toBe(want);
  });
});
