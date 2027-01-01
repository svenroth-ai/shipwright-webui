import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createSwStatusReader, parseSwStatus, runSwStatus, SW_STATUS_ARGS } from "./sw-status-reader.js";
import { STATUS } from "./sw-status.fixtures.js";

const OK = JSON.stringify(STATUS);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("status command", () => {
  // @covers FR-01.01
  it("runs the fixed arguments in the project folder without touching its index", async () => {
    const spawn = vi.fn().mockResolvedValue({ code: 0, stdout: OK, stderr: "" });
    await expect(runSwStatus("/p", spawn)).resolves.toBe(OK);
    const [bin, args, options] = spawn.mock.calls[0];
    expect(path.basename(bin)).toMatch(/^python(3|\.exe)$/);
      expect(path.isAbsolute(bin)).toBe(true);
    expect(args).toEqual([...SW_STATUS_ARGS]);
    expect(options.cwd).toBe("/p");
    expect(options.timeoutMs).toBeGreaterThan(60_000);
    expect(options.env).toMatchObject({ GIT_OPTIONAL_LOCKS: "0", PYTHONDONTWRITEBYTECODE: "1" });
  });

  // @covers FR-01.01
  it.each([
    [{ code: 124, stdout: "", stderr: "", spawnError: "timeout" }, "did not finish within"],
    [{ code: -1, stdout: "", stderr: "", spawnError: "ENOENT" }, "Python was not found"],
    [{ code: 1, stdout: "", stderr: "noise\nUnknown project configuration section: x\n" }, "Unknown project configuration section: x"],
    [{ code: 1, stdout: "", stderr: "" }, "The status command failed."],
  ])("says why a run failed", async (result, sentence) => {
    await expect(runSwStatus("/p", vi.fn().mockResolvedValue(result))).rejects.toThrow(sentence);
  });

  // @covers FR-01.01
  it("refuses another schema version, non-JSON and malformed entries", () => {
    expect(parseSwStatus(OK).changes).toHaveLength(STATUS.changes.length);
    expect(() => parseSwStatus("no")).toThrow("did not print JSON");
    expect(() => parseSwStatus('{"schema_version":2,"changes":[]}')).toThrow("schema version 2");
    for (const bad of [
      { changes: [null] },
      { changes: [{ id: 1 }] },
      { changes: [{ id: "a", delivery: { status: "delivered", revision: 5 } }] },
      { changes: [{ id: "a", reason: {} }] },
      { changes: [], campaigns: [{ id: "x" }] },
      { changes: [], campaigns: [{ id: "x", changes: [{ id: "m" }] }] },
      { changes: {} },
    ]) {
      expect(() => parseSwStatus(JSON.stringify({ schema_version: 1, ...bad }))).toThrow("expected shape");
    }
  });
});

