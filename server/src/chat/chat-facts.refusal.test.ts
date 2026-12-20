/*
 * chat-facts.refusal.test.ts - the terminal upgrade's chat verdict survives a failing settings read (FR-01.86 unit 4, R-16c, LOW 4).
 */
import { describe, expect, it } from "vitest";

import { createRefusalOf } from "./chat-facts.js";

describe("createRefusalOf", () => {
  // @covers FR-01.86
  it("reads the setting afresh, then answers the gate verdict", async () => {
    let reads = 0;
    const refusal = createRefusalOf(async () => { reads++; }, () => "chat_view");
    expect(await refusal({ taskId: "t1" })).toBe("chat_view");
    expect(reads).toBe(1);
  });

  // @covers FR-01.86
  it("when the fresh read throws the verdict is still answered (from the last known setting), never lost", async () => {
    const refusal = createRefusalOf(async () => { throw new Error("settings unreadable"); }, () => "chat_view");
    expect(await refusal({ taskId: "t1" })).toBe("chat_view");
    const quiet = createRefusalOf(async () => { throw new Error("x"); }, () => null);
    expect(await quiet({ taskId: "t1" })).toBeNull();
  });
});
