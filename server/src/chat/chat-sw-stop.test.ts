/* The Stop of a 2.0 chat: `sw stop` first, then the step's client is ended (FR-01.86). */
import { describe, expect, it } from "vitest";

import type { SwChangeDetail } from "../core/sw-change-reader.js";
import { createSwRunningTurns } from "../core/sw-stop-now.js";
import { createSwChatStop, SW_STOP_REASON, SW_STOPPING_AFTER, SW_STOPPING_NOW } from "./chat-sw-stop.js";
import { SW_STOP_RUN } from "./chat-sw.js";
import type { TurnHandle } from "./turn-runner.js";

const TASK = "sw:p:c";
const project = { id: "p", path: "/project", settings: { shipwrightVersion: "2.0" } } as never;

interface Setup {
  step?: string;
  capable?: boolean;
  answer?: { requested: boolean; error?: string };
  /** Runs while `sw stop` works, before it answers. */
  during?: (turns: ReturnType<typeof createSwRunningTurns>) => void;
}

function setup({ step = "implement", capable = true, answer = { requested: true }, during }: Setup = {}) {
  const log: string[] = [];
  const turns = createSwRunningTurns(() => 0);
  turns.begin(TASK, Promise.resolve(capable));
  const change = { schema_version: 1, id: "c", run_active: true, steps: [{ step, result: "runner-started", time: "1970-01-01T00:00:01Z" }] } as SwChangeDetail;
  const stop = createSwChatStop({
    getProjectById: () => project,
    turns,
    flow: {
      readChange: async () => { log.push("read"); return change; },
      requestStop: async (_p, _c, waiting) => {
        log.push(`sw stop: ${waiting?.says}`);
        await new Promise((r) => setTimeout(r, 5));
        during?.(turns);
        log.push("sw stop answered");
        return { message: "sw's sentence", ...answer };
      },
    },
  });
  const handle = { interrupt: (reason: string) => { log.push(`interrupt: ${reason}`); return true; } } as TurnHandle;
  return { log, press: () => stop(TASK, handle) };
}

describe("stop of a 2.0 chat", () => {
  // @covers FR-01.86
  it("ends the step only after the stop is requested and accepted", async () => {
    const t = setup();
    await expect(t.press()).resolves.toBeNull();
    expect(t.log).toEqual(["read", `sw stop: ${SW_STOPPING_NOW}`, "sw stop answered", `interrupt: ${SW_STOP_REASON}`]);
  });

  // @covers FR-01.86
  it("leaves the step running when the stop was refused, not held by the loop, or the step is over", async () => {
    const refused = setup({ answer: { requested: false, error: "No run is working on this change." } });
    await expect(refused.press()).resolves.toMatchObject({ code: "sw_refused", message: "No run is working on this change." });
    const recorded = setup({ answer: { requested: false } });
    await expect(recorded.press()).resolves.toBeNull();
    const next = setup({ during: (turns) => { turns.begin(TASK, Promise.resolve(true)); } });
    await expect(next.press()).resolves.toBeNull();
    for (const t of [refused, recorded, next]) expect(t.log.join()).not.toContain("interrupt");
  });

  // @covers FR-01.86
  it("requests a stop after the step for the sync step and does not end it", async () => {
    const t = setup({ step: "sync" });
    await expect(t.press()).resolves.toBeNull();
    expect(t.log).toEqual(["read", `sw stop: ${SW_STOPPING_AFTER}`, "sw stop answered"]);
  });

  // @covers FR-01.86
  it("answers as before, asking nothing, where the core does not take an interrupted step", async () => {
    const t = setup({ capable: false });
    await expect(t.press()).resolves.toMatchObject({ code: "sw_refused", message: SW_STOP_RUN });
    expect(t.log).toEqual([]);
  });

  // @covers FR-01.86
  it("sends one stop for two presses", async () => {
    const t = setup();
    await Promise.all([t.press(), t.press()]);
    expect(t.log.filter((l) => l.startsWith("sw stop:"))).toHaveLength(1);
    expect(t.log.filter((l) => l.startsWith("interrupt"))).toHaveLength(1);
  });
});
