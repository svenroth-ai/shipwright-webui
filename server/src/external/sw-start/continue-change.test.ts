/* A read that leads to no write still replaces what the task page holds of the change. Invented changes only. */
import { describe, expect, it, vi } from "vitest";

import { createSwContinue } from "./continue-change.js";

const change = { schema_version: 1, id: "one", next_step: "stop", run_active: false, question: { question: "Which colour?", answer_kind: "decision" } };

describe("going on with a 2.0 change", () => {
  // @covers FR-01.04
  it("hands the state it read to the task page when nothing is started", async () => {
    const changes = { expire: vi.fn(), replace: vi.fn() };
    const adder = { add: vi.fn() };
    const spawn = vi.fn(async () => ({ stdout: JSON.stringify(change), stderr: "", code: 0 }));
    const { continueChange } = createSwContinue({ changes, adder, spawn: spawn as never });
    const result = await continueChange({ id: "p1", path: "/p" }, "one", { question: "Another stop" });
    expect(result.error).toMatch(/has changed/);
    expect(changes.replace).toHaveBeenCalledWith("/p", change);
  });
});
