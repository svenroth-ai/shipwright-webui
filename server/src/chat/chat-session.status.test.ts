/*
 * chat-session.status.test.ts — task linking, background list, activity text, quiet unknown lines (FR-01.86, E-3, E-8, R-10..R-13).
 * Lines marked "constructed" follow the field lists of the spec; the agent and shell runs come from the recorded fixtures.
 */
import { describe, expect, it } from "vitest";

import { STUB_RESULT, measure } from "./chat-budget.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import { fixtureEvents } from "./chat-test-fixtures.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

const feedJson = (s: ChatSession, ...lines: unknown[]) => { for (const l of lines) s.feed(parseCliLine(JSON.stringify(l))); };
const tool = (s: ChatSession, id: string) => s.getItem(id) as Extract<ChatItem, { kind: "tool" }>;
const START = (id: string, name = "Agent") => ({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id, name, input: { description: "Check" } }] } });
const RESULT = { type: "result", subtype: "success", is_error: false, usage: {} };

describe("chat-session: tasks (E-3, R-10)", () => {
  it("links a recorded agent run to its tool item: running, then completed with the summary", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    for (const ev of fixtureEvents("agent-task")) s.feed(ev);
    const t = s.items.find((i) => i.kind === "tool" && i.name === "Agent") as Extract<ChatItem, { kind: "tool" }>;
    expect(t.task).toMatchObject({ type: "agent", status: "completed", summary: "ok", description: expect.any(String) });
    expect(t.result).toContain("Subagent hand-back"); // what the agent returned stays the tool's own result
  });

  it("task_updated carries only the task id: the remembered link finds the item", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, START("toolu_a"), { type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "toolu_a", description: "Check", task_type: "local_agent" },
      { type: "system", subtype: "task_updated", task_id: "k1", patch: { status: "failed" } });
    expect(tool(s, "toolu_a").task).toMatchObject({ taskId: "k1", status: "failed", description: "Check" });
  });

  it("the link outlives the turn: started, result, then a notification still patches the item (R-10)", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, START("toolu_a"), { type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "toolu_a", description: "Check", task_type: "local_agent", is_backgrounded: true }, RESULT,
      { type: "system", subtype: "task_updated", task_id: "k1", patch: { status: "completed" } },
      { type: "system", subtype: "task_notification", task_id: "k1", tool_use_id: "toolu_a", status: "completed", summary: "late answer" });
    expect(tool(s, "toolu_a").task).toMatchObject({ status: "completed", summary: "late answer" });
  });

  it("a turn's end does not mark a running task's tool item as error; the task's final line settles it (X-3)", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, START("toolu_a"), { type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "toolu_a", description: "Check", task_type: "local_agent", is_backgrounded: true }, RESULT);
    expect(tool(s, "toolu_a").status).toBe("running");
    feedJson(s, { type: "system", subtype: "task_notification", task_id: "k1", tool_use_id: "toolu_a", status: "completed", summary: "done" });
    expect(tool(s, "toolu_a")).toMatchObject({ status: "done", task: { status: "completed" } });
    const f = new ChatSession("t2");
    feedJson(f, START("toolu_b"), { type: "system", subtype: "task_started", task_id: "k2", tool_use_id: "toolu_b", description: "Check", task_type: "local_agent" }, RESULT,
      { type: "system", subtype: "task_updated", task_id: "k2", patch: { status: "failed" } });
    expect(tool(f, "toolu_b")).toMatchObject({ status: "error", task: { status: "failed" } });
  });

  it("a turn's end leaves a running task alone; the session's end stops it and empties the list", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, START("toolu_a"), { type: "system", subtype: "task_started", task_id: "k1", tool_use_id: "toolu_a", description: "Check", task_type: "local_agent" },
      { type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1", task_type: "local_bash", description: "Dev server" }] }, RESULT);
    expect(tool(s, "toolu_a").task?.status).toBe("running");
    expect(s.meta().background).toHaveLength(1);
    s.end("closed");
    expect(tool(s, "toolu_a")).toMatchObject({ status: "done", task: { status: "stopped" } }); // D-6: the item is settled with its task
    expect(s.meta().background).toEqual([]);
    feedJson(s, { type: "system", subtype: "task_updated", task_id: "k1", patch: { status: "completed" } }); // the link is gone with the session
    expect(tool(s, "toolu_a").task?.status).toBe("stopped");
  });

  it("a task line for an unknown tool item changes nothing and emits no frame", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const frames: ChatServerFrame[] = [];
    s.subscribe((f) => frames.push(f));
    const before = frames.length;
    feedJson(s, { type: "system", subtype: "task_started", task_id: "k9", tool_use_id: "nope", description: "x", task_type: "local_agent" }, { type: "system", subtype: "task_updated", task_id: "k9", patch: { status: "completed" } });
    expect(frames.length).toBe(before);
    expect(s.items).toEqual([]);
  });

  it("holds 64 links, oldest dropped first", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    for (let i = 0; i < 66; i++) feedJson(s, START(`toolu_${i}`), { type: "system", subtype: "task_started", task_id: `k${i}`, tool_use_id: `toolu_${i}`, description: "d", task_type: "local_agent" });
    feedJson(s, { type: "system", subtype: "task_updated", task_id: "k0", patch: { status: "completed" } }, { type: "system", subtype: "task_updated", task_id: "k65", patch: { status: "completed" } });
    expect(tool(s, "toolu_0").task?.status).toBe("running"); // dropped
    expect(tool(s, "toolu_65").task?.status).toBe("completed");
  });

  it("counts what an agent returned in the size budget and stubs it like a tool result (R-12)", () => { // @covers FR-01.86
    const item: ChatItem = { kind: "tool", id: "x", name: "Agent", input: {}, status: "done", task: { taskId: "k", type: "agent", description: "d", status: "completed", summary: "s".repeat(1000) } };
    expect(measure(item)).toBeGreaterThanOrEqual(1000);
    expect(STUB_RESULT).toContain("dropped");
  });
});

