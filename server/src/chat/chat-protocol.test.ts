/*
 * chat-protocol.test.ts — the CLI wire format boundary (FR-01.86, AC-12, E-14,
 * E-19): every line the real CLI printed (fixtures recorded by the live contract
 * test) parses; what the engine writes is byte-exact; unknown input is a bounded
 * diagnostic, never an exception.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { machineDataIn } from "./chat-fixture-sanitize.js";
import {
  encodeAllow, encodeDeny, encodeInterrupt, encodeSetModel, encodeSetPermissionMode, encodeUserMessage, parseCliLine,
} from "./chat-protocol.js";
import { FIXTURE_DIR, fixtureEvents, fixtureLines } from "./chat-test-fixtures.js";

const NAMES = readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".stream.txt")).map((f) => f.replace(/\.stream\.txt$/, ""));

describe("chat-protocol: parse", () => {
  it.each(NAMES)("every recorded line of %s parses to a known event", (name) => { // @covers FR-01.86
    const bad = fixtureEvents(name).filter((e) => e.kind === "diagnostic");
    expect(bad).toEqual([]);
  });

  it("parses init, text deltas, a complete assistant line and the result with usage", () => { // @covers FR-01.86
    const events = fixtureEvents("turn-text");
    const init = events.find((e) => e.kind === "init");
    expect(init).toMatchObject({ kind: "init", permissionMode: "default" });
    expect(init?.kind === "init" && typeof init.model).toBe("string");
    expect(events.some((e) => e.kind === "stream" && e.event.type === "content_block_delta" && e.event.delta?.kind === "text")).toBe(true);
    expect(events.find((e) => e.kind === "assistant")).toMatchObject({ blocks: [{ type: "text", text: "ok" }] });
    const result = events.find((e) => e.kind === "result");
    expect(result).toMatchObject({ kind: "result", subtype: "success", isError: false });
    expect(result?.kind === "result" && result.usage.outputTokens).toBeGreaterThan(0);
  });

  it("parses a can_use_tool request with its tool, input, suggestions and tool_use_id", () => { // @covers FR-01.86
    const req = fixtureEvents("permission-allow").find((e) => e.kind === "permission_request");
    expect(req).toMatchObject({ kind: "permission_request", toolName: "Write" });
    expect(req?.kind === "permission_request" && Object.keys(req.input)).toContain("file_path");
    expect(req?.kind === "permission_request" && req.toolUseId).toMatch(/^toolu_/);
    expect(req?.kind === "permission_request" && Array.isArray(req.suggestions)).toBe(true);
  });

  it("parses tool results of the replayed user line, and the confirmation of set_model / set_permission_mode", () => { // @covers FR-01.86
    const results = fixtureEvents("permission-allow").filter((e) => e.kind === "user_replay").flatMap((e) => (e.kind === "user_replay" ? e.toolResults : []));
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]).toMatchObject({ isError: false });
    const mode = fixtureEvents("set-permission-mode").filter((e) => e.kind === "control_response" && e.response?.mode !== undefined);
    expect(mode.length).toBeGreaterThan(0);
    const model = fixtureEvents("set-model").find((e) => e.kind === "control_response" && typeof e.response?.model === "string");
    expect(model).toMatchObject({ ok: true });
  });

  it("ignores rate limit events and subagent streams, and a slash command replay stays a user replay", () => { // @covers FR-01.86
    expect(parseCliLine('{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}').kind).toBe("ignored");
    expect(parseCliLine('{"type":"stream_event","parent_tool_use_id":"toolu_1","event":{"type":"message_start","message":{"id":"m"}}}').kind).toBe("ignored");
    const replay = fixtureEvents("slash-command").find((e) => e.kind === "user_replay" && e.text?.includes("chat-contract-ping"));
    expect(replay).toBeDefined();
  });
});

describe("chat-protocol: unknown input is a bounded diagnostic (AC-12)", () => {
  const cases: [string, string][] = [
    ["not JSON", "this is not json"],
    ["an empty-ish garbage line", "{{{"],
    ["a JSON array", "[1,2,3]"],
    ["a JSON string", '"hello"'],
    ["an unknown type", '{"type":"from_the_future","x":1}'],
    ["an unknown system subtype", '{"type":"system","subtype":"brand_new_thing"}'],
    ["an unknown control_request subtype", '{"type":"control_request","request_id":"r1","request":{"subtype":"mystery"}}'],
    ["a control_request without a request id", '{"type":"control_request","request":{"subtype":"can_use_tool"}}'],
    ["an unknown stream event", '{"type":"stream_event","event":{"type":"brand_new_event"}}'],
    ["an assistant line without content", '{"type":"assistant","message":{}}'],
  ];
  it.each(cases)("%s -> diagnostic, no throw", (_name, line) => { // @covers FR-01.86
    expect(parseCliLine(line).kind).toBe("diagnostic");
  });

  it("keeps at most a short sample of an oversize line", () => { // @covers FR-01.86
    const ev = parseCliLine(`{"type":"from_the_future","pad":"${"x".repeat(100_000)}"}`);
    expect(ev.kind === "diagnostic" && ev.sample.length).toBeLessThanOrEqual(210);
  });
});

describe("chat-protocol: encode is byte-exact (boundary)", () => {
  it("encodes the user message exactly as the CLI expects", () => { // @covers FR-01.86
    expect(encodeUserMessage("hi")).toBe('{"type":"user","message":{"role":"user","content":"hi"},"parent_tool_use_id":null}\n');
  });
  it("encodes the control requests and responses exactly", () => { // @covers FR-01.86
    expect(encodeInterrupt("i1")).toBe('{"type":"control_request","request_id":"i1","request":{"subtype":"interrupt"}}\n');
    expect(encodeSetModel("m1", "sonnet")).toBe('{"type":"control_request","request_id":"m1","request":{"subtype":"set_model","model":"sonnet"}}\n');
    expect(encodeSetPermissionMode("p1", "plan")).toBe('{"type":"control_request","request_id":"p1","request":{"subtype":"set_permission_mode","mode":"plan"}}\n');
    expect(encodeDeny("r1", "no")).toBe('{"type":"control_response","response":{"subtype":"success","request_id":"r1","response":{"behavior":"deny","message":"no"}}}\n');
    expect(encodeAllow("r1", { a: 1 })).toBe('{"type":"control_response","response":{"subtype":"success","request_id":"r1","response":{"behavior":"allow","updatedInput":{"a":1}}}}\n');
    expect(encodeAllow("r1", { a: 1 }, [{ type: "setMode" }])).toContain('"updatedPermissions":[{"type":"setMode"}]');
  });
  it("round trip: the allow and deny we encode equal the echoes the real CLI printed", () => { // @covers FR-01.86
    for (const [name, decision] of [["permission-allow", "allow"], ["permission-deny", "deny"]] as const) {
      const req = fixtureEvents(name).find((e) => e.kind === "permission_request" && e.toolName === "Write");
      if (req?.kind !== "permission_request") throw new Error(`${name}: no Write request`);
      const echo = fixtureLines(name).map((l) => JSON.parse(l) as { type: string; response?: { request_id?: string } }).find((o) => o.type === "control_response" && o.response?.request_id === req.requestId);
      const ours = decision === "allow" ? encodeAllow(req.requestId, req.input) : encodeDeny(req.requestId, "The user denied this tool call.");
      expect(JSON.parse(ours)).toEqual(echo);
    }
  });
});

describe("chat fixtures carry no machine data (E-19)", () => {
  it.each(NAMES)("%s has no drive-letter or user-profile path", (name) => { // @covers FR-01.86
    expect(machineDataIn(readFileSync(path.join(FIXTURE_DIR, `${name}.stream.txt`), "utf8"))).toEqual([]);
  });
});
