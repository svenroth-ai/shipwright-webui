/* The Stop of a 2.0 chat: `sw stop` first, then the step's client is ended (FR-01.86). */
import { describe, expect, it, vi } from "vitest";

import { getSharedSwChangeReader, type SwChangeDetail } from "../core/sw-change-reader.js";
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
  /** A page holds the change, so it names the running step. */
  onPage?: boolean;
  /** Runs while `sw stop` works, before it answers. */
  during?: (turns: ReturnType<typeof createSwRunningTurns>) => void;
}

function setup({ step = "implement", capable = true, answer = { requested: true }, during, onPage = false }: Setup = {}) {
  const log: string[] = [];
  const turns = createSwRunningTurns(() => 0);
  turns.begin(TASK, () => capable);
  const change = { schema_version: 1, id: "c", run_active: true, steps: [{ step, result: "runner-started", time: "1970-01-01T00:00:01Z" }] } as SwChangeDetail;
  /** The sentence the views get, as the real flow remembers it. */
  const said: Array<string | undefined> = [];
  const stop = createSwChatStop({
    getProjectById: () => project,
    turns,
    held: () => (onPage ? change : null),
    flow: {
      readChange: async () => { log.push("read"); return change; },
      requestStop: async (_p, _c, waiting) => {
        log.push("sw stop");
        await new Promise((r) => setTimeout(r, 5));
        during?.(turns);
        log.push("sw stop answered");
        const ended = answer.requested && !answer.error && waiting?.endStep?.end() === true;
        if (answer.requested) said.push(ended ? waiting?.endStep?.says : waiting?.says);
        log.push("change read again");
        return { message: "sw's sentence", ...answer };
      },
    },
  });
  const handle = { interrupt: (reason: string) => { log.push(`interrupt: ${reason}`); return true; } } as TurnHandle;
  return { log, said, press: () => stop(TASK, handle) };
}

describe("stop of a 2.0 chat", () => {
  // @covers FR-01.86
  it("ends the step once the stop is accepted, before the change is read again", async () => {
    const t = setup();
    await expect(t.press()).resolves.toBeNull();
    expect(t.log).toEqual(["read", "sw stop", "sw stop answered", `interrupt: ${SW_STOP_REASON}`, "change read again"]);
    expect(t.said).toEqual([SW_STOPPING_NOW]);
  });

  // @covers FR-01.86
  it("reads nothing before the stop where the held change names the running step", async () => {
    const t = setup({ onPage: true });
    await expect(t.press()).resolves.toBeNull();
    expect(t.log[0]).toBe("sw stop");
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
    // A step that was over when the stop was accepted is not said to be stopping.
    expect(next.said).toEqual([undefined]);
  });

  // @covers FR-01.86
  it("requests a stop after the step for the sync step and does not end it", async () => {
    const t = setup({ step: "sync" });
    await expect(t.press()).resolves.toBeNull();
    expect(t.log).toEqual(["read", "sw stop", "sw stop answered", "change read again"]);
    expect(t.said).toEqual([SW_STOPPING_AFTER]);
  });

  // @covers FR-01.86
  it("answers as before, at once and asking nothing, where the core is not known to take an interrupted step", async () => {
    const t = setup({ capable: false });
    await expect(t.press()).resolves.toMatchObject({ code: "sw_refused", message: SW_STOP_RUN });
    expect(t.log).toEqual([]);
  });

  // @covers FR-01.86
  it("sends one stop for two presses", async () => {
    const t = setup();
    await Promise.all([t.press(), t.press()]);
    expect(t.log.filter((l) => l === "sw stop")).toHaveLength(1);
    expect(t.log.filter((l) => l.startsWith("interrupt"))).toHaveLength(1);
  });
});

describe("stop of a 2.0 chat and what the pages hold", () => {
  // @covers FR-01.86
  it("does not drop the held change, so the page never stands empty", async () => {
    const expire = vi.spyOn(getSharedSwChangeReader(), "expire");
    await setup().press();
    expect(expire).not.toHaveBeenCalled();
    expire.mockRestore();
  });
});
