/*
 * chat-pictures.test.ts — the picture folder with real files (FR-01.86): what is copied, what is refused, the limit, removal.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { centralPicturesDir, has, isPlainLocalPath, PICTURE_NAME, pictureKey, removeTask, storeResultImage, storeSentFile, TASK_PICTURES_LIMIT_BYTES } from "./chat-pictures.js";
import { B64, PNG, pictureHarness, pngOf } from "./chat-picture-test-fixtures.js";

let h: ReturnType<typeof pictureHarness>;
beforeEach(() => { h = pictureHarness(); });
afterEach(() => rmSync(h.cwd, { recursive: true, force: true }));
const KEY = "a".repeat(32);
const key = (n: number) => String(n).padStart(32, "0");

describe("storeSentFile", () => {
  // @covers FR-01.86
  it("copies a picture under its key with the extension of its magic bytes, and the copy stays when the original goes", async () => {
    const name = await storeSentFile(h.deps, "t1", KEY, h.shot);
    expect(name).toBe(`${KEY}.png`);
    expect(PICTURE_NAME.test(name!)).toBe(true);
    rmSync(h.shot);
    expect(readFileSync(path.join(h.folder, name!)).equals(PNG)).toBe(true);
    expect(has(h.deps, "t1", KEY)).toBe(name);
  });

  // @covers FR-01.86
  it("refuses a file that is no picture, is too large, is missing or is a folder", async () => {
    const big = path.join(h.scratch, "big.png");
    writeFileSync(big, pngOf(8 * 1024 * 1024 + 1));
    const folder = path.join(h.scratch, "dir.png");
    mkdirSync(folder);
    for (const p of [h.notes, big, folder, path.join(h.scratch, "gone.png")]) expect(await storeSentFile(h.deps, "t1", KEY, p)).toBeNull();
    expect(h.files()).toEqual([]);
  });

  // @covers FR-01.86
  it("follows a link to a picture and refuses a link to something else", async () => {
    const linked = path.join(h.cwd, "linked");
    symlinkSync(h.scratch, linked, "junction"); // a folder link needs no special right on Windows; elsewhere the type is ignored
    expect(await storeSentFile(h.deps, "t1", key(1), path.join(linked, "shot.png"))).toBe(`${key(1)}.png`);
    expect(await storeSentFile(h.deps, "t1", key(2), path.join(linked, "notes.png"))).toBeNull();
  });

  // @covers FR-01.86
  it("the same key twice keeps one file, also when both run at once", async () => {
    const both = await Promise.all([storeSentFile(h.deps, "t1", KEY, h.shot), storeSentFile(h.deps, "t1", KEY, h.shot)]);
    writeFileSync(h.shot, pngOf(200));
    expect(await storeSentFile(h.deps, "t1", KEY, h.shot)).toBe(`${KEY}.png`);
    expect(both).toEqual([`${KEY}.png`, `${KEY}.png`]);
    expect(h.files()).toEqual([`${KEY}.png`]);
    expect(readFileSync(path.join(h.folder, `${KEY}.png`)).equals(PNG)).toBe(true); // the picture as it was
  });

  // @covers FR-01.86
  it("stores nothing without a folder, for an unknown task, and for a task deleted while the copy waits", async () => {
    expect(await storeSentFile({ ...h.deps, picturesDir: () => null }, "t1", KEY, h.shot)).toBeNull();
    expect(await storeSentFile(h.deps, "other", KEY, h.shot)).toBeNull();
    const pending = storeSentFile(h.deps, "t1", KEY, h.shot);
    h.tasks.delete("t1");
    expect(await pending).toBeNull();
    expect(h.files()).toEqual([]);
  });
});

describe("the limit per task and removal", () => {
  // @covers FR-01.86
  it("removes the oldest pictures first when a new one would pass the limit", async () => {
    for (const n of [1, 2, 3]) {
      await storeResultImage(h.deps, "t1", key(n), pngOf(400).toString("base64"), 1300);
      utimesSync(path.join(h.folder, `${key(n)}.png`), new Date(2000 + n, 0), new Date(2000 + n, 0));
    }
    await storeResultImage(h.deps, "t1", key(4), pngOf(700).toString("base64"), 1300);
    expect(h.files()).toEqual([`${key(3)}.png`, `${key(4)}.png`]);
  });

  // @covers FR-01.86
  it("the real limit is 200 MB, and a picture larger than the limit is not stored", async () => {
    expect(TASK_PICTURES_LIMIT_BYTES).toBe(200 * 1024 * 1024);
    expect(await storeResultImage(h.deps, "t1", KEY, pngOf(500).toString("base64"), 100)).toBeNull();
  });

  // @covers FR-01.86
  it("removeTask removes the folder, also after a write that is under way", async () => {
    const writing = storeResultImage(h.deps, "t1", KEY, B64); // queued, not yet on disk
    await removeTask(h.folder);
    expect(existsSync(h.folder)).toBe(false); // directly: the removal waited for the write
    await writing;
    expect(existsSync(h.folder)).toBe(false);
  });
});

describe("names, keys and the folder", () => {
  // @covers FR-01.86
  it("the key is unambiguous, needs a tool-use id and separates kind, session, call and index", () => {
    expect(pictureKey("sent", "u", "", 0)).toBeNull();
    const all = [pictureKey("sent", "u", "a", 0), pictureKey("result", "u", "a", 0), pictureKey("sent", "v", "a", 0), pictureKey("sent", "u", "a", 1), pictureKey("sent", "ua", "", 1), pictureKey("sent", "u", "a1", 0)];
    expect(new Set(all).size).toBe(all.length);
    expect(all[0]).toMatch(/^[0-9a-f]{32}$/);
  });

  // @covers FR-01.86
  it("accepts only a plain local path: no share, device, pipe, stream or NUL form", () => {
    for (const ok of ["C:\\a\\b.png", "d:/a/b.png", "C:\\a\\console.png", "C:\\com10\\nul_1.png", "C:\\a\\x.nul"]) expect(isPlainLocalPath(ok, "win32")).toBe(true);
    for (const bad of ["\\\\server\\share\\a.png", "//server/share/a.png", "\\\\?\\C:\\a.png", "\\\\.\\pipe\\x", "//./pipe/x", "//?/C:/a.png", "C:a.png", "\\a.png", "a.png", "C:\\a.png:hidden", "C:\\a\0.png", "CC:\\a.png", "C:\\a\\CON", "C:\\a\\nul.png", "C:/prn/a.png", "C:\\a\\Aux .x.png", "C:\\a\\com1.png", "C:\\a\\LPT9", "C:\\a\\NUL. . "]) expect(isPlainLocalPath(bad, "win32"), bad).toBe(false);
    expect(isPlainLocalPath("/tmp/a.png", "linux")).toBe(true);
    for (const bad of ["//server/share/a.png", "a.png", "/a\0.png"]) expect(isPlainLocalPath(bad, "linux"), bad).toBe(false);
  });

  // @covers FR-01.86
  it("the folder is the central one, also for a shared project, and there is none without a project", () => {
    const repo = path.join(h.cwd, "repo");
    mkdirSync(repo);
    const task = { taskId: "t9", projectId: "p1", cwd: repo };
    const dir = centralPicturesDir(task, () => [{ id: "p1", path: repo, shared: true }])!;
    expect(dir.endsWith(path.join("projects", "p1", "chat-pictures", "t9"))).toBe(true);
    expect(path.relative(repo, dir).startsWith("..") || path.isAbsolute(path.relative(repo, dir))).toBe(true);
    expect(centralPicturesDir({ taskId: "t9", cwd: path.join(repo, "sub") }, () => [{ id: "p1", path: repo, shared: true }])).toBe(dir);
    expect(centralPicturesDir(task, () => [])).toBeNull();
    expect(centralPicturesDir({ ...task, taskId: "../x" }, () => [{ id: "p1", path: repo }])).toBeNull();
    expect(centralPicturesDir(task, () => [{ id: "p1/..", path: repo }])).toBeNull();
  });
});

describe("one writer at a time", () => {
  // @covers FR-01.86
  it("a task deleted while its write waits in the queue stores nothing", async () => {
    const getTask = vi.fn(h.deps.getTask);
    const first = storeResultImage(h.deps, "t1", key(1), B64);
    const waiting = storeResultImage({ ...h.deps, getTask }, "t1", key(2), B64); // past the first look at the task, now in the queue
    expect(getTask).toHaveBeenCalledTimes(1);
    h.tasks.delete("t1");
    expect(await waiting).toBeNull();
    expect(getTask).toHaveBeenCalledTimes(2); // the look inside the queue was reached
    await first;
    expect(h.files()).toEqual([]);
  });

  // @covers FR-01.86
  it("pictures that arrive together cannot pass the limit between them", async () => {
    await Promise.all([1, 2, 3, 4, 5].map((n) => storeResultImage(h.deps, "t1", key(n), pngOf(400).toString("base64"), 1000)));
    expect(h.files()).toHaveLength(2);
  });
});
