/*
 * chat-models.test.ts — the model aliases the menu names (FR-01.86). Lines shaped like the `initialize` answer of CLI 2.1.353.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { forgetModels, isOfferedModel, survivesSpawn } from "./chat-known-models.js";

import { readModels } from "./chat-models.js";
import { ChatSession } from "./chat-session.js";
import { parseCliLine } from "./chat-protocol.js";

const answer = (models: unknown) => ({ models, commands: [], account: { email: "x@example.test" } });

describe("readModels", () => {
  it("keeps the alias, the resolved id and a plain display name, nothing else of an entry", () => { // @covers FR-01.86
    const got = readModels(answer([{ value: "sonnet", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5", description: "x" }, { value: "opus", resolvedModel: "claude-opus-5-5[1m]" }]));
    expect(got).toEqual([{ value: "sonnet", model: "claude-sonnet-5-5", name: "Sonnet 5.5" }, { value: "opus", model: "claude-opus-5-5[1m]" }]);
  });

  it("refuses what is not a list, drops bad entries and duplicates, and caps the count", () => { // @covers FR-01.86
    expect(readModels(null)).toBeNull();
    expect(readModels({ models: "x" })).toBeNull();
    expect(readModels(answer([{ value: "a b", resolvedModel: "ok" }, { value: "ok", resolvedModel: "<script>" }, { value: 5 }, null, { value: "x", resolvedModel: "y" }, { value: "x", resolvedModel: "z" }]))).toEqual([{ value: "x", model: "y" }]);
    expect(readModels(answer(Array.from({ length: 40 }, (_, i) => ({ value: `m${i}`, resolvedModel: `claude-m-${i}` }))))).toHaveLength(12);
  });

  it("the answer to initialize reaches the meta, and the meta carries nothing else of the answer", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const req = s.requestCommands();
    const id = (JSON.parse(req) as { request_id: string }).request_id;
    s.feed(parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: answer([{ value: "haiku", resolvedModel: "claude-haiku-5-5" }]) } })));
    expect(s.meta().models).toEqual([{ value: "haiku", model: "claude-haiku-5-5" }]);
    expect(JSON.stringify(s.meta())).not.toContain("example.test");
  });
});

describe("the list the CLI last reported is remembered in memory (O-3, O-6)", () => {
  beforeEach(forgetModels);
  afterEach(forgetModels);

  it("without a list the three fixed aliases are offered, and a fresh chat shows no list", () => { // @covers FR-01.86
    expect(["opus", "sonnet", "haiku"].every(isOfferedModel)).toBe(true);
    expect(isOfferedModel("fable")).toBe(false);
    expect(new ChatSession("fresh").meta().models).toBeUndefined();
  });

  it("after one chat heard the list, another chat that has no process yet carries it, and only listed aliases are offered", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    const id = (JSON.parse(s.requestCommands()) as { request_id: string }).request_id;
    s.feed(parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: answer([{ value: "default", resolvedModel: "claude-fable-5-2" }, { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2" }]) } })));
    expect(new ChatSession("t2").meta().models).toEqual([{ value: "default", model: "claude-fable-5-2" }, { value: "fable", model: "claude-fable-5-2", name: "Fable 5.2" }]);
    expect(isOfferedModel("fable")).toBe(true);
    expect(isOfferedModel("default")).toBe(false);
    expect(isOfferedModel("opus")).toBe(false);
  });

  const hear = (s: ChatSession, models: unknown) => {
    const id = (JSON.parse(s.requestCommands()) as { request_id: string }).request_id;
    s.feed(parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: answer(models) } })));
  };

  it("a chat is checked against its OWN list; the process-wide list is only for a chat that has none (fix round 2)", () => { // @covers FR-01.86
    const a = new ChatSession("a");
    hear(a, [{ value: "fable", resolvedModel: "claude-fable-5-2" }]);
    const b = new ChatSession("b");
    hear(b, [{ value: "opus", resolvedModel: "claude-opus-5-5" }]); // the last writer: the global list is now b's
    expect(isOfferedModel("fable", a.st.models)).toBe(true); // own alias, accepted after another chat replaced the global list
    expect(isOfferedModel("opus", a.st.models)).toBe(false);
    expect(isOfferedModel("fable", b.st.models)).toBe(false); // an alias only in the other chat's list is refused
    expect(isOfferedModel("opus", [])).toBe(true); // no list of its own: the global one
    expect(survivesSpawn("claude-fable-5-2", a.st.models)).toBe(true);
    expect(survivesSpawn("fable", b.st.models)).toBe(false);
  });
});