describe("chat-session: background list and activity (E-3, AC 10, AC 11)", () => {
  it("shows the recorded shell after the turn and drops it when the list empties", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    for (const ev of fixtureEvents("background-shell")) s.feed(ev);
    expect(s.meta().status).toBe("idle");
    expect(s.meta().background).toMatchObject([{ type: "shell", description: expect.any(String) }]);
    feedJson(s, { type: "system", subtype: "background_tasks_changed", tasks: [] });
    expect(s.meta().background).toEqual([]);
  });

  it("task_summary sets the activity, null clears it, and a turn's end clears it", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const statuses: (string | null | undefined)[] = [];
    s.subscribe((f) => f.type === "status" && statuses.push(f.meta.activity));
    s.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });
    feedJson(s, { type: "system", subtype: "task_summary", detail: "Writing test.txt" });
    expect(s.meta().activity).toBe("Writing test.txt");
    feedJson(s, { type: "system", subtype: "task_summary", detail: null });
    expect(s.meta().activity).toBeNull();
    feedJson(s, { type: "system", subtype: "task_summary", detail: "Again" }, RESULT);
    expect(s.meta().activity).toBeNull();
    expect(statuses).toContain("Writing test.txt");
  });

  it("an activity text that arrives while the chat is idle is ignored, and a new turn starts without the old text (C-5)", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "system", subtype: "task_summary", detail: "Background agent text" });
    expect(s.meta().activity).toBeNull();
    s.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });
    feedJson(s, { type: "system", subtype: "task_summary", detail: "Mid turn" });
    expect(s.meta().activity).toBe("Mid turn");
    s.setStatus("idle"); // the turn ended without a result line reaching us
    s.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });
    expect(s.meta().activity).toBeNull();
  });

  it("a damaged bridge_state line with an address makes no notice that contains it (D-3)", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "system", subtype: "bridge_state", session_url: "https://claude.ai/code/session_FIXTURE" });
    expect(JSON.stringify(s.items)).not.toContain("claude.ai");
    expect(JSON.stringify(s.meta())).not.toContain("claude.ai");
  });

  it("an unchanged background list or activity sends no frame", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "system", subtype: "task_summary", detail: "same" });
    const frames: ChatServerFrame[] = [];
    s.subscribe((f) => frames.push(f));
    const n = frames.length;
    feedJson(s, { type: "system", subtype: "task_summary", detail: "same" }, { type: "system", subtype: "background_tasks_changed", tasks: [] });
    expect(frames.length).toBe(n);
  });
});

describe("chat-session: unknown lines stay quiet (E-8, R-13, AC 12)", () => {
  const notices = (s: ChatSession) => s.items.filter((i): i is Extract<ChatItem, { kind: "notice" }> => i.kind === "notice");

  it("known status lines raise no notice at all", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "tool_progress", tool_use_id: "t", tool_name: "Bash" }, { type: "system", subtype: "permission_check_status", tool_use_id: "t", status: "checking" }, { type: "system", subtype: "post_turn_summary", summarizes_uuid: "u" });
    expect(notices(s)).toEqual([]);
    expect(s.meta().unknownLines).toBe(0);
  });

  it("an unknown status line is noted once per kind as an info line without its content; the counter counts every line", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "system", subtype: "brand_new", secret: "SECRET-CONTENT" }, { type: "system", subtype: "brand_new" }, { type: "system", subtype: "other_new" }, { type: "from_the_future" }, { type: "from_the_future" });
    const n = notices(s);
    expect(n).toHaveLength(3);
    expect(n.every((x) => x.level === "info" && !x.text.includes("SECRET-CONTENT"))).toBe(true);
    expect(n[0]?.text).toContain("status line this version does not know");
    expect(s.meta().unknownLines).toBe(5);
  });

  it("a damaged line and an unknown request keep their warning, and the request names its subtype", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.feed(parseCliLine("not json at all"));
    s.feed(parseCliLine(JSON.stringify({ type: "control_request", request_id: "r1", request: { subtype: "future_ask" } })));
    const n = notices(s);
    expect(n).toHaveLength(2);
    expect(n.every((x) => x.level === "warn")).toBe(true);
    expect(n[1]?.text).toContain("future_ask");
  });

  it("a session that ended notes a kind again after it was revived", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feedJson(s, { type: "system", subtype: "brand_new" });
    s.end("closed");
    s.revive();
    feedJson(s, { type: "system", subtype: "brand_new" });
    expect(notices(s).filter((x) => x.text.includes("status line"))).toHaveLength(2);
  });
});
