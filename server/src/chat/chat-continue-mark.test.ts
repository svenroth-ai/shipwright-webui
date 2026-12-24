/*
 * chat-continue-mark.test.ts — the "a turn was running" mark of the live record (FR-01.86, continue after a restart): set at the
 * CLI's init line, latched off by the user's stop, dropped at the result and where an own end is judged, kept by a server shutdown.
 */
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatLiveRecord } from "./chat-live-record.js";
import { captureLog, onDisk, pause, server, uuidOf, world } from "./chat-reconnect-test-deps.js";
import { sendAs } from "./chat-test-deps.js";

beforeEach(() => { captureLog(); });

const running = async (setting = false) => {
  const { h, at } = world("t1");
  const s = server(h, at, setting);
  await s.say("t1");
  const child = h.children[0]!;
  child.line(initLine({ session_id: uuidOf(1) }));
  await pause();
  await s.flush();
  return { h, at, s, child };
};
const mark = (at: string) => onDisk(at).chats.t1?.turn ?? false;

describe("the turn mark of the live record", () => {
  it("is set at the CLI's init line, not by the start itself", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const s = server(h, at, true);
    await s.say("t1");
    await s.flush();
    expect(mark(at)).toBe(false);
    h.children[0]!.line(initLine({ session_id: uuidOf(1) }));
    await pause();
    await s.flush();
    expect(mark(at)).toBe(true);
  });

  it("is dropped at the result", async () => { // @covers FR-01.86
    const { at, s, child } = await running();
    child.line(resultLine());
    await pause();
    await s.flush();
    expect(mark(at)).toBe(false);
  });

  it("is dropped as soon as the user's stop is written, and stays off while the CLI still prints the turn", async () => { // @covers FR-01.86
    const { at, s, child } = await running();
    await sendAs(s.mgr, "t1", { type: "stop" });
    await s.flush();
    expect(mark(at)).toBe(false);
    child.line({ type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "still" }] } });
    await pause();
    await s.flush();
    expect(mark(at)).toBe(false);
    child.line(resultLine({ subtype: "error_during_execution", is_error: true }));
    child.line(initLine({ session_id: uuidOf(1) })); // the next turn: the latch is gone
    await pause();
    await s.flush();
    expect(mark(at)).toBe(true);
  });

  it("is kept when the server shuts down", async () => { // @covers FR-01.86
    const { at, s } = await running();
    await s.stop();
    expect(mark(at)).toBe(true);
  });

  it("is kept at the raw exit and dropped once the end is judged to be the process's own", async () => { // @covers FR-01.86
    const { h, at } = world("t1");
    const s = server(h, at, true);
    s.mgr.lifecycle.use(s.record, { graceMs: 60 });
    await s.say("t1");
    h.children[0]!.line(initLine({ session_id: uuidOf(1) }));
    await pause();
    h.children[0]!.emitExit(1);
    await s.flush();
    expect(mark(at)).toBe(true);
    await pause(150);
    await s.flush();
    expect(onDisk(at).chats.t1).toMatchObject({ pid: null, exits: 1 });
    expect(mark(at)).toBe(false);
  });

  it("is written only when it flips", async () => { // @covers FR-01.86
    const { at, s, child } = await running();
    let writes = 0;
    const patch = s.record.patch.bind(s.record);
    s.record.patch = (id, part) => { if ("turn" in part) writes++; patch(id, part); };
    for (let i = 0; i < 3; i++) child.line({ type: "assistant", message: { id: `m${i}`, role: "assistant", content: [{ type: "text", text: "x" }] } });
    await pause();
    await s.flush();
    expect(writes).toBe(0);
    expect(mark(at)).toBe(true);
  });

  it("reads as no turn in a record written without the field", async () => { // @covers FR-01.86
    const { at } = await running();
    const state = onDisk(at);
    delete state.chats.t1!.turn;
    writeFileSync(at, JSON.stringify(state));
    expect(new ChatLiveRecord(at).snapshot().chats.t1!.turn).toBeUndefined();
  });
});
