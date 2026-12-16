import { describe, expect, it } from "vitest";
import {
  LineSplitter, MAX_FRAME_BYTES, encodeFrame, tryParse, validateClientFrame,
} from "./protocol.js";

const spawn = {
  t: "spawn", id: "a", kind: "shell", program: "pwsh", args: [], cwd: "/x",
  cols: 120, rows: 30, name: "xterm", env: { A: "1" }, key: "task-1",
};

// @covers FR-01.28
describe("pty-host protocol: validateClientFrame", () => {
  it("accepts a well-formed spawn frame", () => {
    expect(validateClientFrame(spawn)).toEqual(spawn);
  });

  it("defaults a missing spawn key to an empty one and refuses a non-string or oversized key", () => {
    const { key: _drop, ...noKey } = spawn;
    expect(validateClientFrame(noKey)).toEqual({ ...noKey, key: "" });
    expect(validateClientFrame({ ...spawn, key: 5 })).toBeNull();
    expect(validateClientFrame({ ...spawn, key: "k".repeat(257) })).toBeNull();
  });

  it("validates the attach frame (id plus sane dimensions)", () => {
    expect(validateClientFrame({ t: "attach", id: "a", cols: 100, rows: 40 })).toEqual({ t: "attach", id: "a", cols: 100, rows: 40 });
    expect(validateClientFrame({ t: "attach", id: "a", cols: 0, rows: 40 })).toBeNull();
    expect(validateClientFrame({ t: "attach", cols: 100, rows: 40 })).toBeNull();
  });

  it("rejects non-objects, unknown types and missing fields", () => {
    for (const bad of [null, 1, "x", [], {}, { t: "nope" }, { t: "write", id: "a" }, { t: "hello", protocol: 2 }, { t: "hello", protocol: 2, nonce: "short" }, { t: "auth" }]) {
      expect(validateClientFrame(bad)).toBeNull();
    }
  });

  it("rejects out-of-range or fractional dimensions", () => {
    for (const cols of [0, -1, 1001, 1.5, "120"]) {
      expect(validateClientFrame({ ...spawn, cols })).toBeNull();
    }
    expect(validateClientFrame({ t: "resize", id: "a", cols: 80, rows: 0 })).toBeNull();
  });

  it("rejects a spawn whose args or env hold non-strings", () => {
    expect(validateClientFrame({ ...spawn, args: [1] })).toBeNull();
    expect(validateClientFrame({ ...spawn, env: { A: 1 } })).toBeNull();
    expect(validateClientFrame({ ...spawn, kind: "daemon" })).toBeNull();
  });

  it("round-trips through encodeFrame + tryParse", () => {
    const line = encodeFrame({ t: "write", id: "a", data: "ls\r\n" }).trimEnd();
    expect(validateClientFrame(tryParse(line))).toEqual({ t: "write", id: "a", data: "ls\r\n" });
    expect(tryParse("{not json")).toBeUndefined();
  });
});

// @covers FR-01.28
describe("pty-host protocol: LineSplitter", () => {
  it("joins a frame split across chunks and keeps the remainder", () => {
    const s = new LineSplitter();
    expect(s.push('{"t":"li')).toEqual([]);
    expect(s.push('st"}\n{"t":"list"}\n{"t"')).toEqual(['{"t":"list"}', '{"t":"list"}']);
    expect(s.push(':"list"}\n')).toEqual(['{"t":"list"}']);
  });

  it("flags an unbounded line instead of buffering it", () => {
    const s = new LineSplitter();
    expect(s.push("x".repeat(MAX_FRAME_BYTES + 1))).toEqual([]);
    expect(s.overflow).toBe(true);
  });
});
