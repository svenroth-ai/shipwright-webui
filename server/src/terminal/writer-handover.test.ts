/*
 * writer-handover.test.ts — the pure handover decision (FR-01.28).
 */

import { describe, expect, it, vi } from "vitest";

import { handOverWriter, type WriterSlotEntry } from "./writer-handover.js";
import type { ConnectionSubscription } from "./pty-manager.js";

function sub(): ConnectionSubscription & { promoted: ReturnType<typeof vi.fn>; demoted: ReturnType<typeof vi.fn> } {
  const promoted = vi.fn();
  const demoted = vi.fn();
  return { onData: () => undefined, onPromoteToWriter: promoted, onDemoteToReader: demoted, promoted, demoted };
}

function entryOf(writer: unknown, conns: Array<[unknown, ConnectionSubscription]>): WriterSlotEntry {
  return { writer, connSubs: new Map(conns) };
}

describe("handOverWriter", () => {
  // @covers FR-01.28
  it("moves the slot to the taker and notifies both sides once", () => {
    const a = sub();
    const b = sub();
    const e = entryOf("A", [["A", a], ["B", b]]);
    expect(handOverWriter(e, "B")).toBe("taken");
    expect(e.writer).toBe("B");
    expect(b.promoted).toHaveBeenCalledTimes(1);
    expect(a.demoted).toHaveBeenCalledTimes(1);
    expect(a.promoted).not.toHaveBeenCalled();
    expect(b.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("E-1: the current writer taking over itself changes nothing and sends nothing", () => {
    const a = sub();
    const e = entryOf("A", [["A", a]]);
    expect(handOverWriter(e, "A")).toBe("already-writer");
    expect(e.writer).toBe("A");
    expect(a.promoted).not.toHaveBeenCalled();
    expect(a.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("AC-5: a connection that is not attached cannot take the slot", () => {
    const a = sub();
    const e = entryOf("A", [["A", a]]);
    expect(handOverWriter(e, "ghost")).toBe("unbound");
    expect(e.writer).toBe("A");
    expect(a.demoted).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("with no writer bound the taker simply becomes the writer", () => {
    const b = sub();
    const e = entryOf(null, [["B", b]]);
    expect(handOverWriter(e, "B")).toBe("taken");
    expect(e.writer).toBe("B");
    expect(b.promoted).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.28
  it("a notification that throws neither undoes the switch nor skips the other side", () => {
    const a = sub();
    const b = sub();
    a.demoted.mockImplementation(() => {
      throw new Error("socket gone");
    });
    const e = entryOf("A", [["A", a], ["B", b]]);
    expect(handOverWriter(e, "B")).toBe("taken");
    expect(e.writer).toBe("B");
    expect(b.promoted).toHaveBeenCalledTimes(1);
  });
});
