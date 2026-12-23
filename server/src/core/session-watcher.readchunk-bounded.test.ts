/*
 * iterate-2026-12-23-transcript-memory-bound: `readChunk` with `tailBytes`.
 * An unread range above the bound is answered with the newline-cut end of the
 * file instead; every returned `toByte` is 0 or directly follows a newline.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { SessionWatcher } from "./session-watcher.js";
import { readBoundedFromDisk, type TailFileHandle } from "./session-jsonl-io.js";

const UUID = "11111111-2222-3333-4444-555555555555";

// @covers FR-01.02
describe("readChunk with tailBytes", () => {
  let projectsDir: string;
  beforeEach(() => {
    projectsDir = mkdtempSync(path.join(tmpdir(), "sw-bound-"));
  });
  afterEach(() => {
    rmSync(projectsDir, { recursive: true, force: true });
  });

  function seed(content: string): void {
    const encoded = path.join(projectsDir, "enc");
    mkdirSync(encoded, { recursive: true });
    writeFileSync(path.join(encoded, UUID + ".jsonl"), content, "utf-8");
  }

  async function read(fromByte: number, tailBytes?: number, watcher = new SessionWatcher({ projectsDir })) {
    const r = await watcher.readChunk({ sessionUuid: UUID, fromByte, expectFingerprint: null, tailBytes });
    if (r.status !== "ok") throw new Error(r.status);
    return r.chunk;
  }

  // 10 lines of 5 bytes each = 50 bytes.
  const TEN = Array.from({ length: 10 }, (_, i) => `L00${i}\n`).join("");

  it("an unread range above the bound comes back as the cut tail with real offsets", async () => {
    seed(TEN);
    const c = await read(0, 12);
    expect(c).toMatchObject({ tail: true, fromByte: 40, toByte: 50, content: "L008\nL009\n" });
  });

  it("a delta within the bound equals today's answer", async () => {
    seed(TEN);
    const bounded = await read(40, 12);
    expect(bounded).toEqual(await read(40));
    expect(bounded.tail).toBeUndefined();
  });

  it("a delta of exactly the bound is still a delta", async () => {
    seed(TEN);
    const c = await read(40, 10);
    expect(c).toMatchObject({ fromByte: 40, toByte: 50, content: "L008\nL009\n" });
    expect(c.tail).toBeUndefined();
  });

  it("a stale cursor far behind the end is bounded too", async () => {
    seed(TEN);
    const c = await read(5, 12);
    expect(c).toMatchObject({ tail: true, fromByte: 40, toByte: 50 });
  });

  it("a file smaller than the bound is read whole from 0", async () => {
    seed(TEN);
    const c = await read(0, 1000);
    expect(c).toMatchObject({ fromByte: 0, toByte: 50, content: TEN });
    expect(c.tail).toBeUndefined();
  });

  it("a window starting exactly on a line keeps that line", async () => {
    seed(TEN);
    const c = await read(0, 10);
    expect(c).toMatchObject({ tail: true, fromByte: 40, content: "L008\nL009\n" });
  });

  it("an unfinished trailing line is left out", async () => {
    seed(TEN + "partial");
    const c = await read(0, 14);
    expect(c).toMatchObject({ tail: true, fromByte: 45, toByte: 50, content: "L009\n" });
  });

  it("an unfinished line longer than the window is an empty tail at 0/0", async () => {
    seed(TEN + "x".repeat(100));
    expect(await read(0, 12)).toMatchObject({ tail: true, fromByte: 0, toByte: 0, content: "" });
  });

  it("a finished line longer than the window is an empty tail at 0/0", async () => {
    seed(TEN + "x".repeat(100) + "\n");
    expect(await read(0, 12)).toMatchObject({ tail: true, fromByte: 0, toByte: 0, content: "" });
  });

  it("cuts on the newline byte, so multi-byte text is never split", async () => {
    seed("grün\nweiß\ngrün\n");
    const c = await read(0, 8);
    expect(c.content).toBe("grün\n");
    expect(c.toByte - c.fromByte).toBe(6);
  });

  it("a file that shrinks during a tail read gives the empty tail", async () => {
    seed(TEN);
    const fh: TailFileHandle = {
      stat: (() => {
        let n = 0;
        return async () => ({ size: n++ === 0 ? 50 : 3 });
      })(),
      read: async () => ({ bytesRead: 0 }),
      close: async () => {},
    };
    const watcher = new SessionWatcher({
      projectsDir,
      readTail: (p, fromByte, tailBytes) => readBoundedFromDisk(p, fromByte, tailBytes!, async () => fh),
    });
    expect(await read(0, 12, watcher)).toMatchObject({ tail: true, fromByte: 0, toByte: 0, content: "" });
  });
});