describe("status reader cache", () => {
  // @covers FR-01.01
  it("never waits, reads once at a time and keeps the last result when a later read fails", async () => {
    let time = 1000;
    const run = vi.fn().mockResolvedValueOnce(OK).mockRejectedValue(new Error("boom"));
    const reader = createSwStatusReader({ run, now: () => time, pauseMs: 500 });
    expect(reader.read("/p", true)).toEqual({ status: null, error: null });
    reader.read("/p", true);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(reader.read("/p", true).status?.schema_version).toBe(1);
    time += 499;
    reader.read("/p", true);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    time += 1;
    reader.read("/p", true);
    await flush();
    const after = reader.read("/p", true);
    expect(after.error).toBe("boom");
    expect(after.status?.changes.length).toBeGreaterThan(0);
  });

  // @covers FR-01.01
  it("reads projects one after another and waits longer after a slow read", async () => {
    let time = 0;
    let release: (v: string) => void = () => {};
    const run = vi.fn((_cwd: string) => new Promise<string>((resolve) => (release = resolve)));
    const reader = createSwStatusReader({ run, now: () => time, pauseMs: 10 });
    reader.read("/a");
    reader.read("/b");
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a"]);
    time = 1000;
    release(OK);
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a", "/b"]);
    release(OK);
    await flush();
    time = 1999; // /a took a second, so it pauses a second, not only the 10 ms floor
    reader.read("/a", true);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.01
  it("drops a queued read that nobody asks about any more", async () => {
    let time = 0;
    let release: (v: string) => void = () => {};
    const run = vi.fn((_cwd: string) => new Promise<string>((resolve) => (release = resolve)));
    const reader = createSwStatusReader({ run, now: () => time });
    reader.read("/a");
    reader.read("/b");
    await flush();
    time = 31_000;
    release(OK);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    reader.read("/b");
    await flush();
    expect(run.mock.calls.map((x) => x[0])).toEqual(["/a", "/b"]);
  });
});

describe("status reader pause and priming", () => {
  // @covers FR-01.01
  it("for the board, pauses 10 seconds after a quick read and as long as a slow one", async () => {
    for (const [took, pause] of [[2_000, 10_000], [19_000, 19_000]]) {
      let time = 100_000;
      const run = vi.fn(async () => {
        time += took;
        return OK;
      });
      const reader = createSwStatusReader({ run, now: () => time });
      reader.read("/p");
      await flush();
      time += pause - 1;
      reader.read("/p", true);
      await flush();
      expect(run).toHaveBeenCalledTimes(1);
      time += 1;
      reader.read("/p"); // not the board: the longer pause still runs
      await flush();
      expect(run).toHaveBeenCalledTimes(1);
      reader.read("/p", true);
      await flush();
      expect(run).toHaveBeenCalledTimes(2);
    }
  });

  // @covers FR-01.01
  it("reads a primed project without a reader, after any wait, unless it is no longer wanted", async () => {
    let time = 0;
    let release: (v: string) => void = () => {};
    const run = vi.fn((_cwd: string) => new Promise<string>((resolve) => (release = resolve)));
    const reader = createSwStatusReader({ run, now: () => time });
    reader.prime("/a", () => true);
    reader.prime("/b", () => true);
    reader.prime("/gone", () => false);
    await flush();
    time += 120_000;
    release(OK);
    await flush();
    release(OK);
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a", "/b"]);
    expect(reader.read("/a").status?.schema_version).toBe(1);
  });

  // @covers FR-01.01
  it("does not run a queued read of a forgotten project, and keeps one primed while queued", async () => {
    let time = 0;
    let release: (v: string) => void = () => {};
    const run = vi.fn((_cwd: string) => new Promise<string>((resolve) => (release = resolve)));
    const reader = createSwStatusReader({ run, now: () => time });
    reader.read("/a");
    reader.read("/left");
    reader.read("/saved");
    reader.prime("/saved", () => true);
    reader.forget("/left");
    await flush();
    time = 40_000;
    release(OK);
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a", "/saved"]);
  });

  // @covers FR-01.04
  it("reads again on refresh, after a read that started before the write, whatever the pause says", async () => {
    let time = 0;
    const run = vi.fn().mockResolvedValue(OK);
    const reader = createSwStatusReader({ run, now: () => time });
    reader.read("/p");
    await reader.refresh("/p");
    expect(run).toHaveBeenCalledTimes(2);
    time += 60 * 60_000; // nobody asked for a long time: a refresh still runs
    await reader.refresh("/p");
    expect(run).toHaveBeenCalledTimes(3);
    expect(reader.read("/p").status).not.toBeNull();
  });
});

describe("a change read on its own", () => {
  // @covers FR-01.01
  it("is in the snapshot at once and survives a full read that started before it", async () => {
    let time = 0;
    const releases: ((stdout: string) => void)[] = [];
    const run = vi.fn(() => new Promise<string>((resolve) => releases.push(resolve)));
    const reader = createSwStatusReader({ run, now: () => ++time });
    const full = JSON.stringify({ schema_version: 1, changes: [] });
    reader.read("/p", true);
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    const added = { id: "new", intent: "i", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };
    reader.add("/p", added);
    releases[0](full);
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    expect(reader.read("/p").status?.changes.map((c) => c.id)).toEqual(["new"]);
    releases[1](full);
    await vi.waitFor(() => expect(reader.read("/p").status?.changes).toEqual([]));
  });
});
