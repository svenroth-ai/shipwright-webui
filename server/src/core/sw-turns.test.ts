import { describe, expect, it, vi } from "vitest";

import { createSwTurnReader, parseSwTurns, SW_TURNS_CLOSED_MS, SW_TURNS_DROPPED_MS } from "./sw-turns.js";

const entry = (number: number, over: object = {}) => ({ number, step: "implement", client: "claude", kind: "message", text: `said ${number}`, ...over });

function harness() {
  let clock = 1_000_000;
  const waiting: Array<(r: { code: number; stdout: string; stderr: string }) => void> = [];
  const calls: string[][] = [];
  const spawn = vi.fn((_command: string, args: string[]) => {
    calls.push(args);
    return new Promise((resolve) => waiting.push(resolve as never));
  });
  const reader = createSwTurnReader({ spawn: spawn as never, now: () => clock });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    reader,
    calls,
    pass: (ms: number) => void (clock += ms),
    settle,
    async answer(entries: object[] | null, failed?: { code: number; stderr: string }) {
      await settle();
      waiting.shift()!(failed ? { stdout: "", ...failed } : { code: 0, stdout: JSON.stringify({ entries, gap: false }), stderr: "" });
      await settle();
    },
  };
}

describe("the author's last turns of a 2.0 change", () => {
  it("never waits, asks after the last number, and runs one command at a time for all changes", async () => {
    const h = harness();
    expect(h.reader.read("/p", "one", true)).toEqual({ entries: [], error: null });
    h.reader.read("/p", "one", true);
    h.reader.read("/p", "two", true);
    await h.settle();
    expect(h.calls).toEqual([["-m", "sw", "turn-output", "one", "--after", "0"]]);
    await h.answer([entry(1), entry(2)]);
    expect(h.calls.map((args) => args[3])).toEqual(["one", "two"]);
    await h.answer([]);
    h.pass(3_000);
    expect(h.reader.read("/p", "one", true).entries.map((e) => e.number)).toEqual([1, 2]);
    await h.settle();
    expect(h.calls.at(-1)).toEqual(["-m", "sw", "turn-output", "one", "--after", "1"]); // the newest comes back
  });

  it("reads once on opening and once after a run ended, and not else", async () => {
    const h = harness();
    h.reader.read("/p", "one", false);
    await h.answer([entry(1)]);
    h.pass(3_000);
    h.reader.read("/p", "one", false);
    await h.settle();
    expect(h.calls).toHaveLength(1);
    h.reader.read("/p", "one", true);
    await h.answer([entry(1), entry(2)]);
    h.pass(3_000);
    h.reader.read("/p", "one", false); // the tail
    await h.answer([entry(2), entry(3)]);
    h.pass(3_000);
    expect(h.reader.read("/p", "one", false).entries).toHaveLength(3);
    await h.settle();
    expect(h.calls).toHaveLength(3);
    h.pass(SW_TURNS_CLOSED_MS + 1); // the frame is opened again
    h.reader.read("/p", "one", false);
    await h.settle();
    expect(h.calls).toHaveLength(4);
  });

  it("forgets a change nobody asked about for a while", async () => {
    const h = harness();
    h.reader.read("/p", "one", false);
    await h.answer([entry(1)]);
    h.pass(SW_TURNS_DROPPED_MS + 1);
    expect(h.reader.read("/p", "one", false).entries).toEqual([]);
    await h.settle();
    expect(h.calls.at(-1)).toContain("0");
  });

  it("says nothing about an sw without the command and leaves it alone for a while", async () => {
    const h = harness();
    h.reader.read("/p", "one", true);
    await h.answer(null, { code: 2, stderr: "usage: sw.py [-h]\nsw.py: error: argument action: invalid choice: 'turn-output' (choose from start, next)\n" });
    h.pass(3_000);
    expect(h.reader.read("/p", "one", true)).toEqual({ entries: [], error: null });
    expect(h.reader.read("/p", "two", true).error).toBeNull();
    await h.settle();
    expect(h.calls).toHaveLength(1);
  });

  it("keeps what it has and says why another read failed", async () => {
    const h = harness();
    h.reader.read("/p", "one", true);
    await h.answer([entry(1)]);
    h.pass(3_000);
    h.reader.read("/p", "one", true);
    await h.answer(null, { code: 2, stderr: '{"step": "stop", "reason": "Invalid author output snapshot"}\n' });
    expect(h.reader.read("/p", "one", true)).toMatchObject({ entries: [{ number: 1 }], error: "Invalid author output snapshot" });
  });

  it("keeps an entry it cannot show for its number only, and takes the optional fields", () => {
    const read = parseSwTurns(JSON.stringify({ entries: [
      entry(1, { truncated: true }),
      { number: 2, step: "implement", kind: "tool", tool: "Read", arguments: "1 argument fields", target: "chat.css" },
      { number: 3, step: "implement", kind: "other", event_type: "user" },
    ] }), 0);
    expect(read).toEqual([
      { number: 1, step: "implement", kind: "message", text: "said 1", truncated: true },
      { number: 2, step: "implement", kind: "tool", tool: "Read", target: "chat.css" },
      { number: 3, step: "implement", kind: "other" },
    ]);
    expect(() => parseSwTurns("{}", 0)).toThrow(/expected shape/);
  });

  it("makes a failed tail or opening read again, after a pause, and then shows the entries", async () => {
    const h = harness();
    h.reader.read("/p", "one", false);
    await h.answer(null, { code: 1, stderr: "boom\n" });
    h.reader.read("/p", "one", false); // within the pause
    await h.settle();
    expect(h.calls).toHaveLength(1);
    h.pass(3_000);
    h.reader.read("/p", "one", false);
    await h.answer([entry(1)]);
    h.pass(3_000);
    h.reader.read("/p", "one", true);
    await h.answer([entry(1)]);
    h.pass(3_000);
    h.reader.read("/p", "one", false); // the tail fails
    await h.answer(null, { code: 1, stderr: "boom\n" });
    h.pass(3_000);
    h.reader.read("/p", "one", false);
    await h.answer([entry(1), entry(2)]);
    expect(h.reader.read("/p", "one", false)).toMatchObject({ entries: [{ number: 1 }, { number: 2 }], error: null });
  });

  it("reads once more when a status read shows a newer activity", async () => {
    const h = harness();
    h.reader.read("/p", "one", false, "2026-01-01T10:00:00Z");
    await h.answer([entry(1)]);
    h.pass(3_000);
    h.reader.read("/p", "one", false, "2026-01-01T10:00:00Z");
    await h.settle();
    expect(h.calls).toHaveLength(1);
    h.reader.read("/p", "one", false, "2026-01-01T10:05:00Z"); // a run came and went unseen
    await h.answer([entry(1), entry(2)]);
    h.pass(3_000);
    expect(h.reader.read("/p", "one", false, "2026-01-01T10:05:00Z").entries).toHaveLength(2);
    await h.settle();
    expect(h.calls).toHaveLength(2);
  });

  it("starts over when its newest entry is no longer in the snapshot, or another has its number", async () => {
    for (const after of [[], [entry(2, { text: "another" }), entry(3)]]) {
      const h = harness();
      h.reader.read("/p", "one", true);
      await h.answer([entry(1), entry(2)]);
      h.pass(3_000);
      h.reader.read("/p", "one", true);
      await h.answer(after);
      h.pass(3_000);
      expect(h.reader.read("/p", "one", true).entries).toEqual([]);
      await h.settle();
      expect(h.calls.at(-1)).toContain("0");
    }
  });

  it("keeps nothing of a result whose numbers are not ascending and unique", async () => {
    const h = harness();
    h.reader.read("/p", "one", true);
    await h.answer([entry(1), entry(1)]);
    expect(h.reader.read("/p", "one", true)).toEqual({ entries: [], error: expect.stringMatching(/not in order/) });
    expect(() => parseSwTurns(JSON.stringify({ entries: [entry(3), entry(2)] }), 0)).toThrow(/not in order/);
  });

  it("forgets a project that was removed or left 2.0, also while a read of it waits", async () => {
    const h = harness();
    h.reader.read("/p", "one", true);
    await h.answer([entry(1)]);
    h.reader.read("/q", "two", true);
    h.reader.read("/p", "one", true);
    h.pass(3_000);
    h.reader.read("/p", "one", true);
    h.reader.forget("/p");
    await h.answer([]);
    expect(h.calls.filter((args) => args[3] === "one")).toHaveLength(1);
    expect(h.reader.read("/p", "one", false).entries).toEqual([]);
  });

  it("names a group of tool steps by its first number, also once that left the window", async () => {
    const h = harness();
    const tool = (number: number) => ({ number, step: "implement", kind: "tool", tool: "Read" });
    h.reader.read("/p", "one", true);
    await h.answer(Array.from({ length: 205 }, (_, i) => tool(i + 1)));
    const held = h.reader.read("/p", "one", true).entries;
    expect([held[0]!.number, held[0]!.group, held.at(-1)!.group]).toEqual([6, 1, 1]);
  });
});

describe("the operator's messages in the turn output", () => {
  // @covers FR-01.01
  it("keeps the text whole, and says nothing where it is not on this machine", () => {
    const long = "x".repeat(20_000);
    const read = parseSwTurns(JSON.stringify({ entries: [
      { number: 1, step: "plan", kind: "operator_message", available: true, text: long },
      { number: 2, step: "plan", kind: "operator_message", available: false },
    ] }), 0);
    expect(read).toEqual([
      { number: 1, step: "plan", kind: "operator_message", text: long },
      { number: 2, step: "plan", kind: "operator_message" },
    ]);
  });
});
