/*
 * chat-driver.test.ts — the seam between the chat engine and a client program (FR-01.86): what a client does not
 * offer is not asked of it.
 */
import { describe, expect, it } from "vitest";

import type { ChatDriver } from "./chat-driver.js";
import { claudeDriver } from "./chat-driver-claude.js";
import { driverFor } from "./chat-drivers.js";
import { ChatSession } from "./chat-session.js";

const without = (...off: ("planApproval" | "takeBack" | "toolAccess")[]): ChatDriver => ({
  ...claudeDriver,
  capabilities: { ...claudeDriver.capabilities, ...Object.fromEntries(off.map((k) => [k, false])) },
});

describe("chat driver", () => {
  it("Claude offers everything the chat has and answers for every task", () => { // @covers FR-01.86
    const { modes, ...flags } = claudeDriver.capabilities;
    expect(modes.length).toBeGreaterThan(0);
    expect(Object.values(flags).every(Boolean)).toBe(true);
    expect(driverFor()).toBe(claudeDriver);
  });

  it("a client without a driver is refused, never given Claude's", () => { // @covers FR-01.86
    expect(driverFor({ runtime: "claude" })).toBe(claudeDriver);
    expect(driverFor({ runtime: "codex" }).client).toBe("codex");
    expect(driverFor({ runtime: "codex" })).not.toBe(driverFor({ runtime: "codex" })); // one per chat: it holds the thread
    expect(() => driverFor({ runtime: "codex", codexIntegrationMode: "codextender" })).toThrow(expect.objectContaining({ code: "codex_task" }));
    expect(() => driverFor({ runtime: "something-else" })).toThrow();
  });

  it("a client without take-back says so, and no cancel line is built", () => { // @covers FR-01.86
    const s = new ChatSession("t1", Date.now, without("takeBack"));
    expect(s.meta().takeBackUnavailable).toBe(true);
    s.addUserMessage("one");
    s.setStatus("running");
    s.addUserMessage("two");
    const waiting = s.items.find((i) => i.kind === "user" && i.queued)!;
    const answers: unknown[] = [];
    expect(s.msgs.takeBack.ask(waiting.id, "remove", (a) => answers.push(a), () => true)).toBeFalsy();
    expect(answers).toEqual([expect.objectContaining({ result: "unavailable" })]);
  });

  it("a client without tool access or plan approval is not asked for them", () => { // @covers FR-01.86
    const s = new ChatSession("t1", Date.now, without("planApproval", "toolAccess"));
    const written: string[] = [];
    s.bindTools(false, (l) => written.push(l));
    s.feed({ kind: "init", model: "m", mode: "default", sessionId: null, tools: [], inventory: { services: [{ name: "a", status: "pending" }] } });
    expect(written).toEqual([]);
    expect(() => s.decidePlan("req:x", true)).toThrow("unknown_item");
  });
});
