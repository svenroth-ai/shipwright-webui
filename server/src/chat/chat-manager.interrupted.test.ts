/*
 * chat-manager.interrupted.test.ts - stopping a chat mid-turn and opening it again says at once that the turn was
 * interrupted (FR-01.86): the manager hands the read its own child's exit, so the just written file is not another
 * Claude's. The clock never advances.
 */
import { describe, expect, it, vi } from "vitest";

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

describe("a start without a message that begins before the file has been read", () => {
  // @covers FR-01.86
  it("keeps the earlier conversation for a page that opens later, and looks at the cut off turn again", async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      const body = [
        { type: "user", message: { role: "user", content: "an earlier question" } },
        { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "tu1", name: "Read", input: {} }] } },
      ].map((o) => JSON.stringify(o)).join("\n") + "\n";
      h.deps.findSession = async () => ({ mtimeMs: 5, sizeBytes: body.length, path: "/x/s.jsonl" });
      h.deps.readTail = async () => ({ bytes: Buffer.from(body), size: body.length });
      let asked = 0; // the first answer takes a moment and says held, so the line has to come from the second look
      h.deps.sessionHeld = () => (asked++ === 0 ? new Promise<boolean>((r) => setTimeout(() => r(true), 50)) : Promise.resolve(false));
      const mgr = new ChatManager(h.deps);
      mgr.remote.noteSetting(true);
      const starting = mgr.startForRemote("t1");
      await vi.advanceTimersByTimeAsync(60);
      expect(await starting).toBe(true);
      const frames: ChatServerFrame[] = [];
      mgr.attach("t1", (f) => frames.push(f));
      const first = frames[0] as { type: string; items: { kind: string }[] };
      expect(first.type).toBe("snapshot");
      expect(first.items.map((i) => i.kind)).toEqual(["user", "tool"]);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(mgr.sessionOf("t1")!.meta().interrupted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
