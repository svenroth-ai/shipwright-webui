/*
 * chat-pictures.paths.test.ts — which file system calls a named path gets (FR-01.86): none for a refused string, none after a
 * realpath that leads to a share, and one handle answering size, type and bytes for an accepted one.
 */
import * as fsp from "node:fs/promises";
import path from "node:path";
import { rmSync, statSync } from "node:fs";
import * as fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolvePictures } from "./chat-picture-resolve.js";
import { pictureHarness, sentName } from "./chat-picture-test-fixtures.js";
import { storeSentFile } from "./chat-pictures.js";
import { TASK_UUID } from "./chat-test-deps.js";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, realpath: vi.fn(real.realpath), open: vi.fn(real.open), stat: vi.fn(real.stat), lstat: vi.fn(real.lstat), readFile: vi.fn(real.readFile) };
});
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return { ...real, statSync: vi.fn(real.statSync), realpathSync: vi.fn(real.realpathSync) };
});

let h: ReturnType<typeof pictureHarness>;
beforeEach(() => { h = pictureHarness(); vi.clearAllMocks(); });
afterEach(() => rmSync(h.cwd, { recursive: true, force: true }));
const KEY = "b".repeat(32);
const calls = () => [fsp.realpath, fsp.open, fsp.stat, fsp.lstat, fsp.readFile, fs.statSync, fs.realpathSync].flatMap((f) => vi.mocked(f).mock.calls.map((c) => String(c[0])));

describe("a copy that takes too long", () => {
  // @covers FR-01.86
  it("leaves name lines, and the next rebuild finds the copy that was stored meanwhile", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = (await vi.importActual<typeof fsp>("node:fs/promises")).realpath;
    vi.mocked(fsp.realpath).mockImplementationOnce(async (p) => { await gate; return real(p as string); });
    const jobs = [{ kind: "sent" as const, itemId: "s1", toolUseId: "s1", paths: [h.shot, h.shot] }];
    const late = await resolvePictures(h.deps, "t1", TASK_UUID, jobs, { budgetMs: 5 });
    expect(late[0]!.patch.sent).toEqual([{ name: "shot.png" }, { name: "shot.png" }]);
    release();
    await vi.waitFor(() => expect(h.files()).toEqual([sentName("s1")]));
    vi.mocked(fsp.realpath).mockClear();
    const next = await resolvePictures(h.deps, "t1", TASK_UUID, [{ ...jobs[0]!, paths: [h.shot] }], { budgetMs: 1000 });
    expect(next[0]!.patch.sent).toEqual([{ name: "shot.png", file: sentName("s1") }]);
    expect(fsp.realpath).not.toHaveBeenCalled(); // found by its name, the original is not read again
  });
});

describe("the one read of the original", () => {
  // @covers FR-01.86
  it("never touches the file system for a share, device, pipe, stream or NUL path", async () => {
    const win = ["\\\\server\\share\\a.png", "//server/share/a.png", "\\\\?\\C:\\a.png", "\\\\.\\pipe\\a", "//./pipe/a", "C:\\a.png:stream", "C:\\a\0.png", "relative.png", "C:\\a\\CON", "C:\\a\\nul.png", "C:/prn/a.png", "C:\\a\\Aux .x.png", "C:\\a\\com1.png", "C:\\a\\LPT9"];
    const posix = ["//server/share/a.png", "/a\0.png", "relative.png"];
    for (const p of process.platform === "win32" ? win : posix) expect(await storeSentFile(h.deps, "t1", KEY, p), p).toBeNull();
    expect(calls()).toEqual([]);
  });

  // @covers FR-01.86
  it("checks the resolved path again: a link that leads to a share is never opened", async () => {
    vi.mocked(fsp.realpath).mockResolvedValueOnce("\\\\server\\share\\a.png" as never);
    if (process.platform !== "win32") vi.mocked(fsp.realpath).mockReset().mockResolvedValueOnce("//server/share/a.png" as never);
    expect(await storeSentFile(h.deps, "t1", KEY, h.shot)).toBeNull();
    expect(vi.mocked(fsp.open)).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("opens the file once and asks nothing about it by path after that", async () => {
    expect(await storeSentFile(h.deps, "t1", KEY, h.shot)).toBe(`${KEY}.png`);
    const source = fs.realpathSync.native(h.shot);
    const about = (f: unknown) => vi.mocked(f as typeof fsp.stat).mock.calls.filter((c) => path.resolve(String(c[0])) === source);
    expect(about(fsp.open)).toHaveLength(1);
    for (const f of [fsp.stat, fsp.lstat, fsp.readFile, fs.statSync]) expect(about(f)).toHaveLength(0);
    expect(statSync(path.join(h.folder, `${KEY}.png`)).isFile()).toBe(true);
  });
});
