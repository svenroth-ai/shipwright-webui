/*
 * pty-write-chunker.ondone.test.ts — the completion callback of `ChunkedPtyWriter.write` (assistant-sessions WU 12,
 * the WU 11 chunked-write carry-over): the answer route must learn whether a whole burst was written or abandoned.
 * A fake pty sink; no process is started.
 */
import { describe, expect, it } from "vitest";

import { ChunkedPtyWriter, type ChunkedPtyWriteEntry } from "./pty-write-chunker.js";

const sync = { scheduleChunkWrite: (cb: () => void) => cb() };

describe("ChunkedPtyWriter onDone", () => {
  // @covers FR-01.28
  it("is called once, without an error, after a small write and after a whole chunked burst", () => {
    const writes: string[] = [];
    const entry: ChunkedPtyWriteEntry = { pty: { write: (d: string) => void writes.push(d) } };
    const writer = new ChunkedPtyWriter({ ptyWriteChunkBytes: 16, ...sync });
    const done: Array<Error | undefined> = [];
    writer.write(entry, "short", (e) => done.push(e));
    writer.write(entry, "z".repeat(100), (e) => done.push(e));
    expect(done).toEqual([undefined, undefined]);
    expect(writes.join("")).toBe(`short${"z".repeat(100)}`);
  });

  // @covers FR-01.28
  it("reports the error of a chunk that failed, abandons the rest and frees the entry", () => {
    let calls = 0;
    const writes: string[] = [];
    const entry: ChunkedPtyWriteEntry = {
      pty: {
        write: (d: string) => {
          if (++calls === 3) throw new Error("EIO");
          writes.push(d);
        },
      },
    };
    const writer = new ChunkedPtyWriter({ ptyWriteChunkBytes: 16, ...sync });
    const done: Array<Error | undefined> = [];
    writer.write(entry, "z".repeat(100), (e) => done.push(e));
    expect(done).toHaveLength(1);
    expect(done[0]?.message).toBe("EIO");
    expect(writes).toHaveLength(2); // the rest of the burst was abandoned
    expect(entry.chunkWriteBusy).toBe(false);
  });

  // @covers FR-01.28
  it("a torn-down entry ends the burst with an error", () => {
    const entry: ChunkedPtyWriteEntry = { pty: { write: () => undefined }, tornDown: true };
    const writer = new ChunkedPtyWriter({ ptyWriteChunkBytes: 16, ...sync });
    const done: Array<Error | undefined> = [];
    writer.write(entry, "z".repeat(100), (e) => done.push(e));
    expect(done[0]?.message).toBe("pty torn down");
  });

  // @covers FR-01.28
  it("a burst the caller gave up on writes no further chunk, and queued writes still run", () => {
    const scheduled: Array<() => void> = [];
    const writes: string[] = [];
    const entry: ChunkedPtyWriteEntry = { pty: { write: (d: string) => void writes.push(d) } };
    const writer = new ChunkedPtyWriter({ ptyWriteChunkBytes: 16, scheduleChunkWrite: (cb) => scheduled.push(cb) });
    let abort = false;
    const done: Array<Error | undefined> = [];
    writer.write(entry, "a".repeat(15) + "b".repeat(15) + "LAST\r", (e) => done.push(e), () => abort);
    expect(writes).toHaveLength(1);
    abort = true;
    writer.write(entry, "CLOSE"); // queued behind the burst
    scheduled.shift()!();
    expect(done[0]?.message).toBe("write abandoned");
    expect(writes.join("")).not.toContain("\r"); // the chunk with the submit never goes out
    expect(writes[writes.length - 1]).toBe("CLOSE");
    expect(entry.chunkWriteBusy).toBe(false);
  });

  // @covers FR-01.28
  it("while a burst drains, a write that asked to know is refused at once and not queued", () => {
    const scheduled: Array<() => void> = [];
    const writes: string[] = [];
    const entry: ChunkedPtyWriteEntry = { pty: { write: (d: string) => void writes.push(d) } };
    const writer = new ChunkedPtyWriter({ ptyWriteChunkBytes: 16, scheduleChunkWrite: (cb) => scheduled.push(cb) });
    writer.write(entry, "z".repeat(100));
    const done: Array<Error | undefined> = [];
    writer.write(entry, "late", (e) => done.push(e));
    expect(done[0]?.message).toBe("a write is already draining");
    expect(entry.pendingWrites ?? []).toEqual([]);
  });
});
