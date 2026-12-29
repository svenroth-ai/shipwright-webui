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
    expect(bin).toMatch(/^python3?$/);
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
    const reader = createSwStatusReader({ run, now: () => time, ttlMs: 500 });
    expect(reader.read("/p")).toEqual({ status: null, error: null });
    reader.read("/p");
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(reader.read("/p").status?.schema_version).toBe(1);
    time += 499;
    reader.read("/p");
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    time += 1;
    reader.read("/p");
    await flush();
    const after = reader.read("/p");
    expect(after.error).toBe("boom");
    expect(after.status?.changes.length).toBeGreaterThan(0);
  });

  // @covers FR-01.01
  it("reads projects one after another and waits longer after a slow read", async () => {
    let time = 0;
    let release: (v: string) => void = () => {};
    const run = vi.fn((_cwd: string) => new Promise<string>((resolve) => (release = resolve)));
    const reader = createSwStatusReader({ run, now: () => time, ttlMs: 10 });
    reader.read("/a");
    reader.read("/b");
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a"]);
    time = 1000;
    release(OK);
    await flush();
    expect(run.mock.calls.map((c) => c[0])).toEqual(["/a", "/b"]);
    time = 3999;
    reader.read("/a");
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
