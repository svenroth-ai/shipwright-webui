/* The watch on a step's model raises no alarm on a healthy client (FR-01.86). */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { modelWatch } from "./turn-model-watch.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);
const recorded = readdirSync(fileURLToPath(FIXTURES)).filter((n) => n.endsWith(".stream.txt"));
const lines = (name: string) => readFileSync(new URL(name, FIXTURES), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);

const init = (model: string) => ({ type: "system", subtype: "init", model });
const answer = (model: string) => ({ type: "assistant", message: { model } });
const counters = { input_tokens: 1, output_tokens: 1 };
const result = (model: string) => ({ type: "result", usage: counters, modelUsage: { [model]: { inputTokens: 1, outputTokens: 1 } } });
const alarms = (...all: Record<string, unknown>[]) => all.map(modelWatch()).filter((a) => a !== null);

describe("the model watch over every recorded client stream", () => {
  // @covers FR-01.86
  it("finds the recordings", () => {
    expect(recorded.length).toBeGreaterThanOrEqual(12);
  });

  // @covers FR-01.86
  it.each(recorded)("raises no alarm in %s", (name) => {
    const all = lines(name);
    expect(all.some((l) => l.type === "system" && l.subtype === "init")).toBe(true); // without a start line nothing is watched
    expect(alarms(...all)).toEqual([]);
  });
});

describe("a model of no known family", () => {
  // @covers FR-01.86
  it("is the same with or without the context-size suffix and the date, whichever line carries them", () => {
    expect(alarms(init("claude-new-6[1m]"), answer("claude-new-6"), result("claude-new-6-20270101"))).toEqual([]);
    expect(alarms(init("claude-new-6-20270101[1m]"), answer("claude-new-6"), result("claude-new-6[1m]"))).toEqual([]);
    expect(alarms(init("claude-new-6"), answer("claude-new-6-20270101[1m]"), init("claude-new-6[1m]"))).toEqual([]);
  });

  // @covers FR-01.86
  it("still differs from another model", () => {
    expect(alarms(init("claude-new-6[1m]"), answer("claude-new-7"))).toHaveLength(1);
    expect(alarms(init("claude-new-6"), result("claude-new-6-2027"))).toHaveLength(1);
  });
});
