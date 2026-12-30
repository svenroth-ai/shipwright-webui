import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSwStatusReader, SW_STATUS_KEPT_AS as KEY } from "./sw-status-reader.js";
import { createSwKeptStore } from "./sw-kept-store.js";
import { STATUS } from "./sw-status.fixtures.js";

const OK = JSON.stringify(STATUS);
const AT = "2026-12-30T08:00:00.000Z";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-store-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = () => {
  const folder = path.join(dir, readdirSync(dir)[0]);
  return path.join(folder, readdirSync(folder)[0]);
};
const keep = (status: unknown) => createSwKeptStore(dir).save("/p", KEY, JSON.stringify(status), AT);
const record = (over: object) =>
  JSON.stringify({ projectPath: "/p", args: KEY, readAt: AT, output: JSON.stringify(STATUS), ...over });
const never = () => new Promise<string>(() => {});

describe("kept status snapshot", () => {
  // @covers FR-01.01
  it("keeps the last good read and a new server shows it at once, with its time", async () => {
    const first = createSwStatusReader({ run: async () => OK, now: () => Date.parse(AT), store: createSwKeptStore(dir) });
    await first.refresh("/p"); // resolves after the file is written

    const second = createSwStatusReader({ run: never, store: createSwKeptStore(dir) });
    const shown = second.read("/p", true);
    expect(shown).toEqual({ status: STATUS, error: null, readAt: AT });
    expect(second.read("/other", true)).toEqual({ status: null, error: null });
  });

  // @covers FR-01.01
  it("reads again in the background and keeps the kept snapshot when that fails", async () => {
    await keep(STATUS);
    const reader = createSwStatusReader({
      run: async () => {
        throw new Error("boom");
      },
      store: createSwKeptStore(dir),
    });
    expect(reader.read("/p", true).error).toBeNull();
    await reader.refresh("/p");
    expect(reader.read("/p", true)).toEqual({ status: STATUS, error: "boom", readAt: AT });
    // The failed read did not touch the file.
    expect(createSwKeptStore(dir).load("/p", KEY)).toEqual({ output: JSON.stringify(STATUS), readAt: AT });
  });

  // @covers FR-01.01
  it.each([
    ["not JSON", "{"],
    ["null", "null"],
    ["another schema version", record({ output: JSON.stringify({ ...STATUS, schema_version: 2 }) })],
    ["another shape", record({ output: JSON.stringify({ schema_version: 1, changes: {} }) })],
    ["another output than JSON", record({ output: "{" })],
    ["another project", record({ projectPath: "/q" })],
    ["another command", record({ args: ["grade", "--json"] })],
    ["no time", record({ readAt: undefined })],
    ["a time that is none", record({ readAt: "soon" })],
  ])("ignores a kept file that is %s", async (_, content) => {
    await keep(STATUS);
    writeFileSync(file(), content);
    const reader = createSwStatusReader({ run: never, store: createSwKeptStore(dir) });
    expect(reader.read("/p", true)).toEqual({ status: null, error: null });
  });

  // @covers FR-01.01
  it("reads as before when the folder cannot be used", async () => {
    const blocked = path.join(dir, "a-file");
    writeFileSync(blocked, "x");
    const reader = createSwStatusReader({ run: async () => OK, store: createSwKeptStore(path.join(blocked, "sub")) });
    await reader.refresh("/p");
    expect(reader.read("/p")).toMatchObject({ status: STATUS, error: null });
  });

  it("says the kept snapshot is served until the first read ends, and drops the file when forgotten", async () => {
    await keep(STATUS);
    let finish: (v: string) => void = () => {};
    const reader = createSwStatusReader({ run: () => new Promise((r) => (finish = r)), store: createSwKeptStore(dir) });
    expect(reader.kept("/p")).toBe(true);
    const done = reader.refresh("/p");
    await new Promise((r) => setImmediate(r));
    expect(reader.kept("/p")).toBe(true);
    finish(OK);
    await done;
    expect(reader.kept("/p")).toBe(false);
    reader.forget("/p");
    await vi.waitFor(() => expect(readdirSync(dir)).toEqual([]));
  });

  it("writes nothing back for a project forgotten while it was read", async () => {
    let finish: (v: string) => void = () => {};
    const reader = createSwStatusReader({ run: () => new Promise((r) => (finish = r)), store: createSwKeptStore(dir) });
    const done = reader.refresh("/p");
    await new Promise((r) => setImmediate(r));
    reader.forget("/p");
    finish(OK);
    await done;
    expect(readdirSync(dir)).toEqual([]);
  });

  it("stays kept while the read fails, and is current again after one that works", async () => {
    await keep(STATUS);
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(OK);
    const reader = createSwStatusReader({ run, store: createSwKeptStore(dir) });
    await reader.refresh("/p");
    expect(reader.kept("/p")).toBe(true);
    await reader.refresh("/p");
    expect(reader.kept("/p")).toBe(false);
  });
});
