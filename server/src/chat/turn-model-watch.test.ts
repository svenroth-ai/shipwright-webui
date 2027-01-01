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
/** The same lines for a core that takes every model. */
const naming = (...all: Record<string, unknown>[]) => {
  const watch = modelWatch(true);
  return { alarms: all.map(watch).filter((a) => a !== null), models: watch.models() };
};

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
    const named = naming(...all);
    expect(named.alarms).toEqual([]);
    expect(named.models).toHaveLength(1); // the reported one, and no subagent's or auxiliary one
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

describe("a core that takes every model of a step", () => {
  // @covers FR-01.86
  it("fails nothing and names each model once: the reported one first, then by first appearance", () => {
    const usage = result("claude-haiku-5-5");
    const all = [init("claude-sonnet-5-5"), answer("claude-opus-5-5"), answer("claude-sonnet-5-5"), init("claude-fable-5-5[1m]"), answer("claude-opus-5-5"), usage];
    expect(naming(...all)).toEqual({ alarms: [], models: ["sonnet", "opus", "fable", "haiku"] });
  });

  // @covers FR-01.86
  it("counts no subagent's line and not the client's own", () => {
    const subagent = { ...answer("claude-opus-5-5"), parent_tool_use_id: "toolu_1" };
    expect(naming(init("claude-sonnet-5-5"), subagent, answer("<synthetic>")).models).toEqual(["sonnet"]);
  });

  // @covers FR-01.86
  it("still fails a start line without a model, and then has none to name", () => {
    expect(naming(init(""), answer("claude-opus-5-5"))).toEqual({ alarms: [expect.stringContaining("init message")], models: undefined });
  });

  // @covers FR-01.86
  it("names none without the capability", () => {
    const watch = modelWatch();
    watch(init("claude-sonnet-5-5"));
    expect(watch.models()).toBeUndefined();
  });

  // @covers FR-01.86
  it("keeps a second model until the answer is there, then judges it", () => {
    const run = () => {
      const watch = modelWatch(null);
      expect([watch(init("claude-sonnet-5-5")), watch(answer("claude-opus-5-5"))]).toEqual([null, null]);
      return watch;
    };
    const yes = run();
    expect(yes.answer(true)).toBeNull();
    expect(yes.models()).toEqual(["sonnet", "opus"]);
    const no = run();
    expect(no.models()).toEqual(["sonnet", "opus"]);
    expect(no.answer(false)).toContain("then ran opus");
    expect(no.models()).toBeUndefined();
  });

  // @covers FR-01.86
  it("names them where a second one ran and the answer is not there, and nothing where none ran", () => {
    const told: string[][] = [];
    const watch = modelWatch(null, (models) => told.push(models));
    watch(init("claude-sonnet-5-5"));
    expect(watch.models()).toBeUndefined();
    watch(answer("claude-opus-5-5"));
    watch(answer("claude-opus-5-5"));
    watch(answer("claude-haiku-5-5"));
    expect(watch.models()).toEqual(["sonnet", "opus", "haiku"]);
    expect(told).toEqual([["sonnet", "opus"], ["sonnet", "opus", "haiku"]]);
  });
});
