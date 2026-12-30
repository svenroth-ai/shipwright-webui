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
    expect(h.calls.at(-1)).toEqual(["-m", "sw", "turn-output", "one", "--after", "2"]);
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
    await h.answer([entry(2)]);
    h.pass(3_000);
    h.reader.read("/p", "one", false); // the tail
    await h.answer([entry(3)]);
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
});
