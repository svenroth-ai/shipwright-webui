/*
 * chat-protocol-status.test.ts — the CLI's task and status lines (FR-01.86, E-1, E-13).
 *
 * Captured: `task_started`, `task_updated`, `task_notification` (fixtures/agent-task.stream.txt) and
 * `background_tasks_changed` (fixtures/background-shell.stream.txt), both recorded from CLI 2.1.353 by the live contract test.
 * Constructed from the field lists of the spec, NOT captured: `task_progress`, `tool_progress`, `permission_check_status`;
 * and the malformed variants. `task_summary` and `post_turn_summary` follow the shapes the operator saw in a real session.
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { fixtureEvents } from "./chat-test-fixtures.js";

const parse = (o: unknown) => parseCliLine(JSON.stringify(o));

describe("chat-protocol: task lines", () => {
  it("parses the captured agent task: started, updated, notification", () => { // @covers FR-01.86
    const tasks = fixtureEvents("agent-task").filter((e) => e.kind === "task");
    expect(tasks.map((t) => t.kind === "task" && t.phase)).toEqual(["started", "updated", "notification"]);
    const started = tasks[0];
    expect(started).toMatchObject({ kind: "task", taskId: expect.any(String), toolUseId: expect.stringMatching(/^toolu_/), patch: { type: "agent", status: "running", background: false, subagentType: "general-purpose" } });
    expect(tasks[1]).toMatchObject({ phase: "updated", toolUseId: null, patch: { status: "completed" } });
    expect(tasks[2]).toMatchObject({ phase: "notification", patch: { status: "completed", summary: "ok", toolUses: 0, durationMs: expect.any(Number) } });
  });

  it("parses the captured background shell list and its task", () => { // @covers FR-01.86
    const events = fixtureEvents("background-shell");
    const list = events.find((e) => e.kind === "background_tasks");
    expect(list).toMatchObject({ tasks: [{ type: "shell", description: expect.any(String) }] });
    expect(events.find((e) => e.kind === "task")).toMatchObject({ phase: "started", patch: { type: "shell", background: true } });
  });

  it("parses task_progress with usage and the last tool (constructed)", () => { // @covers FR-01.86
    const ev = parse({ type: "system", subtype: "task_progress", task_id: "a1", tool_use_id: "toolu_1", description: "Check the readme", usage: { total_tokens: 1200, tool_uses: 2, duration_ms: 900 }, last_tool_name: "Read" });
    expect(ev).toEqual({ kind: "task", phase: "progress", taskId: "a1", toolUseId: "toolu_1", patch: { description: "Check the readme", lastTool: "Read", toolUses: 2, totalTokens: 1200, durationMs: 900 } });
  });

  it("maps statuses: completed, failed, killed/stopped/cancelled to stopped, anything else to running (R-11)", () => { // @covers FR-01.86
    const status = (s: string) => parse({ type: "system", subtype: "task_updated", task_id: "a1", patch: { status: s } });
    expect(status("completed")).toMatchObject({ patch: { status: "completed" } });
    expect(status("failed")).toMatchObject({ patch: { status: "failed" } });
    for (const s of ["killed", "stopped", "cancelled"]) expect(status(s)).toMatchObject({ patch: { status: "stopped" } });
    expect(status("pending")).toMatchObject({ patch: { status: "running" } });
    expect((parse({ type: "system", subtype: "task_updated", task_id: "a1", patch: {} }) as { patch: object }).patch).toEqual({});
  });

  it("clips the description to one short line and the summary to the tool-result limit", () => { // @covers FR-01.86
    const ev = parse({ type: "system", subtype: "task_notification", task_id: "a1", status: "completed", summary: "x".repeat(70_000) });
    expect(ev.kind === "task" && (ev.patch.summary ?? "").length).toBeLessThan(66_000);
    const d = parse({ type: "system", subtype: "task_started", task_id: "a1", tool_use_id: "t", description: `${"y".repeat(500)}\nsecond` });
    expect(d.kind === "task" && (d.patch.description ?? "").length).toBeLessThanOrEqual(203);
    expect(d.kind === "task" && d.patch.description).not.toContain("\n");
  });

  it("malformed task lines become a diagnostic or lose the bad field, never an exception", () => { // @covers FR-01.86
    expect(parse({ type: "system", subtype: "task_started", description: "no id" }).kind).toBe("diagnostic");
    expect(parse({ type: "system", subtype: "task_started", task_id: 7 }).kind).toBe("diagnostic");
    const odd = parse({ type: "system", subtype: "task_progress", task_id: "a1", description: 5, usage: { total_tokens: "many", tool_uses: -1 }, last_tool_name: {} });
    expect(odd).toMatchObject({ kind: "task", patch: {} });
    expect(odd.kind === "task" && Object.keys(odd.patch)).toEqual([]);
    expect(parse({ type: "system", subtype: "task_notification", task_id: "a1", summary: 3, status: null })).toMatchObject({ kind: "task", patch: {} });
    expect(parse({ type: "system", subtype: "task_updated", task_id: "a1", patch: "done" })).toMatchObject({ kind: "task", patch: {} });
  });
});

describe("chat-protocol: background list, activity and ignored lines", () => {
  it("keeps at most 20 entries, unique by task id, and drops what is not an object", () => { // @covers FR-01.86
    const tasks = Array.from({ length: 30 }, (_, i) => ({ task_id: `b${i}`, task_type: "local_bash", description: `d${i}` }));
    const ev = parse({ type: "system", subtype: "background_tasks_changed", tasks: [...tasks, tasks[0], 5, null, { task_id: "" }] });
    expect(ev.kind === "background_tasks" && ev.tasks).toHaveLength(20);
    expect(parse({ type: "system", subtype: "background_tasks_changed", tasks: [] })).toEqual({ kind: "background_tasks", tasks: [] });
    expect(parse({ type: "system", subtype: "background_tasks_changed", tasks: "x" }).kind).toBe("diagnostic");
    expect(parse({ type: "system", subtype: "background_tasks_changed" }).kind).toBe("ignored");
  });

  it("task_summary gives the text, null for null, empty or a wrong type", () => { // @covers FR-01.86
    expect(parse({ type: "system", subtype: "task_summary", detail: "Writing test.txt" })).toEqual({ kind: "activity", text: "Writing test.txt" });
    for (const detail of [null, "", 4, undefined]) expect(parse({ type: "system", subtype: "task_summary", detail })).toEqual({ kind: "activity", text: null });
  });

  it("tool_progress, permission_check_status and post_turn_summary are known and ignored", () => { // @covers FR-01.86
    expect(parse({ type: "tool_progress", tool_use_id: "t", tool_name: "Bash" }).kind).toBe("ignored");
    expect(parse({ type: "system", subtype: "permission_check_status", tool_use_id: "t", status: "checking" }).kind).toBe("ignored");
    expect(parse({ type: "system", subtype: "post_turn_summary", summarizes_uuid: "u", status_category: "completed", status_detail: "d", needs_action: "" }).kind).toBe("ignored");
  });
});
