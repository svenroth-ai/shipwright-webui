/*
 * chat-models.test.ts — the model aliases the menu names (FR-01.86). Lines shaped like the `initialize` answer of CLI 2.1.353.
 */
import { describe, expect, it } from "vitest";

import { readModels } from "./chat-models.js";
import { ChatSession } from "./chat-session.js";
import { parseCliLine } from "./chat-protocol.js";

const answer = (models: unknown) => ({ models, commands: [], account: { email: "x@example.test" } });

describe("readModels", () => {
  it("keeps the alias and the resolved id, nothing else of an entry", () => { // @covers FR-01.86
    const got = readModels(answer([{ value: "sonnet", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5", description: "x" }, { value: "opus", resolvedModel: "claude-opus-5-5[1m]" }]));
    expect(got).toEqual([{ value: "sonnet", model: "claude-sonnet-5-5" }, { value: "opus", model: "claude-opus-5-5[1m]" }]);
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
