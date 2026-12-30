import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSwStatusReader } from "./sw-status-reader.js";
import { createSwStatusStore } from "./sw-status-store.js";
import { STATUS } from "./sw-status.fixtures.js";

const OK = JSON.stringify(STATUS);
const AT = "2026-12-30T08:00:00.000Z";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-store-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = () => path.join(dir, readdirSync(dir)[0]);
const never = () => new Promise<string>(() => {});

describe("kept status snapshot", () => {
  // @covers FR-01.01
  it("keeps the last good read and a new server shows it at once, with its time", async () => {
    const first = createSwStatusReader({ run: async () => OK, now: () => Date.parse(AT), store: createSwStatusStore(dir) });
    await first.refresh("/p"); // resolves after the file is written

    const second = createSwStatusReader({ run: never, store: createSwStatusStore(dir) });
    const shown = second.read("/p", true);
    expect(shown).toEqual({ status: STATUS, error: null, readAt: AT });
    expect(second.read("/other", true)).toEqual({ status: null, error: null });
  });

  // @covers FR-01.01
  it("reads again in the background and keeps the kept snapshot when that fails", async () => {
    await createSwStatusStore(dir).save("/p", STATUS, AT);
    const reader = createSwStatusReader({
      run: async () => {
        throw new Error("boom");
      },
      store: createSwStatusStore(dir),
    });
    expect(reader.read("/p", true).error).toBeNull();
    await reader.refresh("/p");
    expect(reader.read("/p", true)).toEqual({ status: STATUS, error: "boom", readAt: AT });
    // The failed read did not touch the file.
    expect(createSwStatusStore(dir).load("/p")).toEqual({ status: STATUS, readAt: AT });
  });

  // @covers FR-01.01
  it.each([
    ["not JSON", "{"],
    ["null", "null"],
    ["another schema version", JSON.stringify({ projectPath: "/p", readAt: AT, status: { ...STATUS, schema_version: 2 } })],
    ["another shape", JSON.stringify({ projectPath: "/p", readAt: AT, status: { schema_version: 1, changes: {} } })],
    ["another project", JSON.stringify({ projectPath: "/q", readAt: AT, status: STATUS })],
    ["no time", JSON.stringify({ projectPath: "/p", status: STATUS })],
    ["a time that is none", JSON.stringify({ projectPath: "/p", readAt: "soon", status: STATUS })],
  ])("ignores a kept file that is %s", async (_, content) => {
    await createSwStatusStore(dir).save("/p", STATUS, AT);
    writeFileSync(file(), content);
    const reader = createSwStatusReader({ run: never, store: createSwStatusStore(dir) });
    expect(reader.read("/p", true)).toEqual({ status: null, error: null });
  });

  // @covers FR-01.01
  it("reads as before when the folder cannot be used", async () => {
    const blocked = path.join(dir, "a-file");
    writeFileSync(blocked, "x");
    const reader = createSwStatusReader({ run: async () => OK, store: createSwStatusStore(path.join(blocked, "sub")) });
    await reader.refresh("/p");
    expect(reader.read("/p")).toMatchObject({ status: STATUS, error: null });
  });
});
