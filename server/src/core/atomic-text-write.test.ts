import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { writeTextAtomic } from "./atomic-text-write.js";

describe("writeTextAtomic (R-19c)", () => {
  // @covers FR-01.86
  it("a reader during a slow write sees the old content, then the new; no temp file is left", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    let seen = "";
    const slow = {
      writeFile: async (p: string, d: string) => { await writeFile(p, d.slice(0, 1)); seen = await readFile(target, "utf-8"); await writeFile(p, d); },
      rename: (await import("node:fs/promises")).rename,
      unlink: (await import("node:fs/promises")).unlink,
    };
    await writeTextAtomic(target, "NEW-CONTENT", slow);
    expect(seen).toBe("OLD");
    expect(await readFile(target, "utf-8")).toBe("NEW-CONTENT");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });

  // @covers FR-01.86
  it("a failed write keeps the old content and removes the temp file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    const fs = await import("node:fs/promises");
    const failing = { writeFile: async (p: string, d: string) => { await writeFile(p, d.slice(0, 2)); throw new Error("disk full"); }, rename: fs.rename, unlink: fs.unlink };
    await expect(writeTextAtomic(target, "NEW-CONTENT", failing)).rejects.toThrow("disk full");
    expect(await readFile(target, "utf-8")).toBe("OLD");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });

  const instant = async () => undefined;
  const errno = (code: string) => Object.assign(new Error(code), { code });

  // @covers FR-01.86
  it("a rename that fails with EPERM once is retried and succeeds; no temp file is left", async () => {
    const fs = await import("node:fs/promises");
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    let calls = 0;
    const io = { writeFile: (p: string, d: string) => writeFile(p, d), unlink: fs.unlink, sleep: instant, rename: async (a: string, b: string) => { if (++calls === 1) throw errno("EPERM"); await fs.rename(a, b); } };
    await writeTextAtomic(target, "NEW", io);
    expect(calls).toBe(2);
    expect(await readFile(target, "utf-8")).toBe("NEW");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });

  // @covers FR-01.86
  it("a rename that fails with EPERM every time rejects after 6 attempts, keeps the old content and removes the temp file", async () => {
    const fs = await import("node:fs/promises");
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    await writeFile(target, "OLD");
    let calls = 0;
    const io = { writeFile: (p: string, d: string) => writeFile(p, d), unlink: fs.unlink, sleep: instant, rename: async () => { calls++; throw errno("EPERM"); } };
    await expect(writeTextAtomic(target, "NEW", io)).rejects.toMatchObject({ code: "EPERM" });
    expect(calls).toBe(6);
    expect(await readFile(target, "utf-8")).toBe("OLD");
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });

  // @covers FR-01.86
  it("a non-retryable error (ENOSPC on the write) is not retried", async () => {
    const fs = await import("node:fs/promises");
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    let calls = 0;
    const io = { writeFile: async () => { calls++; throw errno("ENOSPC"); }, unlink: fs.unlink, rename: fs.rename, sleep: instant };
    await expect(writeTextAtomic(target, "NEW", io)).rejects.toMatchObject({ code: "ENOSPC" });
    expect(calls).toBe(1);
  });

  // @covers FR-01.86
  it("two concurrent writes use different temp names", async () => {
    const fs = await import("node:fs/promises");
    const dir = await mkdtemp(join(tmpdir(), "atomic-"));
    const target = join(dir, "settings.json");
    const names: string[] = [];
    const io = { writeFile: async (p: string, d: string) => { names.push(p); await writeFile(p, d); }, unlink: fs.unlink, rename: fs.rename, sleep: instant };
    await Promise.all([writeTextAtomic(target, "A", io), writeTextAtomic(target, "B", io)]);
    expect(new Set(names).size).toBe(2);
  });
});
