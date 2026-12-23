/*
 * chat-manager.interrupted.test.ts - stopping a chat mid-turn and opening it again says at once that the turn was
 * interrupted (FR-01.86): the manager hands the read its own child's exit, so the just written file is not another
 * Claude's. The clock never advances.
 */
import { describe, expect, it } from "vitest";

import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatServerFrame } from "./chat-types.js";

const body = `${JSON.stringify({ type: "user", message: { role: "user", content: "a question" } })}\n`;

describe("a chat stopped mid-turn", () => {
  // @covers FR-01.86
  it("reads as interrupted in the first snapshot of the chat opened again", async () => {
    const h = harness();
    let written = false; // the session file appears with the child's first message
    h.deps.findSession = async () => (written ? { mtimeMs: h.state.clock, sizeBytes: body.length, path: "/x/s.jsonl" } : null);
    h.deps.readTail = async () => ({ bytes: Buffer.from(body), size: body.length });
    const mgr = new ChatManager(h.deps);
    await sendAs(mgr, "t1", { type: "send", text: "a question" });
    expect(h.children).toHaveLength(1);
    written = true;
    mgr.endTask("t1", "stopped");
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    expect(frames[0]).toMatchObject({ type: "snapshot", meta: { interrupted: true } });
    mgr.killAll();
  });
});
