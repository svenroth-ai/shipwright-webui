/*
 * chat-session.safety.test.ts — what a permission suggestion may carry, a mode
 * reported by a status line, and queued messages across a result (FR-01.86, E-4).
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import { fixtureEvents } from "./chat-test-fixtures.js";

const request = (suggestions: unknown) => JSON.stringify({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Write", input: { file_path: "a" }, permission_suggestions: suggestions, tool_use_id: "toolu_1" } });
const suggestionsOf = (line: string): unknown => { const e = parseCliLine(line); return e.kind === "permission_request" ? e.suggestions : "not a request"; };
const init = (s: ChatSession) => s.feed({ kind: "init", model: "m", permissionMode: "default", sessionId: "s", capabilities: null });

describe("permission suggestions are session-scoped and mode-safe", () => {
  it("only suggestions with destination session are forwarded", () => { // @covers FR-01.86
    const session = { type: "addRules", destination: "session", rules: [] };
    expect(suggestionsOf(request([session, { type: "addRules", destination: "localSettings", rules: [] }, { type: "addRules", destination: "projectSettings", rules: [] }, { type: "addRules", destination: "userSettings", rules: [] }]))).toEqual([session]);
    expect(suggestionsOf(request([{ type: "addRules", destination: "localSettings", rules: [] }]))).toBeUndefined();
  });

  it("a setMode suggestion outside the mode allowlist is dropped, an allowed one stays", () => { // @covers FR-01.86
    const ok = { type: "setMode", mode: "acceptEdits", destination: "session" };
    expect(suggestionsOf(request([{ type: "setMode", mode: "bypassPermissions", destination: "session" }, ok]))).toEqual([ok]);
    expect(suggestionsOf(request([{ type: "setMode", mode: "bypassPermissions", destination: "session" }]))).toBeUndefined();
  });
});

describe("a status line that reports the mode", () => {
  it("is confirmed into the meta, and bypassPermissions ends the session as on init", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    expect(s.feed(parseCliLine(JSON.stringify({ type: "system", subtype: "status", permissionMode: "plan" })))).toBeNull();
    expect(s.meta().mode).toBe("plan");
    expect(s.feed(parseCliLine(JSON.stringify({ type: "system", subtype: "status", permissionMode: "bypassPermissions" })))).toMatchObject({ fatal: "bypass_detected" });
  });

  it("a status line without a mode carries only the compaction status, and one with a mode carries both", () => { // @covers FR-01.86
    expect(parseCliLine(JSON.stringify({ type: "system", subtype: "status", status: "compacting" }))).toEqual({ kind: "compaction", on: true });
    expect(parseCliLine(JSON.stringify({ type: "system", subtype: "status", status: null, compact_result: "success" }))).toEqual({ kind: "compaction", on: false });
    expect(parseCliLine(JSON.stringify({ type: "system", subtype: "status", status: "compacting", permissionMode: "plan" }))).toEqual({ kind: "mode_status", permissionMode: "plan", compacting: true });
    expect(parseCliLine(JSON.stringify({ type: "system", subtype: "status", permissionMode: "plan" }))).toEqual({ kind: "mode_status", permissionMode: "plan", compacting: false });
  });
});

describe("queued user messages", () => {
  it("a result does not unflag a message the CLI has not started; its replay does", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    s.addUserMessage("first");
    s.feed({ kind: "user_replay", text: "first", toolResults: [] });
    s.addUserMessage("second"); // sent while running: queued
    s.feed({ kind: "result", subtype: "success", isError: false, usage: { inputTokens: 0, outputTokens: 0 } as never, costUsd: 0, durationMs: 1, text: null });
    expect(s.items.filter((i) => i.kind === "user").map((i) => (i as { queued?: boolean }).queued)).toEqual([false, true]);
    s.feed({ kind: "user_replay", text: "second", toolResults: [] });
    expect(s.items.filter((i) => i.kind === "user").map((i) => (i as { queued?: boolean }).queued)).toEqual([false, false]);
  });

  it("an interrupt does not clear the queue (unproven against the CLI); the replay or the end does", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    s.addUserMessage("first");
    s.addUserMessage("second");
    s.interrupt();
    expect(s.items.filter((i) => i.kind === "user").every((i) => (i as { queued?: boolean }).queued === true)).toBe(true);
    s.end("closed");
    expect(s.items.some((i) => i.kind === "user" && i.queued)).toBe(false);
  });
});

describe("request ids and the mode status", () => {
  it("a request whose id equals an existing tool item id is shown as pending, a duplicate of a pending one is dropped", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    s.add({ kind: "tool", id: "toolu_1", name: "Read", input: {}, status: "running" });
    const ev = parseCliLine(request(undefined).replace('"r1"', '"toolu_1"'));
    s.feed(ev);
    expect(s.getItem("req:toolu_1")).toMatchObject({ kind: "permission", state: "pending" });
    expect(s.getItem("toolu_1")).toMatchObject({ kind: "tool" });
    const before = s.items.length;
    s.feed(ev);
    expect(s.items).toHaveLength(before);
    const line = JSON.parse(s.decidePermission("req:toolu_1", "allow")) as { response: { request_id: string } };
    expect(line.response.request_id).toBe("toolu_1");
  });

  it("an unknown mode in a status line becomes null, like on init", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    s.feed(parseCliLine(JSON.stringify({ type: "system", subtype: "status", permissionMode: "plan" })));
    s.feed(parseCliLine(JSON.stringify({ type: "system", subtype: "status", permissionMode: "dontAsk" })));
    expect(s.meta().mode).toBeNull();
  });
});

describe("an interrupted turn keeps printing", () => {
  it("the answer shows once with its full text and is done after the result", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const events = fixtureEvents("interrupt");
    for (const ev of events.slice(0, 13)) s.feed(ev); // up to our interrupt request
    s.interrupt();
    for (const ev of events.slice(13)) s.feed(ev); // the CLI still prints the complete assistant line and the block stop
    const texts = s.items.filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ done: true });
    expect((texts[0] as { text: string }).text.length).toBeGreaterThan(20);
    expect(s.meta().status).toBe("idle");
  });
});

describe("a repeated request id", () => {
  it("after it was decided adds no second item and no item_added", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    init(s);
    const ev = parseCliLine(request(undefined));
    s.feed(ev);
    s.decidePermission("req:r1", "allow");
    const added: string[] = [];
    s.subscribe((f) => { if (f.type === "item_added") added.push(f.item.id); });
    const before = s.items.length;
    s.feed(ev);
    expect(s.items).toHaveLength(before);
    expect(added).toEqual([]);
  });
});
