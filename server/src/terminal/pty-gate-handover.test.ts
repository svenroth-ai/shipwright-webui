/*
 * pty-gate-handover.test.ts - while a chat <-> terminal handover of a task runs, no shell and no spawn is created
 * for it (FR-01.86 unit 4, R-3, R-14).
 */
import { afterEach, describe, expect, it } from "vitest";

import { beginHandover, endHandover } from "../chat/handover-set.js";
import { PtyCreateRefusedError } from "./pty-create-gate.js";
import { composeChatGate } from "./pty-gate-compose.js";
import { PtyManager, type PtyHandleApi } from "./pty-manager.js";

const fakePty = () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as PtyHandleApi;
const probe = { isLive: () => false, endTask: () => undefined };

afterEach(() => endHandover("t1"));

describe("the create gate during a handover", () => {
  // @covers FR-01.86
  it("refuses a shell and a spawn with view_switching, then allows them again", () => {
    const mgr = new PtyManager({ spawn: () => fakePty() });
    composeChatGate(mgr as never, probe);
    expect(mgr.refusesShellCreate("t1")).toBe(false);
    beginHandover("t1");
    expect(mgr.refusesShellCreate("t1")).toBe(true);
    let err: unknown;
    try { mgr.spawn("t1", { cwd: process.cwd(), shell: "bash" }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(PtyCreateRefusedError);
    expect((err as PtyCreateRefusedError).reason).toBe("view_switching");
    endHandover("t1");
    expect(() => mgr.spawn("t1", { cwd: process.cwd(), shell: "bash" })).not.toThrow();
  });

  // @covers FR-01.86
  it("another task is not affected", () => {
    const mgr = new PtyManager({ spawn: () => fakePty() });
    composeChatGate(mgr as never, probe);
    beginHandover("t1");
    expect(mgr.refusesShellCreate("t2")).toBe(false);
  });
});
