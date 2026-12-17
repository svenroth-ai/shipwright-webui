/*
 * ScrollbackStore.readSync - a pty re-adopted from the PTY host seeds its mirror with the previous server's output
 * before any live chunk can arrive (read() is queued and async, so it could interleave with a live append).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ScrollbackStore } from "./scrollback-store";

const TASK = "11111111-2222-3333-4444-555555555555";

describe("ScrollbackStore - readSync", () => {
  let dir: string;
  let store: ScrollbackStore;
  beforeEach(async () => {
    dir = fsSync.mkdtempSync(path.join(os.tmpdir(), "scrollback-sync-"));
    store = new ScrollbackStore(dir, { maxBytesPerTask: 64 });
    await store.init();
  });
  afterEach(async () => {
    await store.shutdown();
    await fs.rm(dir, { recursive: true, force: true });
  });

  // @covers FR-01.28
  it("returns what read() returns, including multi-byte text", async () => {
    store.append(TASK, Buffer.from("gr\u00fcsse \u4e16\u754c\r\n", "utf8"));
    expect(store.readSync(TASK)).toBe(await store.read(TASK));
    expect(store.readSync(TASK)).toContain("\u4e16\u754c");
  });

  // @covers FR-01.28
  it("puts the rotated archive before the live file and keeps only the last maxBytesPerTask bytes", () => {
    fsSync.writeFileSync(path.join(dir, `${TASK}.log.1`), "A".repeat(50));
    fsSync.writeFileSync(path.join(dir, `${TASK}.log`), "B".repeat(30));
    expect(store.readSync(TASK)).toBe("A".repeat(34) + "B".repeat(30));
  });

  // @covers FR-01.28
  it("answers an empty string for a task without a log, an invalid id, or a disabled store", () => {
    expect(store.readSync(TASK)).toBe("");
    expect(store.readSync("not-a-uuid")).toBe("");
    expect(new ScrollbackStore(dir, { maxBytesPerTask: 0 }).readSync(TASK)).toBe("");
  });
});
