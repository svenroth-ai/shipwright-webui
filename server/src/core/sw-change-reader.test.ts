import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { createSwChangeReader, parseSwChange, SW_CHANGE_DELIVERED_PAUSE_MS } from "./sw-change-reader.js";
import { createSwKeptStore } from "./sw-kept-store.js";

const output = (extra: object = {}) => JSON.stringify({ schema_version: 1, id: "one", ...extra });
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("the reader of one 2.0 change", () => {
  // @covers FR-01.66
  it("never waits, runs one read per change at a time and keeps the last result", async () => {
    let clock = 0;
    let finish: (v: string) => void = () => {};
    const run = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    const reader = createSwChangeReader({ run, now: () => clock });
    expect(reader.read("/p", "one")).toEqual({ change: null, error: null });
    reader.read("/p", "one");
    expect(run).toHaveBeenCalledTimes(1);
    finish(output());
    await settle();
    expect(reader.read("/p", "one").change?.id).toBe("one");
    clock += 10_000;
    expect(reader.read("/p", "one").change?.id).toBe("one");
    expect(run).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.66
  it("asks about a delivered change far less often", async () => {
    let clock = 0;
    const run = vi.fn(async () => output({ delivery: { status: "delivered" } }));
    const reader = createSwChangeReader({ run, now: () => clock });
    reader.read("/p", "one");
    await settle();
    clock += 10_000;
    reader.read("/p", "one");
    expect(run).toHaveBeenCalledTimes(1);
    clock += SW_CHANGE_DELIVERED_PAUSE_MS;
    reader.read("/p", "one");
    expect(run).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.66
  it("keeps the reason of a failed read and refuses another change's or an unknown export", async () => {
    const reader = createSwChangeReader({ run: async () => Promise.reject(new Error("The status command failed.")) });
    reader.read("/p", "one");
    await settle();
    expect(reader.read("/p", "one")).toMatchObject({ change: null, error: "The status command failed." });
    expect(() => parseSwChange(output(), "two")).toThrow("expected shape");
    expect(() => parseSwChange(output({ schema_version: 2 }), "one")).toThrow("schema version 2");
    expect(() => parseSwChange(output({ steps: ["x"] }), "one")).toThrow("expected shape");
  });
});

describe("expire", () => {
  // @covers FR-01.66
  it("forgets a change, and a read still running does not bring it back", async () => {
    const done: Array<(v: string) => void> = [];
    const reader = createSwChangeReader({ run: () => new Promise<string>((resolve) => done.push(resolve)) });
    reader.read("p", "one");
    reader.expire("p", "one");
    done[0](JSON.stringify({ schema_version: 1, id: "one", next_step: "old" }));
    await Promise.resolve();
    expect(reader.read("p", "one").change).toBeNull();
    // Behind the read that was running, never beside it.
    await vi.waitFor(() => expect(done).toHaveLength(2));
  });
});

// @covers FR-01.01
describe("the change kept across restarts", () => {
  it("serves it at once after a restart, says so, and forgets it with the project", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "sw-kept-changes-"));
    const first = createSwChangeReader({ run: async () => output(), store: createSwKeptStore(dir) });
    first.read("/p", "one");
    await vi.waitFor(async () => expect(createSwKeptStore(dir).load("/p", ["status", "one", "--json"])).not.toBeNull());

    const restarted = createSwChangeReader({ run: () => new Promise<string>(() => {}), store: createSwKeptStore(dir) });
    expect(restarted.read("/p", "one").change?.id).toBe("one");
    expect(restarted.kept("/p", "one")).toBe(true);
    // Written over: what was kept is not shown again.
    restarted.expire("/p", "one");
    expect(restarted.peek("/p", "one")).toBeNull();

    restarted.forget("/p");
    await vi.waitFor(() => expect(createSwKeptStore(dir).load("/p", ["status", "one", "--json"])).toBeNull());
    rmSync(dir, { recursive: true, force: true });
  });
});

// @covers FR-01.01
describe("what is kept of a change that is gone", () => {
  it("is dropped, and a delivered change is not kept", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "sw-kept-changes-"));
    const store = createSwKeptStore(dir);
    const args = (id: string) => ["status", id, "--json"];
    const reader = createSwChangeReader({ run: async (_cwd, id) => JSON.stringify({ schema_version: 1, id, ...(id === "done" ? { delivery: { status: "delivered" } } : {}) }), store });
    reader.read("/p", "one");
    reader.read("/p", "done");
    await vi.waitFor(() => expect(store.load("/p", args("one"))).not.toBeNull());
    expect(store.load("/p", args("done"))).toBeNull();
    reader.keepOnly("/p", new Set(["other"]));
    await vi.waitFor(() => expect(store.load("/p", args("one"))).toBeNull());
    rmSync(dir, { recursive: true, force: true });
  });
});
