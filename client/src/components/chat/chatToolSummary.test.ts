import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { groupInfo, toolCategory, toolLine } from "./chatToolSummary";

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
  it("names the current step while it runs", () => {
    const g = groupInfo([tool("Read", { file_path: "a.ts" }), tool("Bash", { command: "ls" }, "running")], true);
    expect(g).toEqual({ headline: "Running ls...", running: true, failed: false });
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
    expect(groupInfo([{ kind: "permission", id: "p", toolName: "Write", input: {}, state: "allowed" }], false).headline).toBe("1 decision");
    expect(groupInfo([{ kind: "thinking", id: "t", text: "", done: true }], false).headline).toBe("Thought it through");
    expect(groupInfo([{ kind: "thinking", id: "t", text: "", done: false }], true).headline).toBe("Thinking...");
  });

  // @covers FR-01.86
  it("a running tool of a finished turn no longer claims to run", () => {
    expect(groupInfo([tool("Bash", { command: "ls" }, "running")], false).running).toBe(false);
  });
});
